import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,sep} from 'node:path';
import {chromium,firefox} from 'playwright';
import {encodeRoads} from './road-binary-input.mjs';
import {startTreeSampler} from './process-memory.mjs';

const [output,engine,readerArg]=process.argv.slice(2);
const readers=Number(readerArg),launcher={chromium,firefox}[engine],n=100000;
assert(output&&launcher&&[4,8].includes(readers));
const dir='/proofs/persistent-columnar-table-20261127',root=resolve('.');
const json=readFileSync('road-input/roads-100000.json');
const binary=Buffer.from(encodeRoads(JSON.parse(json.toString('utf8'))));
const server=createServer((req,res)=>{
  res.setHeader('Cross-Origin-Opener-Policy','same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
  res.setHeader('Cache-Control','no-store');
  try{
    const path=new URL(req.url,'http://localhost').pathname;
    if(path==='/'){res.setHeader('Content-Type','text/html');return res.end('<!doctype html><title>Viewport queue proof</title>');}
    if(path==='/roads.bin'){res.setHeader('Content-Type','application/octet-stream');return res.end(binary);}
    if(path==='/roads.json'){res.setHeader('Content-Type','application/json');return res.end(json);}
    const file=resolve(root,'.'+path);
    if((!path.startsWith(dir+'/')&&!path.startsWith('/dist/'))||!file.startsWith(root+sep)||!/\.(mjs|js)$/.test(file))return res.writeHead(404).end();
    res.setHeader('Content-Type','text/javascript');res.end(readFileSync(file));
  }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port;

async function trial({dir,arm,n,readers}){
  const policy='latest',atomicPolicy=arm==='cancel'?'cancel':arm==='poll'?'poll':'none';
  const {configureMemory}=await import('/dist/shared.js');
  const {buildRoadColumns,edit,payload}=await import(dir+'/schema-lane-runtime.mjs');
  const {decodeRoads}=await import(dir+'/road-binary-input.mjs');
  const {packTypedSharedGrid}=await import(dir+'/shared-grid-typed-builder.mjs');
  const {mixedMatches,validateMixed,digest,equal,bounds}=await import(dir+'/lane-fixture.mjs');
  const {createViewportQueue,createWorkerTransport}=await import(dir+'/viewport-queue.mjs');
  if(!crossOriginIsolated)throw Error('not isolated');
  configureMemory({maximumBytes:512*1024*1024});
  const reference=await (await fetch('/roads.json')).json();
  if(reference.length!==n)throw Error('fixture size');
  const expected=new Map(reference.map(r=>[r.id,r]));
  const originalHash=await digest(n,i=>reference[i]);
  const full={left:Infinity,bottom:Infinity,right:-Infinity,top:-Infinity};
  for(const r of reference){full.left=Math.min(full.left,r.left);full.bottom=Math.min(full.bottom,r.bottom);full.right=Math.max(full.right,r.right);full.top=Math.max(full.top,r.top);}
  const mode='schema-mixed-packed-column-bulk-direct-row-occupancy32-fieldwise-proof';
  const started=performance.now();
  const packed=decodeRoads(await (await fetch('/roads.bin')).arrayBuffer(),n);
  let owner=buildRoadColumns(n,packed.columns);
  const grid=packTypedSharedGrid(packed.spatialSeed(),256);
  const lanes=[],observations=[],bursts=[],history=[],cancelAt=new WeakMap();
  let revision=0;
  const message=(r,query=null)=>({mode,revision:r,query,ids:[],geometryId:null,indexed:true,indexCell:256,changedIds:[]});
  const check=(actual,expected,label)=>{if(actual!==expected)throw Error(label+': '+actual+' != '+expected);};
  const pause=ms=>new Promise(r=>setTimeout(r,ms));
  try{
    for(let i=0;i<readers;i++){
      const worker=new Worker(dir+'/grid-scale-worker.mjs',{type:'module'});
      const transport=createWorkerTransport(worker);
      const queue=createViewportQueue({policy,atomicPolicy,onCancel:flag=>cancelAt.set(flag,performance.now()),terminate:transport.terminate,send:async m=>{
        const at=performance.now(),reply=await transport.send(m);
        const done=performance.now();
        observations.push({lane:i,m,reply,elapsed:done-at,cancelAckMs:reply.cancelled?done-cancelAt.get(m.cancelFlag):null});
        return reply;
      }});
      lanes.push({queue,transport});
    }
    const initial=payload(mode,owner).wire;
    const first=await Promise.all(lanes.map(({queue})=>queue.publish({...message(0),wire:initial,sharedGrid:grid,hold:true})));
    const coldMs=performance.now()-started;
    for(const a of first)check(a.status,'published','initial publication');
    history.push({step:0,ids:Array.from(expected.keys()),missing:[],hash:originalHash});
    observations.length=0;
    let submitted=0,executed=0,applied=0,superseded=0,publications=0;
    for(let burst=0;burst<3;burst++){
      const jobs=[],submittedAt=performance.now(),oldRevision=revision;
      const oldRows=new Map(expected);
      let newestAt,newestMs,published,patchId;
      for(let j=0;j<9;j++){
        if(j===3){
          patchId=5+burst*1024;
          const old=expected.get(patchId),xy=old.xy.slice();xy[0]+=2+burst;
          const row={...old,xy,...bounds(xy)};
          expected.set(patchId,row);
          owner=edit(mode,owner,{remove:[],upsert:[[patchId,row]]});
          const wire=payload(mode,owner).wire;
          revision++;
          published=Promise.all(lanes.map(({queue})=>queue.publish({...message(revision),wire,changedIds:[patchId],hold:true})));
        }
        const anchor=reference[(burst*32000+j*127+5)%n],x=anchor.xy[0],y=anchor.xy[1];
        if(j===8)newestAt=performance.now();
        const group=Promise.all(lanes.map(({queue},w)=>{
          const query=j===0?{...full,kind:(anchor.kind+w)%4,reviewedOnly:false,minimumSpeed:0}:{left:x-200,right:x+200,bottom:y-200,top:y+200,kind:(anchor.kind+w)%4,reviewedOnly:false,minimumSpeed:0};
          return queue.viewport({...message(revision,query),...(j===0?{denseStrategy:'blockscan'}:{})});
        }));
        submitted+=readers;
        if(j===8)jobs.push(group.then(a=>{newestMs=performance.now()-newestAt;return a;}));
        else{jobs.push(group);await pause(8);}
      }
      const results=await Promise.all(jobs);
      const pub=await published;
      const settledMs=performance.now()-submittedAt;
      for(const a of pub){check(a.status,'published','edit publication');check(a.answer.revision,revision,'publication revision');}
      publications+=pub.length;
      for(const a of results.at(-1)){check(a.status,'applied','newest viewport');check(a.answer.revision,revision,'newest revision');}
      for(const a of results.flat()){
        if(a.status==='applied')applied++;
        else if(a.status==='superseded')superseded++;
        else throw Error('unknown status');
      }
      for(const {queue} of lanes)check(queue.pending,0,'pending queue');
      // Validate all remotely executed queries (including suppressed replies)
      // outside timed burst; retain diagnostic replies only until this check.
      const records=observations.splice(0);
      const queries=records.filter(o=>o.m.query);
      let cancelled=0,blocksVisited=0;const cancelAcksMs=[];
      for(const {m,reply,cancelAckMs} of queries){
        const rows=m.revision===oldRevision?oldRows:expected;
        check(reply.revision,m.revision,'remote revision');
        blocksVisited+=reply.queryProfile?.blocksVisited??0;
        if(reply.cancelled){
          check(arm,'cancel','cancel arm only');check(m.denseStrategy,'blockscan','dense cancellation');check(Atomics.load(m.cancelFlag,0),1,'flag set');check(reply.visible,null,'no partial result');if(!Number.isFinite(cancelAckMs)||cancelAckMs<0)throw Error('invalid cancel receipt timing');cancelAcksMs.push(cancelAckMs);cancelled++;continue;
        }
        const oracle=[...rows.values()].filter(r=>mixedMatches(r,m.query)).map(validateMixed).sort((a,b)=>a[0]-b[0]);
        equal(reply.visible,oracle,'all visible tuples');
      }
      executed+=queries.length;
      const hash=await digest(n,i=>expected.get(i));
      history.push({steps:pub.map(a=>a.answer.step),ids:Array.from(expected.keys()),missing:[],hash});
      bursts.push({burst,newestMs,settledMs,remoteQueries:queries.length,cancelled,blocksVisited,cancelAcksMs,remoteServiceMs:queries.reduce((s,o)=>s+o.reply.serviceMs,0),remoteRoundTripsMs:queries.map(o=>o.elapsed)});
    }
    for(const [i,{transport}] of lanes.entries()){
      const h=history.map(({step,steps,ids,missing})=>({step:steps?steps[i]:step,ids,missing}));
      const answer=await transport.send({mode,verify:true,history:h});
      if(answer.error)throw Error(answer.error);
      equal(answer.digests,history.map((x,j)=>[h[j].step,x.hash]),'all retained roots and final index');
    }
    check(applied+superseded,submitted,'all caller promises settled');
    if(policy==='fifo'){check(executed,submitted,'FIFO executes every request');check(superseded,0,'FIFO drops no requests');}
    else if(arm!=='cancel'&&executed>=submitted)throw Error('latest control did not exercise pending coalescing');
    return {arm,coldMs,submitted,executed,applied,superseded,publications,bursts,verifiedSnapshots:history.length*readers,verified:true};
  }finally{for(const {queue} of lanes)queue.close();}
}
const report={engine,readers,n,rounds:4,fixture:'pinned 2025 TIGER/Line LA roads',cadenceMs:8,diagnostic:'same branch, same storage and worker; latest drain vs atomic polling vs atomic cancel vs drain A/A; 3 bursts of 9 queries with a real edit/publication at query 4; diagnostic response retention until each burst is verified; no renderer or physical GPU measurement',runs:[]};
try{
  const orders=[['drain','poll','aa','cancel'],['poll','cancel','drain','aa'],['cancel','aa','poll','drain'],['aa','drain','cancel','poll']];
  for(let round=-1;round<4;round++){
    for(const arm of orders[(round+4)%4]){
      const browser=await launcher.launch({headless:true});
      try{
        report.version=browser.version();
        const page=await browser.newPage();await page.goto(url);
        const stop=startTreeSampler(100);
        let result,memory;
        try{result=await page.evaluate(trial,{dir,arm,n,readers});}finally{memory=await stop();}
        assert.equal(result.verified,true);
        if(round>=0)report.runs.push({round,...result,memory});
        writeFileSync(output,JSON.stringify(report,null,2));
        console.log(JSON.stringify({round,arm,coldMs:result.coldMs,executed:result.executed,submitted:result.submitted,bursts:result.bursts.map(({newestMs,settledMs,remoteQueries,cancelled,blocksVisited})=>({newestMs,settledMs,remoteQueries,cancelled,blocksVisited})),sampledPeakPssKiB:memory.peakSampledPssKiB}));
      }finally{await browser.close();}
    }
  }
  assert(report.runs.some(r=>r.arm==='cancel'&&r.bursts.some(b=>b.cancelled>0)),'no cancellation observed in measured trials');
}finally{server.close();}
