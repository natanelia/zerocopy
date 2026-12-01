// Proof-only single-flight adapter for the existing sequential columnar reader.
// Latest-wins drops only pure pending viewport requests; publications never skip.
// A superseded in-flight request still executes remotely. Terminal errors require
// a new worker and replay/checkpoint; no attempt to reuse uncertain reader state.
export function createViewportQueue({send,terminate,policy='latest',atomicPolicy='none',onCancel=()=>{}}){
  if(!['latest','fifo'].includes(policy))throw Error('invalid policy');
  if(!['none','poll','cancel'].includes(atomicPolicy))throw Error('invalid atomic policy');
  let revision=-1,step=0,generation=0,active=null,closed=null;
  const queue=[];
  function settle(job,error,value){
    if(job.settled)return;
    job.settled=true;
    if(error)job.reject(error);else job.resolve(value);
  }
  function supersede(job){
    if(atomicPolicy==='cancel'&&job.flag&&Atomics.exchange(job.flag,0,1)===0)onCancel(job.flag);
    settle(job,null,{status:'superseded'});
  }
  function close(reason=new Error('reader closed')){
    if(closed)return;
    closed=reason;
    if(active)settle(active,reason);
    active=null;
    for(const job of queue.splice(0))settle(job,reason);
    terminate(reason);
  }
  async function pump(){
    if(closed||active||queue.length===0)return;
    const job=active=queue.shift(),request={...job.message,step:step++};
    if(atomicPolicy!=='none'&&!job.publication&&request.denseStrategy==='blockscan'){
      job.flag=new Int32Array(new SharedArrayBuffer(4));request.cancelFlag=job.flag;
    }
    try{
      const reply=await send(request);
      if(closed)return;
      if(reply?.error)throw Error(reply.error);
      if(reply?.step!==request.step||reply.revision!==request.revision)throw Error('reply identity mismatch');
      if(reply.cancelled){
        if(job.publication||!job.flag||Atomics.load(job.flag,0)!==1||!job.settled||reply.visible!==null)throw Error('unexpected cancellation acknowledgement');
      }
      else if(job.publication)settle(job,null,{status:'published',answer:reply});
      else if(policy==='latest'&&job.generation!==generation)supersede(job);
      else settle(job,null,{status:'applied',answer:reply});
    }catch(error){close(error instanceof Error?error:Error(String(error)));}
    finally{if(active===job){active=null;void pump();}}
  }
  function submit(message,publication){
    if(closed)return Promise.reject(closed);
    if(message.verify||message.step!==undefined||!Number.isSafeInteger(message.revision))return Promise.reject(Error('invalid queued request'));
    if(publication){
      if(!message.wire||message.revision!==revision+1)return Promise.reject(Error('publication sequence'));
    }else if(message.wire||message.hold||message.changedIds?.length||revision<0||message.revision!==revision){
      return Promise.reject(Error('invalid viewport revision or side effect'));
    }
    if(publication)revision=message.revision;
    const id=++generation;
    if(policy==='latest'){
      if(active&&!active.publication)supersede(active);
      // Only pure viewports may be discarded. Publications remain ordered.
      for(let i=queue.length-1;i>=0;i--)if(!queue[i].publication){supersede(queue[i]);queue.splice(i,1);}
    }
    return new Promise((resolve,reject)=>{
      queue.push({message,publication,generation:id,resolve,reject,settled:false});
      void pump();
    });
  }
  return {publish:m=>submit(m,true),viewport:m=>submit(m,false),close,
    get pending(){return queue.length+(active?1:0);}};
}

export function createWorkerTransport(worker,{timeoutMs=90000,schedule=setTimeout,cancel=clearTimeout}={}){
  let active=null,closed=null;
  function finish(error,answer){
    const job=active;if(!job)return;
    active=null;cancel(job.timer);
    if(error)job.reject(error);else job.resolve(answer);
  }
  function close(reason=new Error('transport closed')){
    if(closed)return;
    closed=reason;
    worker.removeEventListener('message',onMessage);
    worker.removeEventListener('error',onError);
    worker.removeEventListener('messageerror',onError);
    finish(reason);
    worker.terminate();
  }
  function onMessage(event){if(!active){close(Error('unsolicited reply'));return;}finish(null,event.data);}
  function onError(event){close(Error(event.message||'worker transport failure'));}
  worker.addEventListener('message',onMessage);
  worker.addEventListener('error',onError);
  worker.addEventListener('messageerror',onError);
  function send(message){
    if(closed)return Promise.reject(closed);
    if(active)return Promise.reject(Error('transport already busy'));
    return new Promise((resolve,reject)=>{
      active={resolve,reject,timer:schedule(()=>close(Error('reader timeout')),timeoutMs)};
      try{worker.postMessage(message);}catch(error){close(error);}
    });
  }
  return {send,terminate:close};
}
