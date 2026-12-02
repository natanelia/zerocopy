import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,sep} from 'node:path';
import {webkit} from 'playwright';
import {encodeRoads} from './road-binary-input.mjs';
import {startTreeSampler} from './process-memory.mjs';

const [output,readerArg]=process.argv.slice(2);
const engine='webkit',readers=Number(readerArg),launcher=webkit,n=100000,rounds=2;
assert(output&&launcher&&readers===8);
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
  const policy='latest',atomicPolicy=arm==='cancel'?'cancel':'none';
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
    for(let burst=0;burst<12;burst++){
      const kind=['obsolete-dense','sparse-only','useful-dense'][burst%3];
      const jobs=[],groups=[],oldRevision=revision;
      const oldRows=new Map(expected);
      const submittedAt=performance.now();
      let latestGroup=null,firstUsefulMs=null,newestMs,published,patchId,editMs,publicationMs;
      for(let j=0;j<9;j++){
        const plannedAt=submittedAt+j*8;
        // Absolute planned deadlines: owner edits and delayed timers do not
        // shift the following intended arrivals. Record actual dispatch lag.
        const delay=plannedAt-performance.now();
        if(delay>0)await pause(delay);
        const inputAt=performance.now();
        if(j===3){
          latestGroup=null;
          const editAt=performance.now();
          patchId=5+burst*1024;
          const old=expected.get(patchId),xy=old.xy.slice();xy[0]+=2+burst;
          const row={...old,xy,...bounds(xy)};
          expected.set(patchId,row);
          owner=edit(mode,owner,{remove:[],upsert:[[patchId,row]]});
          const wire=payload(mode,owner).wire;
          revision++;
          editMs=performance.now()-editAt;
          const publishedAt=performance.now();
          published=Promise.all(lanes.map(({queue})=>queue.publish({...message(revision),wire,changedIds:[patchId],hold:true}))).then(replies=>{
            publicationMs=performance.now()-publishedAt;
            return replies;
          });
        }
        const anchor=reference[(burst*32000+j*127+5)%n],x=anchor.xy[0],y=anchor.xy[1];
        const dense=(kind==='obsolete-dense'&&j===0)||(kind==='useful-dense'&&j===8);
        const dispatchAt=performance.now();
        const token={ordinal:j,revision,dense,plannedMs:j*8,inputMs:inputAt-submittedAt,dispatchMs:dispatchAt-submittedAt,
          inputLagMs:inputAt-plannedAt,dispatchLagMs:dispatchAt-plannedAt,accepted:false};
        latestGroup=token;
        groups.push(token);
        const group=Promise.all(lanes.map(({queue},w)=>{
          const query=dense?{...full,kind:(anchor.kind+w)%4,reviewedOnly:false,minimumSpeed:0}:{left:x-200,right:x+200,bottom:y-200,top:y+200,kind:(anchor.kind+w)%4,reviewedOnly:false,minimumSpeed:0};
          return queue.viewport({...message(token.revision,query),...(dense?{denseStrategy:'blockscan'}:{})});
        })).then(replies=>{
          const receivedAt=performance.now();
          token.appliedLanes=replies.filter(r=>r.status==='applied').length;
          token.resolvedMs=receivedAt-dispatchAt;
          for(const r of replies)if(r.status==='applied')check(r.answer.revision,token.revision,'group reply revision');
          // Model a synchronous application commit, not a rendered frame.
          // A complete group can be applied only while its generation and
          // confirmed owner revision are still current.
          if(latestGroup===token&&revision===token.revision&&token.appliedLanes===readers){
            check(token.accepted,false,'single group commit');
            token.accepted=true;
            token.acceptedFromPlanMs=receivedAt-plannedAt;
            if(firstUsefulMs===null)firstUsefulMs=receivedAt-submittedAt;
            if(j===8)newestMs=receivedAt-dispatchAt;
          }
          return replies;
        });
        submitted+=readers;
        jobs.push(group);
      }
      const results=await Promise.all(jobs);
      const pub=await published;
      const settledMs=performance.now()-submittedAt;
      for(const a of pub){check(a.status,'published','edit publication');check(a.answer.revision,revision,'publication revision');}
      publications+=pub.length;
      for(const a of results.at(-1)){check(a.status,'applied','newest viewport');check(a.answer.revision,revision,'newest revision');}
      check(groups.at(-1).accepted,true,'latest complete group committed');
      if(!Number.isFinite(newestMs)||!Number.isFinite(firstUsefulMs)||!Number.isFinite(publicationMs))throw Error('missing useful result or publication timing');
      if(kind==='useful-dense')check(groups.at(-1).dense,true,'completed dense control');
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
      if(kind!=='obsolete-dense')check(cancelled,0,'no obsolete dense work in control');
      const broad=queries.filter(o=>o.m.denseStrategy==='blockscan');
      if(kind==='useful-dense'){
        check(broad.length,readers,'every useful dense scan executed');
        check(broad.filter(o=>!o.reply.cancelled).length,readers,'every useful dense scan completed');
      }
      bursts.push({burst,kind,newestMs,newestFromPlanMs:groups.at(-1).acceptedFromPlanMs,firstUsefulMs,settledMs,editMs,publicationMs,
        acceptedGroups:groups.filter(g=>g.accepted).length,mixedGroups:groups.filter(g=>g.appliedLanes>0&&g.appliedLanes<readers).length,
        groups,remoteQueries:queries.length,cancelled,blocksVisited,cancelAcksMs,
        remoteServiceMs:queries.reduce((s,o)=>s+o.reply.serviceMs,0),remoteRoundTripsMs:queries.map(o=>o.elapsed)});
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
const report={engine,readers,n,rounds,fixture:'pinned 2025 TIGER/Line LA roads',cadenceMs:8,diagnostic:'WebKit compatibility only: two measured rounds plus warmup per arm; same pinned storage and worker; latest drain vs cancel vs drain A/A; 12 bursts of 9 planned arrivals with an edit at query 4; obsolete broad, sparse-only and useful broad controls; actual dispatch lag recorded; no performance claim, renderer or physical GPU measurement; oracle and diagnostic replies retained per burst',runs:[]};
try{
  const orders=[['drain','aa','cancel'],['aa','cancel','drain'],['cancel','drain','aa'],['cancel','aa','drain'],['drain','cancel','aa'],['aa','drain','cancel']];
  for(let round=-1;round<rounds;round++){
    for(const arm of orders[(round+6)%6]){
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
        console.log(JSON.stringify({round,...result,memory}));
      }finally{await browser.close();}
    }
  }
  const arms=['drain','aa','cancel'];
  assert.equal(report.runs.length,rounds*arms.length,'all measured arm/round combinations completed');
  for(const arm of arms){
    const measured=report.runs.filter(r=>r.arm===arm);
    assert.equal(measured.length,rounds,arm+' round coverage');
    assert.deepEqual(measured.map(r=>r.round).sort((a,b)=>a-b),Array.from({length:rounds},(_,i)=>i),arm+' measured rounds');
  }
  assert(report.runs.some(r=>r.arm==='cancel'&&r.bursts.some(b=>b.cancelled>0)),'no cancellation observed in measured trials');
}finally{server.close();}
