// Proof only: exact viewport queue, real Node worker threads, simulated snapshots.
// A local queue's applied status is not a cross-reader commit permission.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Worker} from 'node:worker_threads';
import {createViewportQueue,createWorkerTransport} from './viewport-queue.mjs';
const source=readFileSync(new URL('./viewport-queue.mjs',import.meta.url));
assert.equal(createHash('sha1').update(`blob ${source.length}\0`).update(source).digest('hex'),'36db36a07ae749b5c579ac3cac5931f4e64c9fb5');
const workerCode=`const {parentPort,workerData:lane}=require('node:worker_threads');
let step=-1,revision=-1,value;
parentPort.on('message',m=>{
  if(m.step!==++step)throw Error('step');
  if(m.wire){if(m.revision!==revision+1)throw Error('publication');
    if(m.wire.failLane===lane)throw Error('injected publication failure');
    revision=m.revision;value=m.wire.value;
  }
  if(m.revision!==revision)throw Error('revision');
  parentPort.postMessage({step,revision,value,query:m.query,lane});
});`;
function deferred(){let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};}
function makeLane(i){
  const worker=new Worker(workerCode,{eval:true,workerData:i}),listeners=new Map();
  let done,terminations=0;
  const endpoint={
    addEventListener(type,fn){const cb=type==='message'?data=>fn({data}):fn;listeners.set(type,cb);worker.on(type,cb);},
    removeEventListener(type){worker.off(type,listeners.get(type));listeners.delete(type);},
    postMessage:m=>worker.postMessage(m),
    terminate(){terminations++;done??=worker.terminate();},
  };
  const transport=createWorkerTransport(endpoint,{timeoutMs:3000});
  const queue=createViewportQueue(transport);
  return {queue,get terminations(){return terminations;},async close(){queue.close();await done;}};
}
// Candidate consumer fence. Wire revisions are local to a worker epoch; owner
// revision/checkpoint identity must be tracked separately by the application.
function fence(){
  let epoch=null,generation=0,confirmed=-1;
  return {
    install(next){epoch=next;generation++;confirmed=-1;},
    begin(revision){return {epoch,generation:++generation,revision};},
    confirm(t){if(t.epoch===epoch)confirmed=t.revision;},
    invalidate(t){if(t.epoch===epoch){epoch=null;generation++;confirmed=-1;}},
    commit(t,replies,apply){
      if(epoch===null||t.epoch!==epoch||t.generation!==generation||t.revision!==confirmed||!complete(t,replies))return false;
      apply(replies.map(r=>r.answer));return true;
    },
  };
}
function complete(t,replies){return replies.length===4&&replies.every((r,i)=>r.status==='applied'&&r.answer.revision===t.revision&&r.answer.lane===i);}
async function group(guard,value){
  const lanes=Array.from({length:4},(_,i)=>makeLane(i));
  const epoch={};guard.install(epoch);
  const publish=async (revision,value,failLane)=>{
    const t=guard.begin(revision);
    try{
      const result=await Promise.all(lanes.map(l=>l.queue.publish({revision,wire:{value,failLane}})));
      assert.ok(result.every(r=>r.status==='published'&&r.answer.revision===revision));
      guard.confirm(t);return result;
    }catch(error){guard.invalidate(t);await Promise.all(lanes.map(l=>l.close()));throw error;}
  };
  const query=async (revision,query)=>{
    const t=guard.begin(revision);
    const replies=await Promise.all(lanes.map(l=>l.queue.viewport({revision,query})));
    return {t,replies};
  };
  await publish(0,value);
  return {lanes,publish,query,close:()=>Promise.all(lanes.map(l=>l.close()))};
}
const guard=fence(),old=await group(guard,'old checkpoint');
let next;
const checks=[];
const verify=(name,packet,baseline,candidate,value)=>{
  const {t,replies}=packet,output=[];
  assert.equal(complete(t,replies),baseline);
  assert.equal(guard.commit(t,replies,rows=>output.push(...rows.map(r=>r.value))),candidate);
  assert.deepEqual(output,candidate?Array(4).fill(value):[]);
  checks.push({name,baseline,candidate});
};
try{
  // Deferred decoding/upload can outlive an all-applied result. Hold its
  // consumer continuation explicitly; no timer or CPU-speed assumptions.
  const earlier=await old.query(0,'earlier'),gate=deferred();
  const delayed=gate.promise.then(()=>verify('older same-revision result',earlier,true,false));
  const latest=await old.query(0,'latest');gate.resolve();await delayed;
  verify('latest complete result',latest,true,true,'old checkpoint');
  await old.publish(1,'confirmed edit');
  verify('old result after publication',latest,true,false);
  const confirmed=await old.query(1,'confirmed');
  verify('confirmed edit',confirmed,true,true,'confirmed edit');
  // Actual worker exception on one lane: fail closed, discard the whole epoch.
  await assert.rejects(old.publish(2,'unconfirmed edit',2),/injected publication failure/);
  assert.ok(old.lanes.every(l=>l.terminations===1&&l.queue.pending===0));
  verify('completed result from failed epoch',confirmed,true,false);
  await assert.rejects(old.query(2,'closed'),/reader closed|injected publication failure/);
  // New queues restart their wire step/revision counters. The old epoch's
  // revision-0 replies have the same step/revision as the new epoch's first query.
  next=await group(guard,'confirmed owner checkpoint');
  const recovered=await next.query(0,'recovered');
  assert.deepEqual(earlier.replies.map(r=>[r.answer.step,r.answer.revision]),recovered.replies.map(r=>[r.answer.step,r.answer.revision]));
  verify('old epoch with matching step and revision',earlier,true,false);
  verify('recovered checkpoint',recovered,true,true,'confirmed owner checkpoint');
  // A partial or reordered group is never usable even with a current token.
  verify('partial group',{t:recovered.t,replies:recovered.replies.slice(0,3)},false,false);
  verify('reordered group',{t:recovered.t,replies:[...recovered.replies].reverse()},false,false);
  console.log(JSON.stringify({readers:4,checks,failedEpochTerminations:old.lanes.map(l=>l.terminations)}));
}finally{await old.close();await next?.close();}
