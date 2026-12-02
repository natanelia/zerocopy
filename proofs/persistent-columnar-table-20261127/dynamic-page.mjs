import {configureMemory} from '../../dist/shared.js';
import {build,edit,payload,repack,shouldRepack,arenaUsage} from './schema-lane-runtime.mjs';
import {lane,bounds,queryFor,matches,validate,equal,digest,mixedMode,mixedLane,mixedMetadata,mixedQuery,mixedMatches,validateMixed} from './lane-fixture.mjs';
import {packRows,rowTransfers,packBatch,batchTransfers} from './writer-transport.mjs';
import {splitInitial,splitBatch,ownerMode,combinePublications,pairedMaintenance} from './parallel-writer.mjs';
const readerCount=4;
function send(w,m,transfer=[]){return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>done(Error('worker timeout')),90000);
  function onmessage(e){done(e.data.error?Error(e.data.error):null,e.data);}
  function onerror(e){done(Error(e.message));}
  function done(err,result){clearTimeout(timer);w.removeEventListener('message',onmessage);w.removeEventListener('error',onerror);err?reject(err):resolve(result);}
  w.addEventListener('message',onmessage);w.addEventListener('error',onerror);w.postMessage(m,transfer);
});}
const percentile=(a,q)=>a.slice().sort((x,y)=>x-y)[Math.max(0,Math.ceil(a.length*q)-1)];
// A changing tile window: replace 10% of rows every fourth revision at
// similar map positions, with new unrelated keys and varied vertex lengths.
// Other revisions move/insert/remove vertices without changing identity.
function batch(rows,ids,rev,nextId,pattern,mixed){
  const n=ids.length,replace=rev%4===0,count=replace?Math.max(1,Math.floor(n/(pattern.endsWith('-light')?100:10))):rev%6===0?25:1,remove=[],upsert=[];
  for(let j=0;j<count;j++){
    const local=pattern==='local'||pattern==='local-light';
    const span=local?Math.floor(n/8):n,start=local?(Math.floor((rev-1)/24)%8)*span:0;
    const slot=start+((Math.imul(rev,8191)>>>0)+Math.floor(j*span/count))%span,id=ids[slot],old=rows.get(id);
    if(replace){
      const fresh=(mixed?mixedLane:lane)(nextId++),dx=old.left-fresh.left,dy=old.bottom-fresh.bottom;
      const xy=fresh.xy.map((v,k)=>v+(k%2?dy:dx)),r={...fresh,xy,...bounds(xy)};
      remove.push(id);upsert.push([r.id,r]);ids[slot]=r.id;
    }else{
      const xy=old.xy.slice();
      if(rev%3===0)xy.splice(2,0,(xy[0]+xy[2])/2,(xy[1]+xy[3])/2);
      else if(rev%3===1&&xy.length>8)xy.splice(2,2);
      else xy[(j%(xy.length/2))*2]+=rev%2?2:-1;
      upsert.push([id,{...old,xy,...bounds(xy),...(mixed&&rev%5===0?mixedMetadata(id,rev):{})}]);
    }
  }
  return {remove,upsert,nextId};
}
export async function run(mode,n,revisions=96,retention=2,pattern='spread',maximumBytes){
  // Only the long-churn proof opts into a larger reservation. No runtime default change.
  if(maximumBytes!==undefined)configureMemory({maximumBytes});
  if(!Number.isInteger(retention)||retention<1)throw Error('invalid retention');
  if(!crossOriginIsolated)throw Error('not isolated');
  const mixed=mixedMode(mode),initial=Array.from({length:n},(_,i)=>(mixed?mixedLane:lane)(i)),rows=new Map(initial.map(r=>[r.id,r])),ids=initial.map(r=>r.id),dead=[],retained=new Map(),events=[];
  // Track only named retained/current arena generations, not GC or resident memory.
  const heldArenas=new Map(),lastUsage=new Map();
  const heldIds=()=>[...heldArenas.values()].flat();
  let expiredVerified=0,verificationMs=0;
  const updateUsage=items=>{for(const a of items)lastUsage.set(a.id,a);};
  const sumUsage=ids=>{const a=[...new Set(ids)].map(id=>lastUsage.get(id));return {used:a.reduce((s,x)=>s+x.used,0),capacity:a.reduce((s,x)=>s+x.capacity,0),arenas:a.length};};
  // A dedicated writer owns all mutable arenas for its entire lifetime.
  // The page relays only immutable wire roots; it never attaches as a writer.
  const remote=mode.includes('-writer-'),packed=mode.includes('-transfer-');
  const parallel=mode.includes('-parallel-');let nextId=n,owner,writer,writerPool=[],parallelRepacks=0,initialPublication,currentUsage;
  const t0=performance.now();
  if(remote){
    if(parallel)writerPool=Array.from({length:2},()=>new Worker(new URL('./dynamic-writer.mjs',import.meta.url),{type:'module'}));
    else writer=new Worker(new URL('./dynamic-writer.mjs',import.meta.url),{type:'module'});
    try{
      if(parallel){
        const groups=splitInitial(initial),localMode=ownerMode(mode);
        initialPublication=combinePublications(0,await Promise.all(writerPool.map((w,i)=>{
          const wire=packRows(groups[i]);return send(w,{mode:localMode,rev:0,packedInitial:wire,maximumBytes},rowTransfers(wire));
        })));
      }else if(packed){const wire=packRows(initial);initialPublication=await send(writer,{mode,rev:0,packedInitial:wire,maximumBytes},rowTransfers(wire));}
      else initialPublication=await send(writer,{mode,rev:0,initial,maximumBytes});
    }
    catch(error){writer?.terminate();for(const w of writerPool)w.terminate();throw error;}
  }else owner=build(mode,initial);
  const buildMs=performance.now()-t0;
  const initialWorkers=performance.now(),workers=Array.from({length:readerCount},()=>new Worker(new URL('./dynamic-worker.mjs',import.meta.url),{type:'module'}));
  try{
    for(let rev=0;rev<=revisions;rev++){
      const b=rev?batch(rows,ids,rev,nextId,pattern,mixed):{remove:[],upsert:[],nextId};nextId=b.nextId;
      for(const id of b.remove){rows.delete(id);dead.push(id);}for(const [id,r] of b.upsert)rows.set(id,r);
      const hold=rev===0||rev%24===0||rev===revisions;
      if(hold)retained.set(rev,{rows:new Map(rows),missing:dead.slice()});
      const pointHeavy=pattern==='spread-point'||pattern==='spread-point-light',scanNow=pointHeavy?(rev===0||rev%12===1):rev%3===0;
      const queries=workers.map((_,w)=>scanNow?(mixed?mixedQuery:queryFor)(n,rev,w):null);
      const pointIds=workers.map((_,w)=>[...b.remove.slice(0,8),...b.upsert.slice(0,8).map(([id])=>id),...Array.from({length:pointHeavy?128:8},(_,j)=>ids[(rev*997+w*103+j*7187)%n])]);
      const expected=queries.map((q,w)=>({points:pointIds[w].map(id=>rows.get(id)),visible:q?[...rows.values()].filter(r=>(mixed?mixedMatches:matches)(r,q)).map(mixed?validateMixed:validate).sort((a,b)=>a[0]-b[0]):null}));
      const editProfile=rev&&mode.includes('-profile')?{}:undefined;
      // A real page task scheduled before each edit. This includes task
      // scheduling/CPU contention, not just synchronous JS execution.
      const queuedAt=performance.now();
      const probe=new Promise(resolve=>setTimeout(()=>resolve(performance.now()-queuedAt),0));
      const t=performance.now();
      const work={removed:b.remove.length,changed:b.upsert.length,scan:!!queries[0]};
      let editMs=0,compactionMs=0,handoff=null,p,usage,mainMutationTaskMs=0,writerRoundTripMs=0,payloadMs=0,packMs=0,unpackMs=0,deferredShards=[];
      const previousReaderIds=currentUsage?.map(a=>a.id)??[];
      if(remote){
        const d=performance.now();let pending=null;
        if(rev){
          if(parallel){
            const groups=splitBatch(b),localMode=ownerMode(mode);
            const selected=(mode.includes('-no-maintenance-')||mode.includes('-adaptive-'))?[]:mode.includes('-paired-maintenance-')?pairedMaintenance(rev,parallelRepacks,work):(shouldRepack(mode,rev,{repacked:parallelRepacks},work)?[parallelRepacks%8]:[]);
            if(mode.includes('-deferred-')&&rev<revisions)deferredShards=selected;
            const inline=deferredShards.length?[]:selected;
            const requests=writerPool.map((w,i)=>{
              const globalShard=inline.find(shard=>shard%2===i);
              const repackShard=globalShard===undefined?null:Math.floor(globalShard/2);
              const msg={mode:localMode,rev,work,repackShard};
              if(groups[i].upsert.length>=256){const wire=packBatch(groups[i]);return send(w,{...msg,packedBatch:wire},batchTransfers(wire));}
              return send(w,{...msg,b:groups[i]});
            });
            packMs=performance.now()-d;
            pending=Promise.all(requests).then(parts=>{
              const result=combinePublications(rev,parts);parallelRepacks+=mode.includes('-adaptive-')?result.repackedShards.length:inline.length;return result;
            });
          }else if(packed&&b.upsert.length>=256){const wire=packBatch(b);packMs=performance.now()-d;pending=send(writer,{mode,rev,packedBatch:wire,work},batchTransfers(wire));}
          else pending=send(writer,{mode,rev,b,work});
        }
        mainMutationTaskMs=performance.now()-d;
        const publication=rev?await pending:initialPublication;
        initialPublication=null;
        if(publication.rev!==rev)throw Error('writer revision mismatch');
        writerRoundTripMs=rev?performance.now()-d:0;
        const resume=performance.now();
        ({editMs,compactionMs,payloadMs,p,usage,unpackMs=0}=publication);
        if(publication.before){
          updateUsage(publication.before);updateUsage(usage);
          handoff=sumUsage([...heldIds(),...publication.before.map(a=>a.id),...usage.map(a=>a.id)]);
        }
        mainMutationTaskMs+=performance.now()-resume;
      }else{
      if(rev){
        try{owner=edit(mode,owner,b,editProfile);}
        catch(error){
          let after;try{after=arenaUsage(owner,mode);}catch(e){after={error:String(e)};}
          throw Error('edit failure '+JSON.stringify({mode,rev,maximumBytes,removed:b.remove.length,changed:b.upsert.length,lastVerified:events.at(-1)?.memory,after})+'; '+String(error),{cause:error});
        }
      }
      editMs=performance.now()-t;
      if(shouldRepack(mode,rev,owner,work)){
        const start=performance.now(),before=arenaUsage(owner,mode);updateUsage(before);
        owner=repack(mode,owner,rev,work);
        const after=arenaUsage(owner,mode);updateUsage(after);
        handoff=sumUsage([...heldIds(),...before.map(a=>a.id),...after.map(a=>a.id)]);
        compactionMs=performance.now()-start;
      }
      const p0=performance.now();p=payload(mode,owner);payloadMs=performance.now()-p0;
      mainMutationTaskMs=performance.now()-t;
      }
      const mutationMs=performance.now()-t;
      const a=performance.now();
      const readerReply=Promise.all(workers.map((w,i)=>send(w,{mode,n,rev,wire:p.wire,query:queries[i],ids:pointIds[i],hold}))).then(replies=>({replies,replyMs:performance.now()-a}));
      // Repacking allocates a new generation; readers keep immutable published roots.
      const maintenance=deferredShards.length?Promise.all(writerPool.map((w,i)=>{
        const shard=deferredShards.find(x=>x%2===i);
        if(shard===undefined)throw Error('expected one shard per owner');
        return send(w,{mode:ownerMode(mode),rev,maintenance:true,repackShard:Math.floor(shard/2)});
      })).then(parts=>combinePublications(rev,parts)):Promise.resolve(null);
      const [{replies,replyMs},compacted,pageTaskDelayMs]=await Promise.all([readerReply,maintenance,probe]);
      const cycleMs=performance.now()-t;
      usage=remote?usage:arenaUsage(owner,mode);currentUsage=usage;
      updateUsage(usage);
      let ownerUsage=usage;
      if(compacted){
        parallelRepacks+=deferredShards.length;
        compactionMs=compacted.compactionMs;
        ownerUsage=compacted.usage;
        updateUsage(compacted.before);updateUsage(ownerUsage);
        handoff=sumUsage([...heldIds(),...previousReaderIds,...usage.map(x=>x.id),...compacted.before.map(x=>x.id),...ownerUsage.map(x=>x.id)]);
      }
      if(hold)heldArenas.set(rev,usage.map(x=>x.id));
      const retainedUsage=sumUsage([...heldIds(),...usage.map(x=>x.id),...ownerUsage.map(x=>x.id)]);
      // Upper bound: previous readers may release before maintenance finishes.
      const publicationPeakUsed=Math.max(handoff?.used??0,sumUsage([...previousReaderIds,...heldIds(),...usage.map(x=>x.id),...ownerUsage.map(x=>x.id)]).used);
      for(let i=0;i<replies.length;i++){const r=replies[i];equal(r.rev,rev,'revision');equal(r.size,n,'size');equal(r.points,expected[i].points,'points');equal(r.visible,expected[i].visible,'visible');}
      events.push({rev,removed:b.remove.length,changed:b.upsert.length,cycleMs,publicationPeakUsed,deferred:deferredShards.length,mutationMs,editMs,mainMutationTaskMs,writerRoundTripMs,pageTaskDelayMs,packMs,unpackMs,editProfile,pointProfiles:replies.map(r=>r.pointProfile??null),compactionMs,handoff,retainedUsage,payloadMs,replyMs,editToAnswerMs:mutationMs+replyMs,firstElapsedMs:rev===0?performance.now()-initialWorkers:null,
        reusedShards:replies.reduce((s,r)=>s+(r.reusedShards??0),0),scan:!!queries[0],visibleRows:replies.reduce((s,r)=>s+(r.visible?.length??0),0),attachMs:Math.max(...replies.map(r=>r.attachMs)),pointMs:Math.max(...replies.map(r=>r.pointMs)),scanMs:Math.max(...replies.map(r=>r.scanMs)),memory:p.memory});
      // Verify each expiring root in all readers before releasing it. The same
      // lifetime and verification policy applies to every arm. This diagnostic
      // work is separately timed, outside edit-to-answer, as final digests are.
      if(hold&&retained.size>retention){
        const v=performance.now(),[oldRev,old]=retained.entries().next().value,oldIds=[...old.rows.keys()].sort((a,b)=>a-b);
        const history=[{rev:oldRev,ids:oldIds,missing:old.missing}],expected=[[oldRev,await digest(oldIds.length,i=>old.rows.get(oldIds[i]))]];
        for(const r of await Promise.all(workers.map(w=>send(w,{expire:true,mode,history}))))equal(r.digests,expected,'expired full rows');
        retained.delete(oldRev);heldArenas.delete(oldRev);expiredVerified++;verificationMs+=performance.now()-v;
      }
      events.at(-1).afterExpiryUsage=sumUsage([...heldIds(),...usage.map(x=>x.id),...ownerUsage.map(x=>x.id)]);
    }
    const history=[],expected=[];
    for(const [rev,r] of retained){const ids=[...r.rows.keys()].sort((a,b)=>a-b);history.push({rev,ids,missing:r.missing});expected.push([rev,await digest(ids.length,i=>r.rows.get(ids[i]))]);}
    for(const r of await Promise.all(workers.map(w=>send(w,{verify:true,mode,history}))))equal(r.digests,expected,'retained full rows');
    const timed=events.slice(1),bulk=timed.filter(e=>e.removed>0),sparse=timed.filter(e=>e.removed===0);
    if(mode.includes('-deferred-')&&(!timed.some(e=>e.deferred===2)||timed.at(-1).deferred!==0||parallelRepacks!==16))throw Error('deferred proof cadence/drain mismatch');
    const phaseStats=group=>group.length?{count:group.length,totalMs:group.reduce((a,e)=>a+e.editToAnswerMs,0),p95EditMs:percentile(group.map(e=>e.editToAnswerMs),.95),p95MutationMs:percentile(group.map(e=>e.mutationMs),.95),p95PointMs:percentile(group.map(e=>e.pointMs),.95)}:null;
    const releaseReplies=await Promise.all(workers.map(w=>send(w,{release:true,mode,ids:history.at(-1).ids})));
    for(const r of releaseReplies)equal(r.digest,expected.at(-1)[1],'current after release');
    const peakRetainedUsed=Math.max(...events.map(e=>e.retainedUsage.used));
    const peakHandoffUsed=Math.max(peakRetainedUsed,...events.map(e=>e.handoff?.used??0));
    return {mode,n,retention,pattern,expiredVerified,verificationMs,buildMs,firstMs:events[0].firstElapsedMs,buildAndFirstMs:buildMs+events[0].firstElapsedMs,bulk:phaseStats(bulk),sparse:phaseStats(sparse),scanRevisions:timed.filter(e=>e.scan).length,totalEditToAnswerMs:timed.reduce((s,r)=>s+r.editToAnswerMs,0),
      totalCycleMs:timed.reduce((s,e)=>s+e.cycleMs,0),p95CycleMs:percentile(timed.map(e=>e.cycleMs),.95),peakPublicationUpperBoundUsed:Math.max(...events.map(e=>e.publicationPeakUsed)),deferredEvents:timed.filter(e=>e.deferred).length,
      p95MainMutationTaskMs:percentile(timed.map(r=>r.mainMutationTaskMs),.95),maxMainMutationTaskMs:Math.max(...timed.map(r=>r.mainMutationTaskMs)),p95PageTaskDelayMs:percentile(timed.map(r=>r.pageTaskDelayMs),.95),maxPageTaskDelayMs:Math.max(...timed.map(r=>r.pageTaskDelayMs)),p95WriterRoundTripMs:percentile(timed.map(r=>r.writerRoundTripMs),.95),totalPackMs:timed.reduce((s,r)=>s+r.packMs,0),totalUnpackMs:timed.reduce((s,r)=>s+r.unpackMs,0),totalWriterResidualMs:parallel?null:timed.reduce((s,r)=>s+(remote?r.writerRoundTripMs-r.packMs-r.unpackMs-r.editMs-r.compactionMs-r.payloadMs:0),0),p95EditToAnswerMs:percentile(timed.map(r=>r.editToAnswerMs),.95),maxEditToAnswerMs:Math.max(...timed.map(r=>r.editToAnswerMs)),maxCompactionMs:Math.max(...timed.map(r=>r.compactionMs)),compactionEvents:timed.filter(r=>r.handoff).map(r=>({rev:r.rev,removed:r.removed,changed:r.changed,scan:r.scan,ms:r.compactionMs,editToAnswerMs:r.editToAnswerMs,used:r.memory.used,handoff:r.handoff.used})),reusedShardAttachments:timed.reduce((s,r)=>s+r.reusedShards,0),phaseTotals:Object.fromEntries(['mutationMs','editMs','compactionMs','payloadMs','replyMs','attachMs','pointMs','scanMs'].map(k=>[k,timed.reduce((s,r)=>s+r[k],0)])),p95PointMs:percentile(timed.map(r=>r.pointMs),.95),p95AttachMs:percentile(timed.map(r=>r.attachMs),.95),p95MutationMs:percentile(timed.map(r=>r.mutationMs),.95),p95ScanMs:percentile(timed.filter(r=>r.scan).map(r=>r.scanMs),.95),
      attribution:mode.includes('-profile')?{
        bulk:bulk.map(e=>({rev:e.rev,edit:e.editProfile,points:e.pointProfiles})),
        sparse: sparse.map(e=>({rev:e.rev,edit:e.editProfile,points:e.pointProfiles}))
      }:undefined,
      initial:events[0].memory,final:events.at(-1).memory,peakRetainedUsed,peakHandoffUsed,finalRetained:events.at(-1).afterExpiryUsage,compactions:timed.filter(e=>e.handoff).length,compactedShards:parallel?parallelRepacks:undefined,compactionMs:timed.reduce((s,e)=>s+e.compactionMs,0),releasedCurrentOnly:sumUsage(currentUsage.map(a=>a.id)),events,digests:expected,verified:true};
  }finally{for(const w of workers)w.terminate();writer?.terminate();for(const w of writerPool)w.terminate();}
}
