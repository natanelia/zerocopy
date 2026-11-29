import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,sep} from 'node:path';
import {cpus} from 'node:os';
import {chromium,firefox} from 'playwright';
import {startTreeSampler} from './process-memory.mjs';
// Cold allocation qualification: fieldwise schema vs original schema, A/A and JSON.
// Keep the same phase boundaries and full retained-root verification.
const [output='phase-results.json',engine='chromium',size='100000']=process.argv.slice(2),n=Number(size);
const launcher={chromium,firefox}[engine];assert(launcher);assert.equal(n,100000);
const root=resolve('.'),dir='/proofs/persistent-columnar-table-20261127';
const server=createServer((req,res)=>{
  res.setHeader('Cross-Origin-Opener-Policy','same-origin');res.setHeader('Cross-Origin-Embedder-Policy','require-corp');res.setHeader('Cache-Control','no-store');
  try{
    const path=new URL(req.url,'http://127.0.0.1').pathname;
    if(path==='/'){res.setHeader('Content-Type','text/html');return res.end('<!doctype html><title>Dynamic lane storage proof</title>');}
    if(!path.startsWith(dir+'/')&&!path.startsWith('/dist/'))return res.writeHead(404).end();
    const file=resolve(root,'.'+path);if(!file.startsWith(root+sep)||!/\.(?:mjs|js)$/.test(file))return res.writeHead(404).end();
    res.setHeader('Content-Type','text/javascript');res.end(readFileSync(file));
  }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port;
const modes=['schema','fieldwise','json','schema-control'];
const forward=Array.from({length:4},(_,i)=>modes.map((_,j)=>modes[(i+j)%4]));
const orders=[...forward,...forward.map(o=>[...o].reverse())];
const report={engine,n,rounds:orders.length,cpu:cpus()[0]?.model,diagnostic:'fieldwise vs original builder; separate owner build, reader attachment and first queries; full verification outside observed phases',rows:[]};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function install({dir,arm,n}){
  const {configureMemory}=await import('/dist/shared.js');
  const {build,payload,get}=await import(dir+'/schema-lane-runtime.mjs');
  const {mixedLane,mixedQuery,mixedMatches,validateMixed,equal,digest}=await import(dir+'/lane-fixture.mjs');
  if(!crossOriginIsolated)throw Error('not isolated');
  configureMemory({maximumBytes:512*1024*1024});
  const mode=arm==='json'?'json-mixed-direct':'schema-mixed-packed-column-bulk-direct-row-occupancy32-'+(arm==='fieldwise'?'fieldwise-':'')+'proof';
  let initial=Array.from({length:n},(_,i)=>mixedLane(i)),owner,wire,workers=[],answers=[];
  let buildMs,publicationMs,arenas,attachMs=[],firstMs;
  // Exact typed scratch allocated by packFreshRows, not JS heap or resident bytes.
  // 11 dense numeric roots, packed occupancy, and two variable numeric payloads.
  const xyCount=initial.reduce((s,r)=>s+r.xy.length,0),connectionCount=initial.reduce((s,r)=>s+(r.connections?.length??0),0);
  const numericScratchBytes=arm==='json'?null:8*(11*n+Math.ceil(n/32)+xyCount+connectionCount);
  const maxReferencedNumericScratchBytes=arm==='fieldwise'?8*Math.max(Math.ceil(n/32),n,2*n+xyCount,2*n+connectionCount):numericScratchBytes;
  function ask(w,m){return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>done(Error('reader timeout')),90000);
    function onmessage(e){done(e.data.error?Error(e.data.error):null,e.data);}
    function onerror(e){done(Error(e.message));}
    function done(err,value){clearTimeout(timer);w.removeEventListener('message',onmessage);w.removeEventListener('error',onerror);err?reject(err):resolve(value);}
    w.addEventListener('message',onmessage);w.addEventListener('error',onerror);w.postMessage(m);
  });}
  async function attachReaders(count){
    const newReaders=Array.from({length:count},()=>new Worker(dir+'/dynamic-worker.mjs',{type:'module'}));
    workers.push(...newReaders);
    const start=performance.now();
    const replies=await Promise.all(newReaders.map(w=>ask(w,{mode,rev:0,wire,query:null,ids:[],hold:true})));
    attachMs.push({count,wall:performance.now()-start,readerAttachMs:replies.map(a=>a.attachMs)});
    for(const a of replies){equal(a.rev,0,'attach revision');equal(a.size,n,'attach size');equal(a.points,[],'empty point answer');equal(a.visible,null,'empty scan answer');}
  }
  globalThis.phaseTrial={
    buildOwner(){
      const start=performance.now();owner=build(mode,initial);buildMs=performance.now()-start;
      const p=payload(mode,owner);publicationMs=performance.now()-start-buildMs;wire=p.wire;
      const data=wire.data;
      arenas=data.arenas.map(a=>({id:a.id,used:a.used,capacity:a.memory.buffer.byteLength,roots:Object.entries(data.structures).filter(([,s])=>s.arena===a.id).map(([name])=>name)}));
      equal(arenas.reduce((s,a)=>s+a.used,0),p.memory.used,'arena accounting');
      equal(arenas.reduce((s,a)=>s+a.capacity,0),p.memory.capacity,'capacity accounting');
    },
    attachOne:()=>attachReaders(1),
    attachThree:()=>attachReaders(3),
    async firstQueries(){
      const start=performance.now();
      answers=await Promise.all(workers.map((w,j)=>ask(w,{mode,rev:1,wire,query:mixedQuery(n,0,j),ids:Array.from({length:8},(_,k)=>(j*103+k*7187)%n),hold:false})));
      firstMs=performance.now()-start;
    },
    async verify(){
      const ids=initial.map(r=>r.id),expectedHash=await digest(n,i=>initial[i]);
      equal(await digest(n,i=>get(mode,owner,i)),expectedHash,'owner full digest');
      for(const [j,a] of answers.entries()){
        equal(a.rev,1,'query revision');equal(a.size,n,'query size');
        equal(a.points,Array.from({length:8},(_,k)=>initial[(j*103+k*7187)%n]),'point answers');
        equal(a.visible,initial.filter(r=>mixedMatches(r,mixedQuery(n,0,j))).map(validateMixed).sort((a,b)=>a[0]-b[0]),'viewport answers');
      }
      for(const a of await Promise.all(workers.map(w=>ask(w,{mode,verify:true,history:[{rev:0,ids,missing:[]}]}))))equal(a.digests,[[0,expectedHash]],'retained reader digest');
      return {arm,n,buildMs,publicationMs,arenas,numericScratchBytes,maxReferencedNumericScratchBytes,attachMs,firstMs,readers:answers.map(a=>({attachMs:a.attachMs,pointMs:a.pointMs,scanMs:a.scanMs})),verified:true,verifiedSnapshots:4};
    },
    release(){for(const w of workers)w.terminate();workers=[];answers=[];initial=null;wire=null;return {ownerRetained:!!owner};}
  };
}
try{
  for(let round=-1;round<orders.length;round++)for(const arm of round<0?modes:orders[round]){
    const browser=await launcher.launch({headless:true});
    const phases={};
    try{
      report.version=browser.version();
      const page=await browser.newPage();await page.goto(url);
      async function phase(name,fn){
        // Samples can straddle transitions. Held samples are separate, no forced GC.
        const stop=startTreeSampler(100);let value;
        try{value=await fn();}finally{phases[name]={active:await stop()};}
        const stopHeld=startTreeSampler(100);
        try{await sleep(300);}finally{phases[name].held=await stopHeld();}
        return value;
      }
      await phase('fixture',()=>page.evaluate(install,{dir,arm,n}));
      await phase('owner-build',()=>page.evaluate(()=>globalThis.phaseTrial.buildOwner()));
      await phase('attach-one',()=>page.evaluate(()=>globalThis.phaseTrial.attachOne()));
      await phase('attach-three',()=>page.evaluate(()=>globalThis.phaseTrial.attachThree()));
      await phase('first-queries',()=>page.evaluate(()=>globalThis.phaseTrial.firstQueries()));
      const result=await phase('verification',()=>page.evaluate(()=>globalThis.phaseTrial.verify()));
      assert.equal(result.verified,true);assert.equal(result.verifiedSnapshots,4);
      const release=await phase('reader-release',()=>page.evaluate(()=>globalThis.phaseTrial.release()));
      assert.equal(release.ownerRetained,true);
      result.round=round;result.phases=phases;
      report.rows.push(result);writeFileSync(output,JSON.stringify(report,null,2));
      const {phases:raw,...summary}=result;
      summary.memory=Object.fromEntries(Object.entries(raw).map(([name,v])=>[name,Object.fromEntries(Object.entries(v).map(([k,s])=>[k,{peakSampledPssKiB:s.peakSampledPssKiB,completeSamples:s.completeSamples,incompleteSamples:s.incompleteSamples}]))]));
      console.log(JSON.stringify(summary));await page.close();
    }catch(e){report.failure={round,arm,error:String(e),stack:e.stack,phases};writeFileSync(output,JSON.stringify(report,null,2));throw e;}
    finally{await browser.close();}
  }
}finally{server.close();}
