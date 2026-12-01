import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Worker} from 'node:worker_threads';
import {Arena} from '../../dist/shared.js';
import {compileSnapshotBoundary} from './schema-snapshot-boundary.mjs';
import {createViewportQueue,createWorkerTransport} from './recovery-pinned-viewport-queue.mjs';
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
assert.notDeepEqual(original,edited);
function makeLane(lane){
  const worker=new Worker(new URL('./schema-worker-recovery-worker.mjs',import.meta.url),{workerData:{definition,ids,lane}});
  const handlers=new Map();let done,terminations=0;
  const endpoint={
    addEventListener(type,fn){const cb=type==='message'?data=>fn({data}):fn;handlers.set(type,cb);worker.on(type,cb);},
    removeEventListener(type){worker.off(type,handlers.get(type));handlers.delete(type);},
    postMessage(m){worker.postMessage(m);},
    terminate(){terminations++;done??=worker.terminate();}
  };
  const transport=createWorkerTransport(endpoint,{timeoutMs:20000});
  const queue=createViewportQueue(transport);
  return {queue,get terminations(){return terminations;},async close(){queue.close();await done;}};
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
  const old=table.build(initial),owner=table.edit(old,batch);
  const oldWire=table.wire(old,{copy}),newWire=table.wire(owner,{copy});
  assert.equal(oldWire.data.arenas.length,2);
  assert.equal(newWire.data.arenas.length,2);
  assert.deepEqual(digest(id=>table.get(old,id),table.size(old)),original);
  assert.deepEqual(digest(id=>table.get(owner,id),table.size(owner)),edited);
  for(const arena of newWire.data.arenas)assert.equal(copy,arena.copy instanceof Uint8Array);
  const guard=createConsumer(),epoch={},oldPool=Array.from({length:4},(_,i)=>makeLane(i));
  let recovery=[];let applied=0;
  try{
    guard.install(epoch);
    checkReplies(await Promise.all(oldPool.map(l=>l.queue.publish({revision:0,wire:oldWire}))),'published',0,original,original);
    guard.confirm(epoch,0);
    const oldToken=guard.begin(epoch,0,0);
    const oldReplies=await Promise.all(oldPool.map(l=>l.queue.viewport({revision:0})));
    checkReplies(oldReplies,'applied',0,original,original);
    assert(guard.apply(oldToken,oldReplies,()=>applied++));
    // Independent owner commits revision 1. Lane 0 ACKs it before lane 1
    // starts attaching, so no timing assumption is needed to cause a split.
    const acknowledged=await oldPool[0].queue.publish({revision:1,wire:newWire});
    assert.equal(acknowledged.status,'published');assert.deepEqual(acknowledged.answer.current,edited);
    assert.deepEqual(acknowledged.answer.history,original);
    const failed=oldPool[1].queue.publish({revision:1,wire:newWire,failAfterAttach:true});
    const pending=oldPool[1].queue.viewport({revision:1});
    const failure=await Promise.allSettled([failed,pending]);
    for(const f of failure){assert.equal(f.status,'rejected');assert.match(f.reason.message,new RegExp('injected after attach: '+edited.hash));}
    guard.invalidate(epoch);
    await Promise.all(oldPool.map(l=>l.close()));
    assert(oldPool.every(l=>l.terminations===1&&l.queue.pending===0));
    assert(!guard.apply(oldToken,oldReplies,()=>applied++));
    // Keep the independently confirmed owner revision; do not roll it back
    // because the readers failed. Recreate the pool from full checkpoint.
    const nextEpoch={};recovery=Array.from({length:4},(_,i)=>makeLane(i));
    guard.install(nextEpoch);
    checkReplies(await Promise.all(recovery.map(l=>l.queue.publish({revision:0,wire:newWire,historyWire:oldWire}))),'published',0,edited,original);
    guard.confirm(nextEpoch,1);
    const token=guard.begin(nextEpoch,1,0);
    const replies=await Promise.all(recovery.map(l=>l.queue.viewport({revision:0})));
    checkReplies(replies,'applied',0,edited,original);
    assert.deepEqual(replies.map(r=>[r.answer.step,r.answer.revision]),oldReplies.map(r=>[r.answer.step,r.answer.revision]));
    assert(!guard.apply(oldToken,oldReplies,()=>applied++));
    assert(!guard.apply(token,replies.slice(0,3),()=>applied++));
    assert(!guard.apply(token,[...replies].reverse(),()=>applied++));
    assert(guard.apply(token,replies,()=>applied++));assert.equal(applied,2);
    // A delayed failure callback from the old epoch cannot invalidate the new one.
    guard.invalidate(epoch);assert(guard.apply(token,replies,()=>{}));
    assert.deepEqual(digest(id=>table.get(old,id),table.size(old)),original);
    assert.deepEqual(digest(id=>table.get(owner,id),table.size(owner)),edited);
    console.log(JSON.stringify({copy,readers:4,rows:initial.length,partialAck:acknowledged.answer.current,failedAfterAttach:edited.hash,oldRoot:original,recovered:edited,oldEpochTerminations:oldPool.map(l=>l.terminations)}));
  }finally{await Promise.all([...oldPool,...recovery].map(l=>l.close()));}
});
