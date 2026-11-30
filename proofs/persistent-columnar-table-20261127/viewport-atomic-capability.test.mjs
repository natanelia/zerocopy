// Proof-only: pinned queue protocol, actual Node worker threads, simulated
// browser capability absence / allocation failure. No WASM or performance claim.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {Worker} from 'node:worker_threads';
import {setTimeout as delay} from 'node:timers/promises';

const source=await readFile(new URL('./viewport-queue.mjs',import.meta.url),'utf8');
const blob=createHash('sha1').update(`blob ${Buffer.byteLength(source)}\0`).update(source).digest('hex');
assert.equal(blob,'36db36a07ae749b5c579ac3cac5931f4e64c9fb5');
const before=`    const job=active=queue.shift(),request={...job.message,step:step++};
    if(atomicPolicy!=='none'&&!job.publication&&request.denseStrategy==='blockscan'){
      job.flag=new Int32Array(new SharedArrayBuffer(4));request.cancelFlag=job.flag;
    }
    try{`;
const after=`    const job=active=queue.shift();
    try{
      const request={...job.message,step:step++};
      if(atomicPolicy!=='none'&&!job.publication&&request.denseStrategy==='blockscan'){
        job.flag=new Int32Array(new SharedArrayBuffer(4));request.cancelFlag=job.flag;
      }`;
assert.ok(source.includes(before));
const candidate=source.replace('  let revision=-1,',`  if(atomicPolicy!=='none'&&(typeof SharedArrayBuffer!=='function'||
    typeof Atomics!=='object'||globalThis.crossOriginIsolated===false))atomicPolicy='none';
  let revision=-1,`).replace(before,after);
const load=code=>import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const variants={baseline:await load(source),candidate:await load(candidate)};
const workerCode=`const {parentPort}=require('node:worker_threads');
let revision=-1,step=0;
parentPort.on('message',m=>{
  if(m.step!==step++)throw Error('step mismatch');
  if(m.wire){if(m.revision!==revision+1)throw Error('publication mismatch');revision=m.revision;}
  if(m.revision!==revision)throw Error('revision mismatch');
  const respond=()=>{
    const cancelled=!!m.cancelFlag&&Atomics.load(m.cancelFlag,0)===1;
    parentPort.postMessage({step:m.step,revision,cancelled,visible:cancelled?null:[revision]});
  };
  if(m.denseStrategy==='blockscan')setTimeout(respond,40);else respond();
});`;
// Adapt Node's event emitter to the exact proof's browser-shaped transport.
function endpoint(worker){
  const listeners=new Map();
  let completion;
  return {
    addEventListener(type,fn){const wrapped=type==='message'?data=>fn({data}):fn;listeners.set(type,wrapped);worker.on(type,wrapped);},
    removeEventListener(type){worker.off(type,listeners.get(type));listeners.delete(type);},
    postMessage:m=>worker.postMessage(m),
    terminate(){completion??=worker.terminate();},
    async done(){await completion;},
  };
}
const original=globalThis.SharedArrayBuffer;
async function trial(variant,mode,atomicPolicy){
  const {createViewportQueue,createWorkerTransport}=variants[variant];
  const remote=[],sent=[],errors=[];
  const onUnhandled=e=>errors.push(`${e.name}: ${e.message}`);
  process.on('unhandledRejection',onUnhandled);
  const worker=endpoint(new Worker(workerCode,{eval:true}));
  const transport=createWorkerTransport(worker,{timeoutMs:3000});
  let terminated=0,queue;
  const outcome=p=>p.then(x=>x.status,e=>'rejected:'+e.message);
  const pub=r=>({revision:r,wire:{r}});
  try{
    if(mode==='absent')delete globalThis.SharedArrayBuffer;
    if(mode==='nonisolated')globalThis.crossOriginIsolated=false;
    queue=createViewportQueue({atomicPolicy,send:async m=>{
      sent.push([m.step,m.revision,!!m.cancelFlag]);
      const reply=await transport.send(m);remote.push([reply.step,reply.revision,reply.cancelled]);return reply;
    },terminate:e=>{terminated++;transport.terminate(e);}});
    assert.equal(await outcome(queue.publish(pub(0))),'published');
    if(mode==='allocation')globalThis.SharedArrayBuffer=class {constructor(){throw new RangeError('injected flag allocation failure');}};
    const dense=outcome(queue.viewport({revision:0,denseStrategy:'blockscan'}));
    const next=outcome(queue.publish(pub(1)));
    const latest=outcome(queue.viewport({revision:1}));
    const outcomes=await Promise.race([Promise.all([dense,next,latest]),delay(250,null)]);
    const result={variant,mode,atomicPolicy,outcomes,pending:queue.pending,terminated,sent,remote,errors:[...errors]};
    if(variant==='baseline'&&atomicPolicy!=='none'&&['absent','allocation'].includes(mode)){
      assert.equal(outcomes,null);assert.equal(queue.pending,3);assert.equal(terminated,0);
      assert.deepEqual(sent,[[0,0,false]]);assert.equal(errors.length,1);
      assert.ok(errors[0].startsWith(mode==='absent'?'ReferenceError:':'RangeError:'));
    }else if(variant==='candidate'&&mode==='allocation'){
      assert.deepEqual(outcomes,Array(3).fill('rejected:injected flag allocation failure'));
      assert.equal(queue.pending,0);assert.equal(terminated,1);assert.deepEqual(errors,[]);
      assert.deepEqual(sent,[[0,0,false]]);
    }else{
      const flag=atomicPolicy!=='none'&&mode!=='absent'&&!(variant==='candidate'&&mode==='nonisolated');
      assert.deepEqual(outcomes,['superseded','published','applied']);
      assert.equal(queue.pending,0);assert.equal(terminated,0);assert.deepEqual(errors,[]);
      assert.deepEqual(sent,[[0,0,false],[1,0,flag],[2,1,false],[3,1,false]]);
      assert.deepEqual(remote,[[0,0,false],[1,0,flag&&atomicPolicy==='cancel'],[2,1,false],[3,1,false]]);
    }
    console.log(JSON.stringify(result));
  }finally{
    globalThis.SharedArrayBuffer=original;delete globalThis.crossOriginIsolated;
    if(queue)queue.close();else worker.terminate();
    await worker.done();process.off('unhandledRejection',onUnhandled);
  }
}
let n=0;
for(const variant of Object.keys(variants)){
  for(const [mode,policy] of [['absent','none'],['absent','cancel'],['absent','poll'],['nonisolated','cancel'],['available','cancel'],['available','poll'],['allocation','cancel']]){
    await trial(variant,mode,policy);n++;
  }
}
console.log(`${n} real worker-thread protocol scenarios verified; baseline defects reproduced.`);
