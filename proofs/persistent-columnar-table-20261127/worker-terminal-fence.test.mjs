// Proof only: exact queue/transport from 6770ece8, no schema or timing claim.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { setImmediate } from 'node:timers/promises';
const source = readFileSync(new URL('./recovery-pinned-viewport-queue.mjs', import.meta.url), 'utf8');
const blob = createHash('sha1').update(`blob ${Buffer.byteLength(source)}\0`).update(source).digest('hex');
assert.equal(blob, '36db36a07ae749b5c579ac3cac5931f4e64c9fb5');
const baseline = await import('./recovery-pinned-viewport-queue.mjs');
const candidateSource = source.replace('cancel=clearTimeout}={})','cancel=clearTimeout,onTerminal=()=>{}}={})')
  .replace('    worker.terminate();\n  }','    try { worker.terminate(); } finally { onTerminal(reason); }\n  }');
assert.notEqual(candidateSource, source);
const candidate = await import('data:text/javascript;base64,'+Buffer.from(candidateSource).toString('base64'));
const workerSource = `const {parentPort}=require('node:worker_threads');
parentPort.on('message', m => {
  if(m.control==='error') throw Error('idle failure');
  if(m.control==='exit') process.exit(0);
  if(m.control==='unsolicited') {parentPort.postMessage({unexpected:true});return;}
  if(m.control==='hang') return;
  parentPort.postMessage({step:m.step,revision:m.revision});
});`;
function endpoint(w, reportExit) {
  const listeners = new Map(); let terminating = false, terminations = 0;
  return {
    addEventListener(type, fn) {
      const wrapped = x => fn(type === 'message' ? {data:x} : x);
      const exit = code => { if (!terminating) fn({message:`worker exited (${code})`}); };
      listeners.set(fn,{type,wrapped,exit}); w.on(type,wrapped);
      if(type==='error' && reportExit) w.on('exit',exit);
    },
    removeEventListener(type,fn) {
      const item=listeners.get(fn); if(!item)return;
      w.off(type,item.wrapped); w.off('exit',item.exit); listeners.delete(fn);
    },
    postMessage(m){w.postMessage(m);},
    terminate(){terminating=true;terminations++;void w.terminate();},
    get terminations(){return terminations;},
    get listeners(){return listeners.size;}
  };
}
async function trial(mode, scenario){
  const mod=mode==='candidate'?candidate:baseline;
  let epoch=0, invalidations=0, pool=[];
  const invalidate=(captured,reason)=>{
    if(captured!==epoch)return;
    epoch++;invalidations++;
    for(const lane of pool)lane.queue.close(reason);
  };
  function makePool(){
    const captured=epoch;
    return Array.from({length:4},()=>{
      const w=new Worker(workerSource,{eval:true});
      w.on('error',()=>{});
      const exited=new Promise(resolve=>w.once('exit',resolve));
      const ep=endpoint(w,mode==='candidate');
      const tr=mod.createWorkerTransport(ep,{timeoutMs:1000,onTerminal:reason=>invalidate(captured,reason)});
      const queue=mod.createViewportQueue(tr);
      return {w,exited,ep,tr,queue};
    });
  }
  const publish=lanes=>Promise.all(lanes.map(l=>l.queue.publish({revision:0,wire:{}})));
  pool=makePool(); const old=pool;
  try {
    await publish(old);
    const group=await Promise.all(old.map(l=>l.queue.viewport({revision:0})));
    const token=epoch; assert(group.every(r=>r.status==='applied'));
    const [failed]=old;
    if(scenario==='timeout'){
      const result=failed.queue.viewport({revision:0,control:'hang'});
      await assert.rejects(result,/timeout/);
    }else if(scenario==='explicit')failed.tr.terminate(Error('explicit disposal'));
    else failed.w.postMessage({control:scenario});
    await failed.exited; await setImmediate();
    // No new submission is allowed to discover the idle failure first.
    const staleAccepted=token===epoch;
    const expected=mode==='baseline';
    assert.equal(staleAccepted,expected,`${mode}/${scenario}`);
    assert.equal(invalidations,expected?0:1);
    if(!expected){
      await Promise.all(old.map(l=>l.exited));
      assert(old.every(l=>l.ep.terminations===1&&l.ep.listeners===0&&l.queue.pending===0));
      const outcomes=await Promise.allSettled(old.map(l=>l.queue.viewport({revision:0})));
      assert(outcomes.every(o=>o.status==='rejected'));
      pool=makePool(); await publish(pool);
      invalidate(token,Error('late old epoch')); failed.tr.terminate();
      assert.equal(invalidations,1);
      const fresh=await Promise.all(pool.map(l=>l.queue.viewport({revision:0})));
      assert(fresh.every(r=>r.status==='applied'));
    }
    console.log(JSON.stringify({mode,scenario,staleAccepted,invalidations,oldTerminations:old.map(l=>l.ep.terminations)}));
  }finally{
    epoch++;
    for(const l of new Set([...old,...pool]))l.queue.close();
    await Promise.all([...new Set([...old,...pool])].map(l=>l.exited));
  }
}
for(const scenario of ['error','exit','unsolicited','timeout','explicit']){
  for(const mode of ['baseline','candidate'])await trial(mode,scenario);
}
