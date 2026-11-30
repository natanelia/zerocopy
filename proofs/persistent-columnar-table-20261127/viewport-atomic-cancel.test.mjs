import assert from 'node:assert/strict';
import {Worker,isMainThread,parentPort} from 'node:worker_threads';

// Protocol-only screen. Blocks stand in for synchronous WASM/JS scans.
// Gate/wait are test-only deterministic barriers, not proposed production code.
if(!isMainThread){
  let step=-1,revision=-1,root,held=new Map(),messageCancelled=false;
  parentPort.on('message',m=>{
    if(m.type==='cancel'){messageCancelled=true;return;}
    if(m.type==='verify'){
      parentPort.postMessage({type:'verified',roots:[...held]});return;
    }
    assert.equal(m.step,step+1);
    if(m.type==='publish'){
      assert.equal(m.revision,revision+1);root=m.value;revision=m.revision;
      held.set(revision,root);step=m.step;
      parentPort.postMessage({type:'published',step,revision});return;
    }
    assert.equal(m.revision,revision);
    messageCancelled=false;
    const token=new Int32Array(m.token);let visited=0,sum=0;
    const cancelled=()=>m.policy==='atomic'?Atomics.load(token,0)!==0:messageCancelled;
    for(let block=0;block<8;block++){
      if(cancelled())break;
      visited++;sum+=root+block;
      if(block===m.barrier){
        parentPort.postMessage({type:'barrier'});
        assert.notEqual(Atomics.wait(token,1,0,5000),'timed-out');
      }
    }
    // The final check catches cancellation during the last block.
    const aborted=cancelled();step=m.step;
    parentPort.postMessage({type:aborted?'cancelled':'result',step,revision,visited,
      ...(aborted?{}:{sum})});
  });
}else{
  async function trial(policy,barrier){
    const worker=new Worker(new URL(import.meta.url));
    const token=new SharedArrayBuffer(8),flag=new Int32Array(token);
    const send=m=>worker.postMessage(m);
    const next=()=>new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{cleanup();reject(Error('worker timeout'));},10000);
      const onMessage=m=>{cleanup();resolve(m);};
      const onError=e=>{cleanup();reject(e);};
      const cleanup=()=>{clearTimeout(timer);worker.off('message',onMessage);worker.off('error',onError);};
      worker.once('message',onMessage);worker.once('error',onError);
    });
    try{
      let pending=next();send({type:'publish',step:0,revision:0,value:10});
      assert.deepEqual(await pending,{type:'published',step:0,revision:0});
      pending=next();send({type:'query',step:1,revision:0,token,policy,barrier});
      assert.deepEqual(await pending,{type:'barrier'});
      // Queue the next publication while the old synchronous query is busy.
      const replies=[];const collect=m=>replies.push(m);worker.on('message',collect);
      if(policy==='message')send({type:'cancel'});
      if(policy==='atomic')Atomics.store(flag,0,1);
      send({type:'publish',step:2,revision:1,value:20});
      send({type:'query',step:3,revision:1,token:new SharedArrayBuffer(8),policy,barrier:-1});
      send({type:'verify'});
      Atomics.store(flag,1,1);Atomics.notify(flag,1);
      do{await next();}while(replies.at(-1)?.type!=='verified');
      worker.off('message',collect);
      const expected=policy==='atomic'?{type:'cancelled',step:1,revision:0,visited:barrier+1}:
        {type:'result',step:1,revision:0,visited:8,sum:108};
      assert.deepEqual(replies,[expected,{type:'published',step:2,revision:1},
        {type:'result',step:3,revision:1,visited:8,sum:188},
        {type:'verified',roots:[[0,10],[1,20]]}]);
      return {policy,barrier,oldBlocks:replies[0].visited,oldResult:replies[0].type};
    }finally{await worker.terminate();}
  }
  for(const barrier of [0,3,7])for(const policy of ['none','message','atomic']){
    console.log(JSON.stringify(await trial(policy,barrier)));
  }
}
