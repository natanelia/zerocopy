import test from 'node:test';
import assert from 'node:assert/strict';
import {createViewportQueue} from './viewport-queue.mjs';
const pub=(revision)=>({revision,wire:{},hold:true});
const dense=(revision)=>({revision,query:{},denseStrategy:'blockscan'});
const narrow=(revision)=>({revision,query:{}});
function controlled(atomicPolicy){
  const requests=[],callbacks=[];
  const queue=createViewportQueue({atomicPolicy,onCancel:f=>callbacks.push(f),
    send:m=>new Promise(resolve=>requests.push({m,reply:(extra={})=>resolve({step:m.step,revision:m.revision,...extra})})),terminate:()=>{}});
  return {queue,requests,callbacks};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('cancel only pure active dense request, drain acknowledgement before publication',async()=>{
  const {queue,requests,callbacks}=controlled('cancel');
  const initial=queue.publish(pub(0));requests[0].reply();await initial;await tick();
  const first=queue.viewport(dense(0));const flag=requests[1].m.cancelFlag;
  assert.equal(Atomics.load(flag,0),0);
  const next=queue.publish(pub(1)),last=queue.viewport(narrow(1));
  assert.equal(Atomics.load(flag,0),1);assert.deepEqual(callbacks,[flag]);
  assert.deepEqual(await first,{status:'superseded'});assert.equal(requests.length,2);
  requests[1].reply({cancelled:true,visible:null});await tick();
  assert.equal(requests[2].m.step,2);assert.equal(requests[2].m.cancelFlag,undefined);
  requests[2].reply();assert.equal((await next).status,'published');await tick();
  assert.equal(requests[3].m.revision,1);assert.equal(requests[3].m.cancelFlag,undefined);
  requests[3].reply({visible:[]});assert.equal((await last).status,'applied');await tick();
  assert.equal(queue.pending,0);queue.close();
});
test('poll control does not set flag; cancelled acknowledgement is invalid',async()=>{
  const {queue,requests,callbacks}=controlled('poll');
  const initial=queue.publish(pub(0));requests[0].reply();await initial;await tick();
  const first=queue.viewport(dense(0));const second=queue.viewport(narrow(0));
  const rejected=assert.rejects(second,/unexpected cancellation acknowledgement/);
  assert.deepEqual(await first,{status:'superseded'});assert.equal(Atomics.load(requests[1].m.cancelFlag,0),0);
  assert.equal(callbacks.length,0);requests[1].reply({cancelled:true,visible:null});await rejected;
  assert.equal(queue.pending,0);
});
