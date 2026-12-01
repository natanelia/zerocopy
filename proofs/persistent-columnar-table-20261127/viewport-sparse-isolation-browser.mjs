import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,sep} from 'node:path';
import {chromium,firefox} from 'playwright';
import {encodeRoads} from './road-binary-input.mjs';
import {startTreeSampler} from './process-memory.mjs';

const [output,engine,readerArg]=process.argv.slice(2);
const readers=Number(readerArg),launcher={chromium,firefox}[engine],n=100000;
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
  const policy='latest',atomicPolicy=arm==='cancel'?'cancel':arm==='poll'?'poll':'none';
  const {configureMemory}=await import('/dist/shared.js');
  const {buildRoadColumns,edit,payload}=await import(dir+'/schema-lane-runtime.mjs');
  const {decodeRoads}=await import(dir+'/road-binary-input.mjs');
  const {packTypedSharedGrid}=await import(dir+'/shared-grid-typed-builder.mjs');
  const {digest,equal,bounds}=await import(dir+'/lane-fixture.mjs');
  const {verifyVisibleReplies}=await import(dir+'/viewport-oracle.mjs');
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
        observations.push({lane:i,m,reply,elapsed:done-at,sendDelayMs:m.proofDispatchAt===undefined?null:at-m.proofDispatchAt,cancelAckMs:reply.cancelled?done-cancelAt.get(m.cancelFlag):null});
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
    for(let burst=0;burst<16;burst++){
      // The first eight bursts have no preceding dense work in this pool.
      // Later pairs deliberately expose each arm to different dense work.
      const kind=burst<8?'isolated-sparse':burst%2===0?'obsolete-dense':'post-dense-sparse';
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
        const dense=kind==='obsolete-dense'&&j===0;
        const dispatchAt=performance.now();
        const token={ordinal:j,revision,dense,plannedMs:j*8,inputMs:inputAt-submittedAt,dispatchMs:dispatchAt-submittedAt,
          inputLagMs:inputAt-plannedAt,dispatchLagMs:dispatchAt-plannedAt,accepted:false};
        latestGroup=token;
        groups.push(token);
        const group=Promise.all(lanes.map(({queue},w)=>{
          const query=dense?{...full,kind:(anchor.kind+w)%4,reviewedOnly:false,minimumSpeed:0}:{left:x-200,right:x+200,bottom:y-200,top:y+200,kind:(anchor.kind+w)%4,reviewedOnly:false,minimumSpeed:0};
          return queue.viewport({...message(token.revision,query),proofBurst:burst,proofOrdinal:j,proofDispatchAt:dispatchAt,...(dense?{denseStrategy:'blockscan'}:{})});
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
      let cancelled=0,blocksVisited=0;const cancelAcksMs=[],completed=[];
      const oracleStarted=performance.now();
      for(const {m,reply,cancelAckMs} of queries){
        if(m.revision!==oldRevision&&m.revision!==revision)throw Error('unexpected oracle revision');
        check(reply.revision,m.revision,'remote revision');
        blocksVisited+=reply.queryProfile?.blocksVisited??0;
        if(reply.cancelled){
          check(arm,'cancel','cancel arm only');check(m.denseStrategy,'blockscan','dense cancellation');check(Atomics.load(m.cancelFlag,0),1,'flag set');check(reply.visible,null,'no partial result');if(!Number.isFinite(cancelAckMs)||cancelAckMs<0)throw Error('invalid cancel receipt timing');cancelAcksMs.push(cancelAckMs);cancelled++;continue;
        }
        completed.push({m,reply});
      }
      const oracleCounts=verifyVisibleReplies(completed,r=>r===oldRevision?oldRows:expected);
      const oracleWallMs=performance.now()-oracleStarted;
      check(oracleCounts.replies+cancelled,queries.length,'every remote reply verified');
      executed+=queries.length;
      const hash=await digest(n,i=>expected.get(i));
      history.push({steps:pub.map(a=>a.answer.step),ids:Array.from(expected.keys()),missing:[],hash});
      if(kind!=='obsolete-dense')check(cancelled,0,'no obsolete dense work in control');
      // Link each executed lane to its exact application request. Non-executed
      // coalesced requests are represented by their group, not a fake zero time.
      const remoteLanes=queries.map(({lane,m,reply,elapsed,sendDelayMs})=>{
        check(m.proofBurst,burst,'remote burst identity');
        if(!Number.isInteger(m.proofOrdinal)||m.proofOrdinal<0||m.proofOrdinal>=groups.length||!Number.isFinite(sendDelayMs)||!Number.isFinite(reply.serviceMs))throw Error('invalid lane timing');
        return {lane,ordinal:m.proofOrdinal,revision:m.revision,step:m.step,cancelled:reply.cancelled===true,queueDelayMs:sendDelayMs,roundTripMs:elapsed,serviceMs:reply.serviceMs,nonServiceMs:elapsed-reply.serviceMs};
      });
      const finalLanes=remoteLanes.filter(x=>x.ordinal===8);
      check(finalLanes.length,readers,'every final lane executed');
      check(new Set(finalLanes.map(x=>x.lane)).size,readers,'unique final lanes');
      for(const x of finalLanes){check(x.cancelled,false,'final lane completed');check(x.revision,revision,'final lane revision');}
      bursts.push({burst,kind,newestMs,newestFromPlanMs:groups.at(-1).acceptedFromPlanMs,firstUsefulMs,settledMs,editMs,publicationMs,
        acceptedGroups:groups.filter(g=>g.accepted).length,mixedGroups:groups.filter(g=>g.appliedLanes>0&&g.appliedLanes<readers).length,
        groups,remoteLanes,remoteQueries:queries.length,cancelled,blocksVisited,cancelAcksMs,
        oracleWallMs,oracleQueries:oracleCounts.queries,oracleReplies:oracleCounts.replies,
        remoteServiceMs:queries.reduce((s,o)=>s+o.reply.serviceMs,0),remoteRoundTripsMs:queries.map(o=>o.elapsed)});
    }
    const retainedStarted=performance.now();
    for(const [i,{transport}] of lanes.entries()){
      const h=history.map(({step,steps,ids,missing})=>({step:steps?steps[i]:step,ids,missing}));
      const answer=await transport.send({mode,verify:true,history:h});
      if(answer.error)throw Error(answer.error);
      equal(answer.digests,history.map((x,j)=>[h[j].step,x.hash]),'all retained roots and final index');
    }
    const retainedVerificationMs=performance.now()-retainedStarted;
    check(applied+superseded,submitted,'all caller promises settled');
    if(policy==='fifo'){check(executed,submitted,'FIFO executes every request');check(superseded,0,'FIFO drops no requests');}
    else if(arm!=='cancel'&&executed>=submitted)throw Error('latest control did not exercise pending coalescing');
    return {arm,coldMs,submitted,executed,applied,superseded,publications,bursts,retainedVerificationMs,verifiedSnapshots:history.length*readers,verified:true};
  }finally{for(const {queue} of lanes)queue.close();}
}
const report={engine,readers,n,rounds:8,fixture:'pinned 2025 TIGER/Line LA roads',cadenceMs:8,diagnostic:'same pinned storage and worker; drain, drain A/A, poll-only, cancel; 8 isolated sparse bursts then 4 obsolete-dense/post-dense-sparse pairs; 9 planned arrivals per burst, edit at query 4; each burst drains and verifies; actual dispatch lag and final lane queue/service/round trip recorded; no renderer or physical GPU; oracle and diagnostic replies retained per burst',runs:[]};
try{
  // Balanced Williams design: each arm occupies each order position twice.
  const orders=[['drain','aa','cancel','poll'],['aa','poll','drain','cancel'],['poll','cancel','aa','drain'],['cancel','drain','poll','aa']];
  for(let round=-1;round<8;round++){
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
        console.log(JSON.stringify({round,...result,memory}));
      }finally{await browser.close();}
    }
  }
  assert.equal(report.runs.length,32);
  assert(report.runs.some(r=>r.arm==='cancel'&&r.bursts.some(b=>b.cancelled>0)),'no cancellation observed in measured trials');
}finally{server.close();}
