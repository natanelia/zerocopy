import {createViewportQueue,createWorkerTransport} from './viewport-queue.mjs';
async function runTests(createViewportQueue,createWorkerTransport){
  let checks=0;
  const equal=(actual,expected)=>{checks++;if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error('expected '+JSON.stringify(expected)+' got '+JSON.stringify(actual));};
  const reject=async(p,expected)=>{let error;try{await p;}catch(e){error=e;}equal(error?.message,expected);};
  function fixture(policy){
    const sent=[],waiting=[];let terminated=0;
    const q=createViewportQueue({policy,send:m=>{sent.push(m);return new Promise((resolve,reject)=>waiting.push({resolve,reject,m}));},terminate:()=>terminated++});
    function reply(overrides={}){const x=waiting.shift();if(!x)throw Error('no waiting request');x.resolve({step:x.m.step,revision:x.m.revision,...overrides});}
    return {q,sent,waiting,reply,get terminated(){return terminated;}};
  }
  const pub=r=>({revision:r,wire:{r}}),view=(r,name)=>({revision:r,name});
  const tick=async()=>{await Promise.resolve();await Promise.resolve();};
  {
    const f=fixture('latest'),p=f.q.publish(pub(0)),a=f.q.viewport(view(0,'old')),b=f.q.viewport(view(0,'new'));
    equal((await a).status,'superseded');equal(f.sent.length,1);f.reply();equal((await p).status,'published');await tick();
    equal(f.sent.map(m=>[m.step,m.name]),[[0,null],[1,'new']]);f.reply();equal((await b).status,'applied');equal(f.q.pending,0);
    const c=f.q.viewport(view(0,'wide')),d=f.q.viewport(view(0,'narrow'));
    equal((await c).status,'superseded');equal(f.sent.length,3);f.reply();await tick();equal(f.sent.at(-1).name,'narrow');f.reply();equal((await d).status,'applied');
    f.q.close();equal(f.terminated,1);
  }
  {
    const f=fixture('latest'),p0=f.q.publish(pub(0)),a=f.q.viewport(view(0,'old')),p1=f.q.publish(pub(1)),b=f.q.viewport(view(1,'mid')),p2=f.q.publish(pub(2)),c=f.q.viewport(view(2,'new'));
    equal((await a).status,'superseded');equal((await b).status,'superseded');
    await reject(f.q.publish(pub(2)),'publication sequence');await reject(f.q.viewport(view(1,'stale')),'invalid viewport revision or side effect');
    await reject(f.q.viewport({...view(2,'hold'),hold:true}),'invalid viewport revision or side effect');
    await reject(f.q.viewport({...view(2,'delta'),changedIds:[4]}),'invalid viewport revision or side effect');
    for(const p of [p0,p1,p2]){f.reply();equal((await p).status,'published');await tick();}
    equal(f.sent.map(m=>[m.step,m.revision]),[[0,0],[1,1],[2,2],[3,2]]);
    f.reply();equal((await c).status,'applied');equal(f.q.pending,0);
  }
  {
    const f=fixture('fifo'),p=f.q.publish(pub(0)),a=f.q.viewport(view(0,'a')),b=f.q.viewport(view(0,'b'));
    f.reply();await p;await tick();f.reply();equal((await a).status,'applied');await tick();f.reply();equal((await b).status,'applied');
    equal(f.sent.map(m=>m.step),[0,1,2]);
  }
  {
    const f=fixture('fifo'),p=f.q.publish(pub(0)),a=f.q.viewport(view(0,'a'));
    const pa=reject(p,'reply identity mismatch'),aa=reject(a,'reply identity mismatch');
    f.reply({step:99});await Promise.all([pa,aa]);equal(f.terminated,1);equal(f.q.pending,0);await reject(f.q.viewport(view(0,'late')),'reply identity mismatch');
  }
  {
    const f=fixture('fifo'),p=f.q.publish(pub(0)),a=f.q.viewport(view(0,'a'));
    const pa=reject(p,'disconnected'),aa=reject(a,'disconnected');f.q.close(Error('disconnected'));await Promise.all([pa,aa]);f.reply();await tick();
    equal(f.sent.length,1);equal(f.q.pending,0);equal(f.terminated,1);
  }
  {
    const listeners=new Map(),timers=new Map();let next=0,terminated=0;
    const worker={addEventListener:(k,h)=>listeners.set(k,h),removeEventListener:k=>listeners.delete(k),postMessage(){},terminate(){terminated++;}};
    const transport=createWorkerTransport(worker,{schedule:fn=>{timers.set(++next,fn);return next;},cancel:id=>timers.delete(id)});
    const p=transport.send({step:0});const check=reject(p,'reader timeout');
    const late=listeners.get('message');timers.get(1)();await check;late({data:{step:0}});
    equal(listeners.size,0);equal(timers.size,0);equal(terminated,1);
    await reject(transport.send({step:1}),'reader timeout');
  }
  return checks;
}
console.log('viewport queue assertions:',await runTests(createViewportQueue,createWorkerTransport));
