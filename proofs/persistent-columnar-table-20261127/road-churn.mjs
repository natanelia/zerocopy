// Proof-only: unchanged storage, public real road fixture, long-running sparse edits.
// One fresh owner process per trial; two actual worker readers with rolling undo roots.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {configureMemory,compactMany,getWorkerData} from '../../dist/shared.js';
import {build,edit,payload,attach,get,size,patchScalars,repack} from './schema-lane-runtime.mjs';
import {bounds,digest,equal,validateMixed} from './lane-fixture.mjs';
const modes=['json','json-aa','schema'];
const schemaMode='schema-mixed-packed-column-bulk-range-direct-row-occupancy32-fieldwise-proof';
const modeFor=arm=>arm==='schema'?schemaMode:'json-mixed-direct';
const sums=p=>p.data.arenas.reduce((n,a)=>n+a.used,0);
const structures=(m,o)=>m.startsWith('json')?{map:o.map}:{index:o.index,...o.columns};
const verifyHash=(m,o,ids)=>digest(ids.length,i=>get(m,o,ids[i]));
const limit=512*1024*1024;
const checkpoints=new Set([0,1024,2048]);
if(!isMainThread){
  const m=modeFor(workerData.arm);let current,revision=-1;const held=new Map(),rolling=new Map();
  parentPort.on('message',async msg=>{
    try{
      if(msg.kind==='publish'){
        assert.equal(msg.rev,revision+1);
        current=await attach(m,msg.wire,current);revision=msg.rev;
        rolling.set(revision,current);if(rolling.size>8)rolling.delete(revision-8);
        if(checkpoints.has(revision))held.set(revision,current);
        const old=rolling.get(msg.oldRev);assert(old);
        parentPort.postMessage({rev:revision,size:size(m,current),point:get(m,current,msg.id),old:get(m,old,msg.oldId)});
      }else if(msg.kind==='verify'){
        const roots=msg.roots.map(r=>[r,held.get(r)??rolling.get(r)]);
        const hashes=[];for(const [r,s] of roots){assert(s);hashes.push([r,await verifyHash(m,s,msg.ids)]);}
        parentPort.postMessage({hashes});
      }else if(msg.kind==='handoff'){
        const before=current;current=await attach(m,msg.wire,current);
        parentPort.postMessage({old:await verifyHash(m,before,msg.ids),next:await verifyHash(m,current,msg.ids),initial:await verifyHash(m,held.get(0),msg.ids)});
      }else if(msg.kind==='release'){
        rolling.clear();held.clear();parentPort.postMessage({released:true});
      }else throw Error('unknown message');
    }catch(e){parentPort.postMessage({error:String(e),stack:e.stack});}
  });
}else if(process.argv[2]==='trial'){
  const [, , ,arm,pattern,count]=process.argv,n=Number(count),m=modeFor(arm);
  configureMemory({maximumBytes:limit});
  const input=JSON.parse(readFileSync('road-input/roads-'+n+'.json','utf8'));
  assert.equal(input.length,n);
  const ids=input.map(r=>r.id),expected=new Map(input.map(r=>[r.id,r]));
  for(let i=0;i<n;i++){assert.equal(ids[i],i);assert(validateMixed(input[i])[3]);}
  // Every eighth geometry cycle deliberately touches an observed long road.
  // Other cycles sample geographically ordered input with a deterministic stride.
  const long=input.slice().sort((a,b)=>b.xy.length-a.xy.length||a.id-b.id).slice(0,32).map(r=>r.id);
  const getId=cycle=>cycle%8===0?long[Math.floor(cycle/8)%long.length]:(Math.imul(cycle+1,8191)>>>0)%n;
  const memory=()=>process.memoryUsage().rss;
  const ws=Array.from({length:2},()=>new Worker(new URL(import.meta.url),{workerData:{arm}}));
  const ask=(w,msg)=>new Promise((resolve,reject)=>{
    const cleanup=()=>{clearTimeout(timer);w.off('message',on);w.off('error',err);w.off('exit',exit);};
    const err=e=>{cleanup();reject(e);},exit=code=>err(Error('worker exit '+code)),on=a=>{cleanup();a.error?reject(Error(a.error+'\n'+a.stack)):resolve(a);};
    const timer=setTimeout(()=>err(Error('worker timeout')),120000);
    w.once('message',on);w.once('error',err);w.once('exit',exit);
    try{w.postMessage(msg);}catch(e){err(e);}
  });
  let owner,rev=0,saved,peakRss=memory();const events=[],hashes=[],rolling=new Map(),ownerHeld=new Map();
  const timed=performance.now();owner=build(m,input);const buildMs=performance.now()-timed;
  const logical=()=>{
    const ss=structures(m,owner),wire=getWorkerData(ss,{copy:false});
    const arenaById=new Map(wire.arenas.map(a=>[a.id,a.used]));
    const mapArena=wire.structures[m.startsWith('json')?'map':'index'].arena;
    const used=sums({data:wire}),mapBytes=arenaById.get(mapArena);
    // These are allocator high-water marks by distinct arena, not heap usage.
    return {used,mapBytes,otherBytes:used-mapBytes,capacity:wire.arenas.reduce((n,a)=>n+a.memory.buffer.byteLength,0),
      geometrySlots:m.startsWith('json')?null:owner.columns.f7a.size,slots:m.startsWith('json')?null:owner.columns.f0.size};
  };
  const initial=logical();let liveCoordinates=input.reduce((s,r)=>s+r.xy.length,0);
  const publish=async(id)=>{
    const oldRev=Math.max(0,rev-7);
    const p=payload(m,owner);rolling.set(rev,{id,row:expected.get(id)});
    if(rolling.size>8)rolling.delete(rev-8);
    const old=rolling.get(oldRev);
    const start=performance.now();
    const replies=await Promise.all(ws.map(w=>ask(w,{kind:'publish',rev,wire:p.wire,id,oldRev,oldId:old.id})));
    const replyMs=performance.now()-start;
    for(const a of replies){assert.equal(a.rev,rev);assert.equal(a.size,expected.size);equal(a.point,expected.get(id),'current point');equal(a.old,old.row,'rolling historical point');}
    peakRss=Math.max(peakRss,memory());
    return replyMs;
  };
  try{
    const firstMs=await publish(ids[0]);
    hashes.push([0,await digest(n,i=>expected.get(i))]);ownerHeld.set(0,owner);
    for(rev=1;rev<=2048;rev++){
      const cycle=Math.floor((rev-1)/8),k=(rev-1)%8,id=getId(pattern==='scalar'?rev-1:cycle);
      const old=expected.get(id);let row,remove=[],op,scalar=false;
      if(pattern==='scalar'||k===3||k===7){
        op='scalar';row={...old,reviewed:!old.reviewed};scalar=true;
      }else if(k===4){op='delete';saved=old;remove=[id];}
      else if(k===5){op='undo-delete';assert.equal(saved.id,id);row=saved;}
      else{
        const xy=old.xy.slice();
        if(k===1){op='insert-vertex';xy.splice(2,0,(xy[0]+xy[2])/2,(xy[1]+xy[3])/2);}
        else if(k===2){op='remove-vertex';xy.splice(2,2);}
        else{op='move';xy[2]+=k===0?0.25:-0.25;}
        row={...old,xy,...bounds(xy)};
      }
      if(row)assert(validateMixed(row)[3]);
      const batch={remove,upsert:row?[[id,row]]:[]};
      const start=performance.now();
      owner=scalar&&arm==='schema'?patchScalars(m,owner,[[id,{reviewed:row.reviewed}]]):edit(m,owner,batch);
      const editMs=performance.now()-start;
      if(row)expected.set(id,row);else expected.delete(id);
      liveCoordinates+=(row?.xy.length??0)-(old?.xy.length??0);
      const replyMs=await publish(id),a=logical();
      events.push({rev,id,op,coordinateCount:row?.xy.length??old.xy.length,editMs,replyMs,...a,liveCoordinates});
      if(checkpoints.has(rev)){
        assert.equal(expected.size,n);hashes.push([rev,await digest(n,i=>expected.get(i))]);ownerHeld.set(rev,owner);
      }
    }
    // All timed edits complete; full retained digests outside timings.
    const rssBeforeVerification=peakRss;
    for(const [r,o] of ownerHeld)assert.equal(await verifyHash(m,o,ids),hashes.find(h=>h[0]===r)[1]);
    for(const a of await Promise.all(ws.map(w=>ask(w,{kind:'verify',roots:[0,1024,2048],ids}))))equal(a.hashes,hashes,'retained full snapshots');
    const final=logical();
    // Existing primitive compactor: current root only, leaves all logical
    // column slots/ranges intact. Packed output is a proxy, not exact reachable bytes.
    const primitive=compactMany(structures(m,owner)),primitivePackedUsed=sums({data:getWorkerData(primitive,{copy:false})});
    const primitiveState=m.startsWith('json')?{map:primitive.map}:{index:primitive.index,columns:Object.fromEntries(Object.keys(owner.columns).map(k=>[k,primitive[k]]))};
    assert.equal(await verifyHash(m,primitiveState,ids),hashes.at(-1)[1]);
    // Semantic live-row repack (existing prototype), also outside edit timings.
    // Old and current readers deliberately overlap during handoff.
    const oldWire=payload(m,owner).wire,oldArenas=oldWire.data.arenas;
    const repackStart=performance.now(),newOwner=repack(m,owner),repackMs=performance.now()-repackStart;
    const freshWire=payload(m,newOwner).wire,freshArenas=freshWire.data.arenas;
    const distinct=new Map([...oldArenas,...freshArenas].map(a=>[a.id,a.used]));
    const handoffUsed=[...distinct.values()].reduce((s,x)=>s+x,0),repackedUsed=sums(freshWire);
    assert.equal(await verifyHash(m,newOwner,ids),hashes.at(-1)[1]);
    for(const a of await Promise.all(ws.map(w=>ask(w,{kind:'handoff',wire:freshWire,ids}))))equal(a,{old:hashes.at(-1)[1],next:hashes.at(-1)[1],initial:hashes[0][1]},'compaction handoff');
    for(const a of await Promise.all(ws.map(w=>ask(w,{kind:'release'}))))assert(a.released);
    const result={arm,pattern,n,buildMs,firstMs,initial,final,events,hashes,rssBeforeVerification,primitivePackedUsed,repackedUsed,repackMs,handoffUsed,verified:true,verifiedSnapshots:9};
    console.log(JSON.stringify(result));
  }finally{await Promise.all(ws.map(w=>w.terminate()));}
}else{
  const [, , output='road-churn-results.json',pattern='geometry',count='100000']=process.argv;
  assert(['geometry','scalar'].includes(pattern));assert(['10000','100000'].includes(count));
  const orders=Array.from({length:3},(_,i)=>modes.map((_,j)=>modes[(i+j)%3])).flatMap(o=>[o,[...o].reverse()]);
  const report={pattern,n:Number(count),rounds:6,rows:[]};
  for(let round=-1;round<orders.length;round++)for(const arm of round<0?modes:orders[round]){
    const c=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'trial',arm,pattern,count],{encoding:'utf8',maxBuffer:32*1024*1024,timeout:300000});
    if(c.status!==0){report.failure={round,arm,status:c.status,signal:c.signal,error:String(c.error??''),stderr:c.stderr};writeFileSync(output,JSON.stringify(report,null,2));throw Error(JSON.stringify(report.failure));}
    const result=JSON.parse(c.stdout);assert(result.verified);result.round=round;report.rows.push(result);
    writeFileSync(output,JSON.stringify(report));
    const {events,...summary}=result;console.log(JSON.stringify({...summary,eventCount:events.length}));
  }
}
