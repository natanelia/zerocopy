import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Worker} from 'node:worker_threads';
import {readFileSync} from 'node:fs';
import {Arena} from '../../dist/shared.js';
import {compileSnapshotBoundary} from './schema-snapshot-boundary.mjs';
// Reuse the exact terminal-notification candidate from the prior protocol screen.
const pinned=readFileSync(new URL('./recovery-pinned-viewport-queue.mjs',import.meta.url),'utf8');
const blob=createHash('sha1').update(`blob ${Buffer.byteLength(pinned)}\0`).update(pinned).digest('hex');
assert.equal(blob,'36db36a07ae749b5c579ac3cac5931f4e64c9fb5');
const candidate=pinned.replace('cancel=clearTimeout}={})','cancel=clearTimeout,onTerminal=()=>{}}={})')
  .replace('    worker.terminate();\n  }','    try { worker.terminate(); } finally { onTerminal(reason); }\n  }');
assert.notEqual(candidate,pinned);
const {createViewportQueue,createWorkerTransport}=await import('data:text/javascript;base64,'+Buffer.from(candidate).toString('base64'));
import {mixedLane,bounds} from './lane-fixture.mjs';

const definition={id:'number',kind:'number',active:'boolean',left:'number',bottom:'number',right:'number',top:'number',xy:'number[]',roadName:'string?',speedLimit:'number?',reviewed:'boolean',connections:'number[]?'};
const initial=Array.from({length:1024},(_,i)=>mixedLane(i));
const ids=[...initial.map(r=>r.id),1024];
const changedGeometry=initial[3].xy.slice();changedGeometry.splice(2,0,(changedGeometry[0]+changedGeometry[2])/2,(changedGeometry[1]+changedGeometry[3])/2);
const replacement={...initial[3],xy:changedGeometry,...bounds(changedGeometry),roadName:'道路/🛣️',speedLimit:60};
const appended=mixedLane(1024);
const batch={remove:[7],upsert:[[3,replacement],[1024,appended]]};
const oracle=new Map(initial.map(r=>[r.id,r]));
const editedOracle=new Map(oracle);editedOracle.delete(7);editedOracle.set(3,replacement);editedOracle.set(1024,appended);
function digest(get,size){
  const hash=createHash('sha256');
  // Project using schema order, independent from the stored column layout.
  for(const id of ids){
    const row=get(id);
    hash.update(JSON.stringify(row===undefined?null:Object.fromEntries(Object.keys(definition).map(k=>[k,row[k]])))+'\n');
  }
  return {size,hash:hash.digest('hex')};
}
const original=digest(id=>oracle.get(id),oracle.size),edited=digest(id=>editedOracle.get(id),editedOracle.size);
const secondGeometry=initial[8].xy.slice();secondGeometry[0]+=2;
const secondRow={...initial[8],xy:secondGeometry,...bounds(secondGeometry),reviewed:!initial[8].reviewed};
const secondBatch={remove:[10],upsert:[[8,secondRow]]};
const latestOracle=new Map(editedOracle);latestOracle.delete(10);latestOracle.set(8,secondRow);
const latestDigest=digest(id=>latestOracle.get(id),latestOracle.size);
assert.notDeepEqual(latestDigest,edited);
assert.notDeepEqual(original,edited);
function makeLane(lane,onTerminal){
  const worker=new Worker(new URL('./schema-worker-recovery-worker.mjs',import.meta.url),{workerData:{definition,ids,lane}});
  const handlers=new Map();let done,terminations=0;
  // An error racing intentional termination must not become an unhandled
  // EventEmitter error after the transport removes its own listeners.
  worker.on('error',()=>{});
  const exited=new Promise(resolve=>worker.once('exit',resolve));
  const endpoint={
    addEventListener(type,fn){
      const cb=type==='message'?data=>fn({data}):fn;
      const exit=code=>{if(!done)fn({message:`worker exited (${code})`});};
      handlers.set(type,{cb,exit});worker.on(type,cb);
      if(type==='error')worker.on('exit',exit);
    },
    removeEventListener(type){
      const h=handlers.get(type);if(!h)return;
      worker.off(type,h.cb);worker.off('exit',h.exit);handlers.delete(type);
    },
    postMessage(m){worker.postMessage(m);},
    terminate(){terminations++;done??=worker.terminate();}
  };
  const transport=createWorkerTransport(endpoint,{timeoutMs:20000,onTerminal});
  const queue=createViewportQueue(transport);
  return {queue,get terminations(){return terminations;},get listeners(){return handlers.size;},async close(){queue.close();await exited;}};
}
function createConsumer(){
  let epoch,latest,confirmed=-1;
  return {
    install(e){epoch=e;latest=undefined;confirmed=-1;},
    confirm(e,revision){assert.equal(e,epoch);confirmed=revision;latest=undefined;},
    begin(e,ownerRevision,wireRevision){assert.equal(e,epoch);return latest={epoch:e,ownerRevision,wireRevision};},
    invalidate(e){if(epoch===e){epoch=undefined;latest=undefined;confirmed=-1;}},
    apply(t,replies,fn){
      if(!epoch||t!==latest||t.epoch!==epoch||t.ownerRevision!==confirmed||replies.length!==4||
        !replies.every((r,i)=>r.status==='applied'&&r.answer.lane===i&&r.answer.revision===t.wireRevision))return false;
      fn(replies);return true;
    }
  };
}
function checkReplies(replies,status,revision,current,history){
  assert.equal(replies.length,4);
  for(const [i,r] of replies.entries()){
    assert.equal(r.status,status);assert.equal(r.answer.lane,i);assert.equal(r.answer.revision,revision);
    assert.deepEqual(r.answer.current,current);assert.deepEqual(r.answer.history,history);
  }
}
for(const copy of [false,true])test(copy?'copied checkpoint recovery':'shared checkpoint recovery',{timeout:90000},async()=>{
  const table=compileSnapshotBoundary(definition,{createArenas:()=>({index:new Arena(),list:new Arena()})});
  const old=table.build(initial);
  const oldWire=table.wire(old,{copy});
  assert.equal(oldWire.data.arenas.length,2);
  assert.deepEqual(digest(id=>table.get(old,id),table.size(old)),original);
  const guard=createConsumer(),epoch={};
  let activeEpoch,activePool=[],invalidations=0,recovery=[],applied=0;
  function invalidate(e,reason){
    if(activeEpoch!==e)return;
    activeEpoch=undefined;invalidations++;guard.invalidate(e);
    for(const l of activePool)l.queue.close(reason);
  }
  function install(e){
    activeEpoch=e;guard.install(e);
    return activePool=Array.from({length:4},(_,i)=>makeLane(i,reason=>invalidate(e,reason)));
  }
  const oldPool=install(epoch);
  try{
    checkReplies(await Promise.all(oldPool.map(l=>l.queue.publish({revision:0,wire:oldWire}))),'published',0,original,original);
    guard.confirm(epoch,0);
    const oldToken=guard.begin(epoch,0,0);
    const oldReplies=await Promise.all(oldPool.map(l=>l.queue.viewport({revision:0})));
    checkReplies(oldReplies,'applied',0,original,original);
    assert(guard.apply(oldToken,oldReplies,()=>applied++));
    // Commit only after the old pool has attached and queried revision zero.
    const owner=table.edit(old,batch),newWire=table.wire(owner,{copy});
    assert.equal(newWire.data.arenas.length,2);
    assert.deepEqual(digest(id=>table.get(owner,id),table.size(owner)),edited);
    for(const arena of newWire.data.arenas)assert.equal(copy,arena.copy instanceof Uint8Array);
    guard.confirm(epoch,1);
    // Lane 0 ACKs before lane 1 attaches and fails.
    const acknowledged=await oldPool[0].queue.publish({revision:1,wire:newWire});
    assert.equal(acknowledged.status,'published');assert.deepEqual(acknowledged.answer.current,edited);
    assert.deepEqual(acknowledged.answer.history,original);
    const failed=oldPool[1].queue.publish({revision:1,wire:newWire,failAfterAttach:true});
    const pending=oldPool[1].queue.viewport({revision:1});
    const failure=await Promise.allSettled([failed,pending]);
    for(const f of failure){assert.equal(f.status,'rejected');assert.match(f.reason.message,new RegExp('injected after attach: '+edited.hash));}
    assert.equal(invalidations,1);
    await Promise.all(oldPool.map(l=>l.close()));
    assert(oldPool.every(l=>l.terminations===1&&l.queue.pending===0&&l.listeners===0));
    assert(!guard.apply(oldToken,oldReplies,()=>applied++));
    // Keep the independently confirmed owner revision; do not roll it back
    // because the readers failed. Recreate the pool from full checkpoint.
    const nextEpoch={};recovery=install(nextEpoch);
    guard.confirm(nextEpoch,1);
    const token=guard.begin(nextEpoch,1,0);
    const checkpoint={revision:0,wire:newWire,historyWire:oldWire};
    const first=await recovery[0].queue.publish(checkpoint);
    assert.equal(first.status,'published');assert.deepEqual(first.answer.current,edited);
    assert.deepEqual(first.answer.history,original);
    // Second owner commit while only one replacement reader has attached.
    const latest=table.edit(owner,secondBatch),latestWire=table.wire(latest,{copy});
    guard.confirm(nextEpoch,2);
    const checkpointReplies=[first,...await Promise.all(recovery.slice(1).map(l=>l.queue.publish(checkpoint)))];
    checkReplies(checkpointReplies,'published',0,edited,original);
    const obsolete=await Promise.all(recovery.map(l=>l.queue.viewport({revision:0})));
    checkReplies(obsolete,'applied',0,edited,original);
    assert(!guard.apply(token,obsolete,()=>applied++));
    assert.deepEqual(obsolete.map(r=>[r.answer.step,r.answer.revision]),oldReplies.map(r=>[r.answer.step,r.answer.revision]));
    // All four readers must advance to the latest owner revision before UI commit.
    checkReplies(await Promise.all(recovery.map(l=>l.queue.publish({revision:1,wire:latestWire,historyWire:newWire}))),'published',1,latestDigest,edited);
    const currentToken=guard.begin(nextEpoch,2,1);
    const replies=await Promise.all(recovery.map(l=>l.queue.viewport({revision:1})));
    checkReplies(replies,'applied',1,latestDigest,edited);
    assert(!guard.apply(oldToken,oldReplies,()=>applied++));
    assert(!guard.apply(currentToken,replies.slice(0,3),()=>applied++));
    assert(!guard.apply(currentToken,[...replies].reverse(),()=>applied++));
    assert(guard.apply(currentToken,replies,()=>applied++));assert.equal(applied,2);
    invalidate(epoch,Error('late old epoch'));assert.equal(invalidations,1);
    assert(guard.apply(currentToken,replies,()=>{}));
    assert.deepEqual(digest(id=>table.get(old,id),table.size(old)),original);
    assert.deepEqual(digest(id=>table.get(owner,id),table.size(owner)),edited);
    assert.deepEqual(digest(id=>table.get(latest,id),table.size(latest)),latestDigest);
    console.log(JSON.stringify({copy,readers:4,rows:initial.length,partialAck:acknowledged.answer.current,oldRoot:original,intermediate:edited,recovered:latestDigest,invalidations,oldEpochTerminations:oldPool.map(l=>l.terminations)}));
  }finally{activeEpoch=undefined;await Promise.all([...oldPool,...recovery].map(l=>l.close()));}
});
