// Proof-only hardened road validation replay. Two actual Node readers; no renderer.
// Same public TIGER/Line JSON ingress, seed, queries, and independent exact oracle.
import assert from 'node:assert/strict';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {Arena,SharedMap,getWorkerData,initWorker,configureMemory} from '../../dist/shared.js';
import {compileSnapshotBoundary} from './schema-snapshot-boundary.mjs';
import {bounds,mixedMatches,validateMixed,key} from './lane-fixture.mjs';
import {packSpatialSeed,spatialFields} from './editor-viewport-index.mjs';
import {jsonSpatialRow,refreshSpatialMembership} from './spatial-membership.mjs';
import {refreshSpatialMembershipEquivalent} from './spatial-equivalence.mjs';
import {packSharedGrid,SharedBaseViewportIndex,sharedGridBytes} from './shared-viewport-grid.mjs';

const definition={id:'number',kind:'number',active:'boolean',left:'number',bottom:'number',right:'number',top:'number',xy:'number[]',roadName:'string?',speedLimit:'number?',reviewed:'boolean',connections:'number[]?'};
const fields=Object.keys(definition),numeric=['id','kind','left','bottom','right','top'],scalars=['active','reviewed','speedLimit','roadName','connections'];
const projection=['id','roadName','speedLimit','reviewed','kind'];
const pick=r=>r===undefined?undefined:Object.fromEntries(projection.map(f=>[f,r[f]]));
const empty={remove:[],upsert:[]};
function digest(n,get){
  const h=createHash('sha256');
  for(let i=0;i<=n;i++){const r=get(i);h.update(JSON.stringify(r===undefined?null:fields.map(f=>r[f]))+'\n');}
  return h.digest('hex');
}
// Reuse the exact earlier block validation loop, through the hardened handle.
function scanBlocks({n,reader,occupancyWord},q){
  const out=[];
  let word=0,wordIndex=-1;
  for(let start=0;start<n;start+=reader.blockSize){
    const end=Math.min(n,start+reader.blockSize),v=reader.load(start,end);
    for(let j=0;j<end-start;j++){
      const i=start+j,w=Math.floor(i/32);
      if(w!==wordIndex){word=occupancyWord(w);wordIndex=w;}
      if(!(word&(1<<(i%32)))||v.kind[j]!==q.kind||
         !(v.left[j]<=q.right&&v.right[j]>=q.left&&v.bottom[j]<=q.top&&v.top[j]>=q.bottom)||
         !reader.scalar('active',j))continue;
      const reviewed=reader.scalar('reviewed',j);
      if(q.reviewedOnly&&reviewed!==true)continue;
      const speed=reader.scalar('speedLimit',j);
      if(q.minimumSpeed&&(speed===null||!(speed>=q.minimumSpeed)))continue;
      const xy=reader.arrayAt(j);
      // Consume the scratch view immediately. The independent oracle still
      // uses full materialized rows and validateMixed.
      let left=Infinity,bottom=Infinity,right=-Infinity,top=-Infinity,zero=0;
      for(let k=0;k<xy.length;k+=2){
        const x=xy[k],y=xy[k+1];
        left=Math.min(left,x);bottom=Math.min(bottom,y);right=Math.max(right,x);top=Math.max(top,y);
        if(k&&x===xy[k-2]&&y===xy[k-1])zero++;
      }
      const valid=Number.isFinite(left)&&Number.isFinite(bottom)&&Number.isFinite(right)&&Number.isFinite(top)&&
        xy.length>=4&&xy.length%2===0&&left===v.left[j]&&right===v.right[j]&&bottom===v.bottom[j]&&top===v.top[j];
      out.push([v.id[j],xy.length/2,zero,valid,left,bottom,right,top,reader.scalar('roadName',j),speed,reviewed,reader.scalar('connections',j)]);
    }
  }
  return out.sort((a,b)=>a[0]-b[0]);
}
const stripEquivalent=arm=>arm.replace(/-equivalent$/,'');
const equivalentArm=arm=>arm.endsWith('-equivalent');
const projectedArm=arm=>stripEquivalent(arm).endsWith('-projected');
const indexIntentArm=arm=>stripEquivalent(arm).replace(/-projected$/,'').endsWith('-index-intent');
const spatialMode=process.env.ROAD_SPATIAL_PROJECTION==='1';
function adapter(arm){
  arm=stripEquivalent(arm);
  if(projectedArm(arm))arm=arm.slice(0,-'-projected'.length);
  if(indexIntentArm(arm))arm=arm.slice(0,-'-index-intent'.length);
  if(['json','json-aa','json-patch','json-patch-aa'].includes(arm))return {
    build:rows=>new SharedMap('object',0,undefined,new Arena()).setMany(rows.map(r=>[key(r.id),r])),
    edit:(s,b)=>{const r=b.remove.length?s.deleteMany(b.remove.map(key)):s;return b.upsert.length?r.setMany(b.upsert.map(([id,v])=>[key(id),v])):r;},
    patch:(s,entries)=>{
      const seen=new Set(),upserts=[];
      for(const [id,patch] of entries){
        assert(!seen.has(id));seen.add(id);
        assert.equal(typeof patch.reviewed,'boolean');
        const k=key(id),row=s.get(k);assert(row);
        upserts.push([k,{...row,...patch}]);
      }
      return s.setMany(upserts);
    },
    get:(s,id)=>s.get(key(id)),
    spatial:(s,id)=>jsonSpatialRow(s.getView(key(id))),
    point:(s,id)=>{const v=s.getView(key(id));return v===undefined?undefined:Object.fromEntries(projection.map(f=>[f,v.get(f)]));},
    broad:(s,q)=>{const out=[];for(const v of s.valuesView()){
      if(v.get('active')!==true||v.get('kind')!==q.kind||v.get('left')>q.right||v.get('right')<q.left||v.get('bottom')>q.top||v.get('top')<q.bottom)continue;
      if(q.reviewedOnly&&v.get('reviewed')!==true)continue;
      if(q.minimumSpeed){const speed=v.get('speedLimit');if(speed===null||speed<q.minimumSpeed)continue;}
      const r=v.toObject();if(mixedMatches(r,q))out.push(validateMixed(r));
    }return out.sort((a,b)=>a[0]-b[0]);},
    wire:s=>getWorkerData({map:s},{copy:false}),
    attach:async(w,previous)=>(await initWorker(w,{previous:previous===undefined?undefined:{map:previous}})).map,
  };
  const singlePassRanges=arm.includes('-range'),capturedValidation=arm.includes('-owned');
  arm=arm.replace('-range','').replace('-owned','');
  assert(['hardened','hardened-patch','hardened-patch-aa','hardened-patch-profile','hardened-patch-warm'].includes(arm));
  let lastEditProfile;
  const t=compileSnapshotBoundary(definition,{createArenas:()=>({index:new Arena(),list:new Arena()}),packedFlags:true,denseBuild:true,singlePassRanges,capturedValidation,
    onEditPhase:['hardened-patch-profile','hardened-patch-warm'].includes(arm)?p=>{lastEditProfile=p;}:undefined,
    splitValidation:process.env.ROAD_LOOKUP_PHASE==='1'?(arm==='hardened-patch-warm'?'warm':'split'):undefined});
  const blocks=t.numericBlocks(numeric,'xy',scalars);
  return {build:t.build,edit:t.edit,patch:t.patchScalars,get:t.get,point:t.project(projection),spatial:t.project(spatialFields),
    takeEditProfile:()=>{const p=lastEditProfile;lastEditProfile=undefined;return p;},
    broad:(s,q)=>blocks(s,r=>scanBlocks(r,q)),wire:s=>t.wire(s,{copy:false}),attach:t.attach,
    readOnly:s=>{assert.throws(()=>t.edit(s,empty),/read-only/);assert.throws(()=>t.patchScalars(s,[]),/read-only/);}};
}
function readOnlyChecks(t,s){t.readOnly?.(s);}
function resultFromOracle(oracle,q,ids,target){
  const visible=[];for(const r of oracle.values())if(mixedMatches(r,q))visible.push(validateMixed(r));
  visible.sort((a,b)=>a[0]-b[0]);
  return {visible,points:ids.map(id=>pick(oracle.get(id))),full:oracle.get(target)};
}
function query(anchor,w,broad){
  const x=anchor.xy[0]+w*125,y=anchor.xy[1];
  return {left:broad?-Infinity:x-200,bottom:broad?-Infinity:y-200,right:broad?Infinity:x+200,top:broad?Infinity:y+200,kind:(anchor.kind+w)%4,reviewedOnly:false,minimumSpeed:0};
}
function traceStep(step,n,oracle){
  const id=(Math.imul(step,8191)>>>0)%n,old=oracle.get(id);
  if([1,2,3,7,8,9].includes(step))assert(old);
  const change=(r,xy)=>({...r,xy,...bounds(xy)});
  if(process.env.ROAD_RANGE_PLAN==='1'&&(step===5||step===8)){
    // 10% dispersed equal-length replacements and 32 changed-length replacements.
    const count=step===5?Math.floor(n/10):32,upsert=[];
    for(let j=0;upsert.length<count;j++){
      const k=(j*97+17)%n,r=oracle.get(k);if(!r)continue;
      const xy=r.xy.slice();
      if(step===5)xy[0]+=1;
      else xy.splice(2,0,(xy[0]+xy[2])/2,(xy[1]+xy[3])/2);
      upsert.push([k,change(r,xy)]);
    }
    return {remove:[],upsert};
  }
  if(step===7&&process.env.ROAD_LOOKUP_PHASE==='1'){
    // Deterministic dispersed same-length geometry moves, not metadata patches.
    const upsert=Array.from({length:Math.floor(n/100)},(_,j)=>{
      const k=(j*97+17)%n,r=oracle.get(k);assert(r);
      const xy=r.xy.slice();xy[0]+=2;
      return [k,change(r,xy)];
    });
    return {remove:[],upsert};
  }
  if(step===1||step===7){const xy=old.xy.slice();xy[0]+=2;return {remove:[],upsert:[[id,change(old,xy)]]};}
  if(step===2||step===8){const xy=old.xy.slice();xy.splice(2,0,(xy[0]+xy[2])/2,(xy[1]+xy[3])/2);return {remove:[],upsert:[[id,change(old,xy)]]};}
  if(step===3)return {remove:[],upsert:[[id,{...old,reviewed:!old.reviewed}]]};
  if(step===4)return {remove:[n-1],upsert:[]};
  if(step===6)return {remove:[],upsert:[[n-1,originalLast]]};
  if(step===9)return {remove:[],upsert:[[n,{...old,id:n,xy:old.xy.slice()}]]};
  if(step===10)return {remove:[n],upsert:[]};
  if(step===11){
    const upsert=Array.from({length:Math.floor(n/100)},(_,j)=>{
      const k=(j*97+17)%n,r=oracle.get(k);assert(r);
      return [k,{...r,reviewed:!r.reviewed}];
    });return {remove:[],upsert};
  }
  return empty;
}
let originalLast;
function apply(oracle,b){for(const id of b.remove)assert(oracle.delete(id));for(const [id,r] of b.upsert)oracle.set(id,r);}
function request(w,msg){
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>bad(Error('worker timeout')),120000);
    const clean=()=>{clearTimeout(timer);w.off('message',ok);w.off('error',bad);w.off('exit',exit);};
    const bad=e=>{clean();reject(e);},exit=c=>bad(Error('worker exit '+c)),ok=r=>{clean();r.error?reject(Error(r.error)):resolve(r);};
    w.once('message',ok);w.once('error',bad);w.once('exit',exit);
    try{w.postMessage(msg);}catch(e){bad(e);}
  });
}
configureMemory({maximumBytes:512*1024*1024});
if(!isMainThread){
  const {arm,n}=workerData,t=adapter(arm),held=new Map();
  let current,index,revision=-1;
  parentPort.on('message',async m=>{
    try{
      if(m.verify){
        assert.equal(held.size,3);
        readOnlyChecks(t,current);
        const fork=await t.attach(m.fork,current);readOnlyChecks(t,fork);
        parentPort.postMessage({roots:[...held].map(([step,s])=>[step,digest(n,id=>t.get(s,id))]),fork:digest(n,id=>t.get(fork,id))});return;
      }
      const start=performance.now();
      assert.equal(m.step,revision+1);
      if(m.wire)current=await t.attach(m.wire,current);
      const attached=performance.now();
      let membershipProfile,invalidatedCached=0;
      if(m.step===0)index=new SharedBaseViewportIndex(m.grid,n,256);
      else if(m.metadataOnly){
        // Trusted sequential reviewed-only intent; invalidate content, not membership.
        assert(indexIntentArm(arm)&&m.wire&&m.changed.length>0);
        for(const id of m.changed)if(index.cache.delete(id))invalidatedCached++;
      }else if(spatialMode){
        const refresh=equivalentArm(arm)?refreshSpatialMembershipEquivalent:refreshSpatialMembership;
        membershipProfile=refresh(index,m.changed,id=>(projectedArm(arm)?t.spatial:t.get)(current,id));
        invalidatedCached=membershipProfile.invalidatedCached??0;
      }else for(const id of m.changed){const r=t.get(current,id);if(r)index.upsert(r);else index.remove(id);}
      const indexed=performance.now();
      if([0,6,12].includes(m.step))held.set(m.step,current);
      const result=m.broad?{visible:t.broad(current,m.q),loaded:0,hits:0}:index.query(m.q,id=>t.get(current,id),mixedMatches,validateMixed,{cacheMisses:spatialMode});
      const {visible,loaded,hits}=result;
      const scanned=performance.now(),points=m.ids.map(id=>t.point(current,id)),full=t.get(current,m.target);
      revision=m.step;
      parentPort.postMessage({step:m.step,visible,points,full,attachMs:attached-start,indexMs:indexed-attached,scanMs:scanned-indexed,pointAndFullMs:performance.now()-scanned,
        membershipUpdates:m.step===0?0:m.metadataOnly?0:membershipProfile?.upserted!==undefined?membershipProfile.upserted+membershipProfile.removed:m.changed.length,overlayRows:index.rows.size,shadowRows:index.shadow.size,membershipProfile,invalidatedCached,loaded,hits});
    }catch(e){parentPort.postMessage({error:String(e?.stack??e)});}
  });
}else{
  async function trial(n,arm,scenario){
    const t=adapter(arm),rows=JSON.parse(readFileSync('road-input/roads-'+n+'.json','utf8'));
    assert.equal(rows.length,n);for(let i=0;i<n;i++)assert.equal(rows[i].id,i);
    originalLast=rows[n-1];
    const oracle=new Map(rows.map(r=>[r.id,r])),held=new Map(),roots=new Map(),workers=[],rss=[],events=[];
    const sample=()=>rss.push(process.memoryUsage().rss);
    let current,grid,buildMs,seedMs,spawnMs,coldMs,usedBytes,queryOnlyMs=0;
    try{
      sample();const a=performance.now();
      current=t.build(rows);const b=performance.now();
      grid=packSharedGrid(packSpatialSeed(rows),256);const c=performance.now();
      for(let w=0;w<2;w++)workers.push(new Worker(new URL(import.meta.url),{workerData:{arm,n}}));
      const d=performance.now();buildMs=b-a;seedMs=c-b;spawnMs=d-c;
      for(let step=0;step<=12;step++){
        const batch=step===0?empty:traceStep(step,n,oracle),changed=[...new Set([...batch.remove,...batch.upsert.map(e=>e[0])])],broad=scenario==='validation'&&[4,8,12].includes(step);
        const anchor=rows[(step*997+5)%n],target=step===4?n-1:step===9?n:anchor.id;
        const queries=workers.map((_,w)=>({q:query(anchor,w,broad),ids:Array.from({length:64},(_,j)=>(step*113+w*73+j*997)%n).concat(n+1),target}));
        // Explicit caller metadata intent. Constructed outside timing, like the
        // full replacement command; the JSON patch arm reads/merges in timing.
        const usePatch=arm.includes('-patch')&&(step===3||step===11);
        const patch=usePatch?batch.upsert.map(([id,row])=>[id,{reviewed:row.reviewed}]):undefined;
        if(usePatch){
          assert.equal(batch.remove.length,0);
          if(process.env.ROAD_INDEX_INTENT==='1'){
            // Independent oracle: no membership or geometry change is hidden.
            for(const [id,row] of batch.upsert){const before=oracle.get(id);assert(before);for(const f of fields)if(f!=='reviewed')assert.deepEqual(row[f],before[f]);}
            for(let j=0;j<queries.length;j++){
              const [id,row]=batch.upsert[j===0?0:batch.upsert.length-1];
              queries[j].q={left:row.left,bottom:row.bottom,right:row.right,top:row.top,kind:row.kind,reviewedOnly:true,minimumSpeed:0};
              queries[j].ids[0]=id;queries[j].target=id;
            }
          }
        }
        if(spatialMode&&(step===7||step===11)){
          // Revisit the same two changed active IDs at the metadata edit.
          const active=batch.upsert.filter(([,r])=>r.active);assert(active.length>=2);
          for(let j=0;j<queries.length;j++){
            const [id,row]=active[j===0?0:active.length-1];
            queries[j].q={left:row.left,bottom:row.bottom,right:row.right,top:row.top,kind:row.kind,reviewedOnly:step===11,minimumSpeed:0};
            queries[j].target=id;queries[j].ids[0]=id;
          }
        }
        const tick=performance.now();
        const metadataOnly=!equivalentArm(arm)&&indexIntentArm(arm)&&usePatch&&patch.every(([,p])=>Object.keys(p).length===1&&typeof p.reviewed==='boolean');
        if(changed.length)current=usePatch?t.patch(current,patch):t.edit(current,batch);
        const written=performance.now(),editProfile=t.takeEditProfile?.();
        if(arm.includes('-profile')||arm.includes('-warm')){
          assert.equal(Boolean(editProfile),changed.length>0&&!usePatch);
          if(editProfile&&process.env.ROAD_LOOKUP_PHASE==='1'){
            for(const k of ['deletionLookupMs','ownedRowValidationMs','prewarmMs','upsertLookupMs'])assert(Number.isFinite(editProfile[k])&&editProfile[k]>=0);
          }
        }
        const wire=step===0||changed.length?t.wire(current):undefined,packed=performance.now();
        const replies=await Promise.all(workers.map((w,j)=>request(w,{step,wire,grid:step===0?grid:undefined,changed,broad,metadataOnly,...queries[j]})));
        const end=performance.now();sample();
        if(wire){const arenas=(wire.data??wire).arenas;usedBytes=arenas.reduce((s,x)=>s+x.used,0);}
        if(step===0)coldMs=buildMs+seedMs+spawnMs+end-tick;
        if(broad&&!changed.length)queryOnlyMs+=end-tick;
        const verifiedStart=performance.now();apply(oracle,batch);
        for(let j=0;j<2;j++){
          const r=replies[j],q=queries[j];assert.equal(r.step,step);
          if(equivalentArm(arm)&&step>0){
            assert(r.membershipProfile);
            assert.equal(r.membershipUpdates,r.membershipProfile.upserted+r.membershipProfile.removed);
            assert.equal(r.membershipProfile.equivalent+r.membershipProfile.upserted+r.membershipProfile.removed,changed.length);
          }else if(equivalentArm(arm))assert.equal(r.membershipUpdates,0);
          else assert.equal(r.membershipUpdates,step===0||metadataOnly?0:changed.length);
          assert.deepEqual({visible:r.visible,points:r.points,full:r.full},resultFromOracle(oracle,q.q,q.ids,q.target));
        }
        if([0,6,12].includes(step)){held.set(step,current);roots.set(step,digest(n,id=>oracle.get(id)));}
        events.push({step,broad,changed:changed.length,editIntent:usePatch?'patch':'replacement',writeMs:written-tick,wireMs:packed-written,roundTripMs:end-packed,totalMs:end-tick,usedBytes,editProfile,verifiedMs:performance.now()-verifiedStart,
          readers:replies.map(({visible,attachMs,indexMs,scanMs,pointAndFullMs,membershipUpdates,overlayRows,shadowRows,membershipProfile,invalidatedCached,loaded,hits})=>({count:visible.length,attachMs,indexMs,scanMs,pointAndFullMs,membershipUpdates,overlayRows,shadowRows,membershipProfile,invalidatedCached,loaded,hits}))});
      }
      // Independent fork of initial snapshot, while old/current roots stay live.
      const forkRow={...rows[0],reviewed:!rows[0].reviewed};
      const fork=t.edit(held.get(0),{remove:[],upsert:[[0,forkRow]]});
      const forkDigest=digest(n,id=>id===0?forkRow:rows[id]);
      const forkWire=t.wire(fork),expected={roots:[...roots],fork:forkDigest};
      assert.equal(digest(n,id=>t.get(fork,id)),forkDigest);
      for(const [step,s] of held)assert.equal(digest(n,id=>t.get(s,id)),roots.get(step));
      const checks=await Promise.all(workers.map(w=>request(w,{verify:true,fork:forkWire})));
      for(const r of checks)assert.deepEqual(r,expected);
      if(spatialMode)for(const w of workers){
        // The revision guard runs before attachment or membership mutation.
        await assert.rejects(request(w,{step:12}),/AssertionError/);
        await assert.rejects(request(w,{step:14}),/AssertionError/);
      }
      return {n,arm,scenario,buildMs,seedMs,spawnMs,coldMs,queryOnlyMs,gridBytes:sharedGridBytes(grid),events,usedBytes,sampledRssBytes:Math.max(...rss),rssSamples:rss,fullRootChecks:12,verified:true};
    }finally{await Promise.all(workers.map(w=>w.terminate()));}
  }
  const args=process.argv.slice(2);
  if(args[0]==='trial'){
    const n=Number(args[1]),arm=args[2],scenario=args[3];
    assert([10000,100000].includes(n));assert(['sparse','validation'].includes(scenario));
    console.log(JSON.stringify(await trial(n,arm,scenario)));
  }else{
    const n=Number(args[0]),scenario=args[1],patchMode=args[2]==='patch-intent',profileMode=args[2]==='edit-profile',indexMode=args[2]==='index-intent',lookupMode=args[2]==='lookup-phase',spatialProjectionMode=args[2]==='spatial-projection',spatialEquivalenceMode=args[2]==='spatial-equivalence',ownedMode=args[2]==='owned-validation',rangePlanMode=args[2]==='range-plan'||ownedMode;
    const arms=spatialEquivalenceMode?['hardened-patch-projected','hardened-patch-aa-projected','hardened-patch-projected-equivalent','hardened-patch-aa-projected-equivalent']:ownedMode?['json-patch-index-intent','hardened-patch-index-intent-projected','hardened-patch-owned-index-intent-projected','hardened-patch-aa-index-intent-projected','hardened-patch-profile-index-intent-projected','hardened-patch-owned-profile-index-intent-projected']:rangePlanMode?['json-patch-index-intent','hardened-patch-index-intent-projected','hardened-patch-range-index-intent-projected','hardened-patch-aa-index-intent-projected','hardened-patch-profile-index-intent-projected','hardened-patch-range-profile-index-intent-projected']:spatialProjectionMode?['json-patch-index-intent','json-patch-index-intent-projected','hardened-patch-index-intent','hardened-patch-index-intent-projected','hardened-patch-aa-index-intent']:lookupMode?['json-patch-index-intent','hardened-patch-index-intent','hardened-patch-aa-index-intent','hardened-patch-profile-index-intent','hardened-patch-warm-index-intent']:indexMode?['json-patch','json-patch-index-intent','hardened-patch','hardened-patch-index-intent','hardened-patch-aa']:profileMode?['hardened-patch','hardened-patch-aa','hardened-patch-profile']:patchMode?['json','json-patch','hardened','hardened-patch','json-patch-aa']:['json','hardened','json-aa'];
    assert([10000,100000].includes(n));assert(['sparse','validation'].includes(scenario));
    if(patchMode||profileMode||indexMode||lookupMode||spatialProjectionMode||spatialEquivalenceMode||rangePlanMode)assert(n===100000&&scenario==='sparse');
    // Balanced cyclic orders keep each arm in each measured position equally often.
    const orders=rangePlanMode?Array.from({length:6},(_,i)=>[0,1,5,2,4,3].map(j=>(i+j)%arms.length)):spatialEquivalenceMode?(()=>{const forward=Array.from({length:arms.length},(_,i)=>Array.from({length:arms.length},(_,j)=>(i+j)%arms.length));return [...forward,...forward.map(order=>order.slice().reverse()),...forward];})():patchMode||indexMode||lookupMode||spatialProjectionMode?Array.from({length:10},(_,i)=>{
      const order=Array.from({length:arms.length},(_,j)=>(i+j)%arms.length);
      return i<5?order:order.reverse();
    }):[[0,1,2],[1,2,0],[2,0,1],[2,1,0],[1,0,2],[0,2,1]];
    for(let round=0;round<orders.length;round++)for(const k of orders[round]){
      const arm=arms[k],r=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'trial',String(n),arm,scenario],{encoding:'utf8',timeout:240000,maxBuffer:4*1024*1024,env:{...process.env,ROAD_INDEX_INTENT:indexMode||lookupMode||spatialProjectionMode||spatialEquivalenceMode||rangePlanMode?'1':'0',ROAD_LOOKUP_PHASE:lookupMode||spatialProjectionMode||spatialEquivalenceMode||rangePlanMode?'1':'0',ROAD_SPATIAL_PROJECTION:spatialProjectionMode||spatialEquivalenceMode||rangePlanMode?'1':'0',ROAD_SPATIAL_EQUIVALENCE:spatialEquivalenceMode?'1':'0',ROAD_RANGE_PLAN:rangePlanMode?'1':'0'}});
      if(r.error)throw r.error;if(r.status!==0)throw Error(arm+' trial failed '+r.status+'\n'+r.stdout+'\n'+r.stderr);
      const result=JSON.parse(r.stdout.trim());assert.equal(result.arm,arm);assert.equal(result.verified,true);
      console.log(JSON.stringify({...result,round}));
    }
  }
}
