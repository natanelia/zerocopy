import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,sep} from 'node:path';
import {cpus} from 'node:os';
import {chromium,firefox} from 'playwright';
import {startTreeSampler} from './process-memory.mjs';
// Explicit metadata projection, compared with full-row materialization
// followed by the same projection. All schema arms use fieldwise construction
// and identical mutation paths; all JSON arms use the pinned #100 build.
// Fixed 24 revisions bound exact observations, verified after sampling.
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
const report={engine,n,rounds:10,revisions:24,retention:3,pointFields:['id','roadName','speedLimit','reviewed','kind'],cpu:cpus()[0]?.model,diagnostic:'metadata-only point replies; full versus selective reads in both storage paths; fieldwise builder, same edit and scan paths; duplicate selective schema A/A; verification deferred',rows:[]};
const modes=['schema-full','schema-selective','json-full','json-selective','schema-selective-control'];
const forward=Array.from({length:5},(_,i)=>modes.map((_,j)=>modes[(i+j)%5]));
const orders=forward.flatMap(o=>[o,[...o].reverse()]);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function install({dir,arm,n}){
  const {configureMemory}=await import('/dist/shared.js');
  const {build,edit,payload,get,getScalar,patchScalars,pointFields}=await import(dir+'/schema-lane-runtime.mjs');
  const {mixedLane,mixedQuery,mixedMatches,validateMixed,bounds,equal,digest}=await import(dir+'/lane-fixture.mjs');
  if(!crossOriginIsolated)throw Error('not isolated');
  configureMemory({maximumBytes:512*1024*1024});
  const json=arm.startsWith('json-'),projection=arm.endsWith('-full')?'full':'selective';
  const mode=json?'json-mixed-direct':'schema-mixed-packed-column-bulk-direct-row-occupancy32-fieldwise-proof';
  const expectedPoint=row=>row===undefined?undefined:Object.fromEntries(pointFields.map(f=>[f,row[f]]));
  let initial=Array.from({length:n},(_,i)=>mixedLane(i));
  const ids=initial.map(r=>r.id),events=[],observations=[];
  let owner,workers=[],buildMs,firstMs,initialUsed,finalUsed,peakUsed=0;
  function ask(w,m){return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>done(Error('reader timeout')),90000);
    function onmessage(e){done(e.data.error?Error(e.data.error):null,e.data);}
    function onerror(e){done(Error(e.message));}
    function done(err,value){clearTimeout(timer);w.removeEventListener('message',onmessage);w.removeEventListener('error',onerror);err?reject(err):resolve(value);}
    w.addEventListener('message',onmessage);w.addEventListener('error',onerror);w.postMessage(m);
  });}
  function change(row,metadata,j,rev){
    if(metadata)return {...row,reviewed:!row.reviewed};
    const xy=row.xy.slice();xy[(j%(xy.length/2))*2]+=rev%2?2:-1;
    return {...row,xy,...bounds(xy)};
  }
  async function revision(rev){
    const count=rev?[1,32,512][(rev-1)%3]:0,metadata=rev%4!==0;
    const changed=Array.from({length:count},(_,j)=>((Math.imul(rev,8191)>>>0)+Math.floor(j*n/count))%n);
    if(new Set(changed).size!==count)throw Error('duplicate edit');
    const hold=[0,12,24].includes(rev);
    const queries=workers.map((_,w)=>rev%3===0?mixedQuery(n,rev,w):null);
    // A metadata inspector batch: 128 spread lookups per reader, changed
    // rows when present, and one absent identity. No geometry in the reply.
    const pointIds=workers.map((_,w)=>[...changed.slice(w*8,w*8+8),...Array.from({length:128},(_,j)=>(rev*997+w*103+j*7187)%n),n+rev*4+w]);
    const t=performance.now(),partial=rev&&metadata&&!json;
    const entries=changed.map((id,j)=>partial?[id,{reviewed:!getScalar(mode,owner,id,'reviewed')}]:[id,change(get(mode,owner,id),metadata,j,rev)]);
    const prepared=performance.now();
    if(rev)owner=partial?patchScalars(mode,owner,entries):edit(mode,owner,{remove:[],upsert:entries});
    const written=performance.now(),p=payload(mode,owner),published=performance.now();
    const answers=await Promise.all(workers.map((w,j)=>ask(w,{mode,rev,wire:p.wire,query:queries[j],ids:pointIds[j],hold,projection})));
    const answered=performance.now();
    if(rev===0){firstMs=answered-t;initialUsed=p.memory.used;}
    finalUsed=p.memory.used;peakUsed=Math.max(peakUsed,finalUsed);
    // Preserve exact observations, rather than constructing expected full rows,
    // filtering the reference map, serializing or hashing inside the memory window.
    const ownerRows=changed.map(id=>get(mode,owner,id));
    if(observations.length>=25)throw Error('observation bound exceeded');
    observations.push({rev,metadata,changed,hold,queries,pointIds,answers,ownerRows});
    if(rev)events.push({rev,count,metadata,scan:!!queries[0],prepareMs:prepared-t,writeMs:written-prepared,payloadMs:published-written,replyMs:answered-published,totalMs:answered-t,used:finalUsed,readers:answers.map(a=>({attachMs:a.attachMs,pointMs:a.pointMs,scanMs:a.scanMs}))});
  }
  globalThis.phaseTrial={
    async cold(){
      const start=performance.now();owner=build(mode,initial);buildMs=performance.now()-start;
      workers=Array.from({length:4},()=>new Worker(dir+'/dynamic-worker.mjs',{type:'module'}));
      await revision(0);
    },
    async edits(){for(let rev=1;rev<=24;rev++)await revision(rev);},
    async verify(){
      const expected=new Map(initial.map(r=>[r.id,r])),history=[],hashes=[];
      for(const {rev,metadata,changed,hold,queries,pointIds,answers,ownerRows} of observations){
        for(const [j,id] of changed.entries()){
          expected.set(id,change(expected.get(id),metadata,j,rev));
          equal(ownerRows[j],expected.get(id),'owner edit');
        }
        for(const [j,a] of answers.entries()){
          equal(a.rev,rev,'revision');equal(a.size,n,'size');
          equal(a.points,pointIds[j].map(id=>expectedPoint(expected.get(id))),'points');
          equal(a.visible,queries[j]?[...expected.values()].filter(r=>mixedMatches(r,queries[j])).map(validateMixed).sort((a,b)=>a[0]-b[0]):null,'viewport');
        }
        if(hold){history.push({rev,ids,missing:[]});hashes.push([rev,await digest(n,id=>expected.get(id))]);}
      }
      for(const a of await Promise.all(workers.map(w=>ask(w,{mode,verify:true,history}))))equal(a.digests,hashes,'retained roots');
      return {arm,n,projection,buildMs,firstMs,initialUsed,finalUsed,peakUsed,events,verified:true,verifiedSnapshots:12};
    },
    release(){
      for(const w of workers)w.terminate();
      workers=[];observations.length=0;initial=null;
      return {ownerRetained:!!owner};
    },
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
        // Start/end boundary samples may straddle the transition. A separate held
        // sample is explicitly labelled; neither pause nor sampler is in app timers.
        const stop=startTreeSampler(100);let value;
        try{value=await fn();}finally{phases[name]={active:await stop()};}
        const stopHeld=startTreeSampler(100);
        try{await sleep(300);}finally{phases[name].held=await stopHeld();}
        return value;
      }
      await phase('fixture',()=>page.evaluate(install,{dir,arm,n}));
      await phase('cold',()=>page.evaluate(()=>globalThis.phaseTrial.cold()));
      await phase('edits',()=>page.evaluate(()=>globalThis.phaseTrial.edits()));
      const result=await phase('verification',()=>page.evaluate(()=>globalThis.phaseTrial.verify()));
      assert.equal(result.verified,true);assert.equal(result.verifiedSnapshots,12);assert.equal(result.events.length,24);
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
