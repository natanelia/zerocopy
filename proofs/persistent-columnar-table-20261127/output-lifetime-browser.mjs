import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,sep} from 'node:path';
import {cpus} from 'node:os';
import {chromium,firefox} from 'playwright';
import {startTreeSampler} from './process-memory.mjs';
import {encodeRoads} from './road-binary-input.mjs';
import {createHash} from 'node:crypto';
// Isolated output-lifetime gate derived from input-lifetime-browser.mjs at 59726f850e44ff311d00205a96f052362da05063.
// Release ingress in every arm. Compare complete reply history against bounded verification digests.
// Digest cost is diagnostic and must not be represented as app runtime optimization.
const [output='output-lifetime-results.json',engine='chromium',size='100000',readerArg='8']=process.argv.slice(2),n=Number(size),readerCount=Number(readerArg);
assert.equal(n,100000);assert.equal(readerCount,8);
const commandCount=88;
const launcher={chromium,firefox}[engine];assert(launcher);assert([10000,100000].includes(n));
const root=resolve('.'),dir='/proofs/persistent-columnar-table-20261127';
const fixture=readFileSync(resolve(root,`road-input/roads-${n}.json`));
const producer=(()=>{const t=performance.now(),rows=JSON.parse(fixture.toString('utf8')),parsed=performance.now(),wire=Buffer.from(encodeRoads(rows));return {wire,parseMs:parsed-t,encodeMs:performance.now()-parsed};})();
const hash=x=>createHash('sha256').update(x).digest('hex');
const server=createServer((req,res)=>{
  res.setHeader('Cross-Origin-Opener-Policy','same-origin');res.setHeader('Cross-Origin-Embedder-Policy','require-corp');res.setHeader('Cache-Control','no-store');
  try{
    const path=new URL(req.url,'http://127.0.0.1').pathname;
    if(path==='/'){res.setHeader('Content-Type','text/html');return res.end('<!doctype html><title>Dynamic lane storage proof</title>');}
    if(path==='/road-fixture.bin'){res.setHeader('Content-Type','application/octet-stream');return res.end(producer.wire);}
    if(path==='/road-fixture.json'){res.setHeader('Content-Type','application/json');return res.end(fixture);}
    if(!path.startsWith(dir+'/')&&!path.startsWith('/dist/'))return res.writeHead(404).end();
    const file=resolve(root,'.'+path);if(!file.startsWith(root+sep)||!/\.(?:mjs|js)$/.test(file))return res.writeHead(404).end();
    res.setHeader('Content-Type','text/javascript');res.end(readFileSync(file));
  }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port;
const report={engine,n,rounds:4,commands:commandCount,readerCount,retention:3,experiment:'output-lifetime',baselineHead:'59726f850e44ff311d00205a96f052362da05063',cpu:cpus()[0]?.model,fixture:'2025 TIGER/Line Los Angeles County real centerlines; simulated edit replay',diagnostic:'paired complete/compact reply history within each architecture; released ingress, same commands and oracle; capture time separate, edit wall includes capture; no forced GC; sampled PSS is not exact peak',wire:{jsonBytes:fixture.byteLength,binaryBytes:producer.wire.byteLength,jsonSha256:hash(fixture),binarySha256:hash(producer.wire),producerParseMs:producer.parseMs,producerEncodeMs:producer.encodeMs},rows:[]};
const modes=['json-shared-typed-seeded-dense-noinsert-retain','json-shared-typed-seeded-dense-noinsert-compact','schema-binary-shared-typed-seeded-dense-blockscan-retain','schema-binary-shared-typed-seeded-dense-blockscan-compact'];
const orders=[[0,1,3,2],[1,2,0,3],[2,3,1,0],[3,0,2,1]].map(row=>row.map(i=>modes[i]));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function install({dir,arm,n,readerCount,commandCount,replayCheck}){
  const {configureMemory}=await import('/dist/shared.js');
  const {build,buildRoadColumns,edit,payload,get,size,patchScalars,pointFields}=await import(dir+'/schema-lane-runtime.mjs');
  const {mixedMatches,validateMixed,bounds,equal,digest}=await import(dir+'/lane-fixture.mjs');
  const {packSpatialSeed}=await import(dir+'/editor-viewport-index.mjs');
  const {packSharedGrid,sharedGridBytes}=await import(dir+'/shared-viewport-grid.mjs');
  const {packTypedSharedGrid}=await import(dir+'/shared-grid-typed-builder.mjs');
  const {decodeRoads}=await import(dir+'/road-binary-input.mjs');
  const {unpackValidationRows}=await import(dir+'/validation-result-wire.mjs');
  if(!crossOriginIsolated)throw Error('not isolated');
  configureMemory({maximumBytes:512*1024*1024});
  const json=arm.startsWith('json-'),mode=json?'json-mixed-direct':'schema-mixed-packed-column-bulk-direct-row-occupancy32-fieldwise-proof';
  const inputStarted=performance.now();
  const binary=arm.startsWith('schema-binary-'),sharedIndex=arm.includes('-shared-'),denseScreen=arm.includes('-dense-');
  const denseStrategy=arm.includes('-dense-blockscan')?'blockscan':arm.includes('-dense-noinsert')?'noinsert':arm.includes('-dense-columnscan')?'columnscan':'cached';
  const denseWire=arm.includes('-dense-blockscan-wire');
  const fullStep=i=>denseScreen?i===84||i===86:i===commandCount;
  let response=await fetch(binary?'/road-fixture.bin':'/road-fixture.json');if(!response.ok)throw Error('road input unavailable');
  let raw=binary?await response.arrayBuffer():await response.text();const received=performance.now();response=null;
  let initial,packed,parsed;
  if(binary){packed=decodeRoads(raw,n);parsed=performance.now();}
  else{
    initial=JSON.parse(raw);parsed=performance.now();
    if(initial.length!==n)throw Error('fixture size');
    for(let i=0;i<n;i++){const r=initial[i];if(r.id!==i||!validateMixed(r)[3]||r.speedLimit!==null||r.connections!==null||r.reviewed!==false)throw Error('fixture row '+i);}
  }
  const inputMetrics={fetchMs:received-inputStarted,parseOrDecodeMs:parsed-received,validateMs:binary?null:performance.now()-parsed,decodeIncludesValidation:binary};
  const inputRow=i=>binary?packed.rowAt(i):initial[i];
  const releaseIngress=true;
  const compactOutput=arm.endsWith('-compact');
  const {captureReply}=await import(dir+'/output-capture.mjs');
  let captureMs=0,receivedVisibleRows=0,retainedVisibleRows=0,capturedReplies=0,editWallMs=0;
  let sourceDigest,ingress;
  // Exact original anchor IDs from command(), never derived from edited rows.
  const anchorIds=new Set([5,...Array.from({length:3},(_,cycle)=>Math.floor((n-64)*cycle/3/64)*64+5),...Array.from({length:16},(_,cycle)=>(101+cycle*37)%n)]);
  const anchors=new Map();
  for(const id of anchorIds){const r=inputRow(id);anchors.set(id,{x:r.xy[0],y:r.xy[1],kind:r.kind});}
  function ownedSource(){
    if(binary){const buffers=new Set();if(raw)buffers.add(raw);if(packed)for(const column of Object.values(packed.columns))for(const value of Object.values(column))if(ArrayBuffer.isView(value))buffers.add(value.buffer);
      return {backingBytes:[...buffers].reduce((sum,b)=>sum+b.byteLength,0),distinctBuffers:buffers.size,jsonRows:null,jsonTextCodeUnits:null};}
    return {backingBytes:null,distinctBuffers:null,jsonRows:initial?.length??0,jsonTextCodeUnits:raw?.length??0};
  }
  const observations=[],events=[],replayMessages=[];
  const extent={left:Infinity,bottom:Infinity,right:-Infinity,top:-Infinity};
  for(let i=0;i<n;i++){
    if(binary){const c=packed.columns;extent.left=Math.min(extent.left,c.left.values[i]);extent.bottom=Math.min(extent.bottom,c.bottom.values[i]);extent.right=Math.max(extent.right,c.right.values[i]);extent.top=Math.max(extent.top,c.top.values[i]);}
    else{const r=initial[i];extent.left=Math.min(extent.left,r.left);extent.bottom=Math.min(extent.bottom,r.bottom);extent.right=Math.max(extent.right,r.right);extent.top=Math.max(extent.top,r.top);}
  }
  for(const k of ['left','bottom'])extent[k]-=1000;
  for(const k of ['right','top'])extent[k]+=1000;
  const inputPreparationMs=performance.now()-inputStarted;
  let owner,workers=[],revision=-1,buildMs,firstMs,firstReaders,initialUsed,finalUsed,state={},seedMs=0,seedBytes=0;
  let gridBuildMs=0,coldWorkMs,workerCreateMs,ownerBuildWindow;
  function ask(w,m){
    return new Promise((resolve,reject)=>{
      const sent=performance.now();let postMs;
      const timer=setTimeout(()=>done(Error('reader timeout')),90000);
      function onmessage(e){
        const received=performance.now(),roundTripMs=received-sent,answer=e.data;
        if(answer.error){done(Error(answer.error));return;}
        let decodeMs=0;
        try{
          if(m.denseWire===true){
            if(!answer.visibleWire||answer.visible!==null)throw Error('missing dense result wire');
            answer.visible=unpackValidationRows(answer.visibleWire);delete answer.visibleWire;
            decodeMs=performance.now()-received;
          }else if(answer.visibleWire!==undefined)throw Error('unexpected dense result wire');
        }catch(err){done(err);return;}
        done(null,{answer,timing:{postMs,roundTripMs,decodeMs,readyRoundTripMs:performance.now()-sent,nonServiceMs:answer.serviceMs===undefined?null:roundTripMs-answer.serviceMs}});
      }
      function onerror(e){done(Error(e.message));}
      function done(err,v){clearTimeout(timer);w.removeEventListener('message',onmessage);w.removeEventListener('error',onerror);err?reject(err):resolve(v);}
      w.addEventListener('message',onmessage);w.addEventListener('error',onerror);
      try{w.postMessage(m);postMs=performance.now()-sent;}catch(e){done(e);}
    });
  }
  // Adapted from #99 workload.mjs: drag across viewport, pan, insert vertex,
  // delete/undo, rejected edit, return viewport. Additional create/delete and
  // metadata inspector actions. Three local areas; no recorded production trace.
  function command(step,lookup,s){
    if(step===0)return {type:'open',remove:[],upsert:[],target:5,pan:0};
    if(denseScreen&&step>84){const id=s.lastChurnTarget;return {type:'query-only',remove:[],upsert:[],target:id,id,pan:0};}
    if(step>36){
      // 16 disjoint dispersed groups; permanent moves, actual deletion, undo to moved row.
      const cycle=Math.floor((step-37)/3),phase=(step-37)%3;
      const ids=Array.from({length:32},(_,j)=>(Math.floor(j*n/32)+101+cycle*37)%n);
      let remove=[],upsert=[],type;
      if(phase===0){type='churn-move';s.batch=ids.map(id=>{const r=lookup(id);if(!r)throw Error('missing churn row');const xy=r.xy.slice();xy[0]+=17+cycle;return [id,{...r,xy,...bounds(xy)}];});upsert=s.batch;}
      else if(phase===1){type='churn-delete';remove=ids;}
      else {type='churn-undo';upsert=s.batch;}
      s.lastChurnTarget=ids[0];return {type,remove,upsert,target:ids[0],id:ids[0],pan:0};
    }
    const cycle=Math.floor((step-1)/12),k=(step-1)%12;
    const id=Math.floor((n-64)*cycle/3/64)*64+5,newId=n+cycle;
    let type,remove=[],upsert=[],target=id,pan=k>=2&&k<=7?1:0;
    const move=(r,xy)=>({...r,xy,...bounds(xy)});
    switch(k){
      case 0:type='select';break;
      case 1:{
        type='drag';const r=lookup(id);s.original=r;const xy=r.xy.slice();xy[0]+=2;upsert=[[id,move(r,xy)]];break;
      }
      case 2:type='pan';break;
      case 3:{
        type='insert-vertex';const r=lookup(id),xy=r.xy.slice();xy.splice(2,0,(xy[0]+xy[2])/2,(xy[1]+xy[3])/2);upsert=[[id,move(r,xy)]];break;
      }
      case 4:type='delete';s.deleted=lookup(id);remove=[id];break;
      case 5:type='undo-delete';upsert=[[id,s.deleted]];break;
      case 6:type='reject';break;
      case 7:{
        type='insert-lane';const r=lookup(id),fresh={...r,id:newId};target=newId;
        upsert=[[newId,move(fresh,fresh.xy.map((v,j)=>v+(j%2?3:5)))]];break;
      }
      case 8:type='undo-insert';target=newId;remove=[newId];break;
      case 9:type='metadata';{const r=lookup(id);upsert=[[id,{...r,reviewed:!r.reviewed}]];}break;
      case 10:type='restore';upsert=[[id,s.original]];break;
      case 11:type='pan';break;
    }
    return {type,remove,upsert,target,pan,id};
  }
  function queries(c,step){
    const area=c.id??c.target,anchor=anchors.get(area);if(!anchor)throw Error('missing original viewport anchor '+area);
    const x=anchor.x+(c.pan?125:0),y=anchor.y;
    if(fullStep(step))return workers.map((_,w)=>({...extent,kind:(anchor.kind+w)%4,reviewedOnly:false,minimumSpeed:0}));
    if(step===72)return workers.map((_,w)=>({left:x-5000,bottom:y-5000,right:x+5000,top:y+5000,kind:(anchor.kind+w)%4,reviewedOnly:false,minimumSpeed:0}));
    const needsScan=c.type!=='select'&&c.type!=='metadata'&&c.type!=='reject';
    return workers.map((_,w)=>needsScan?{left:x-200,bottom:y-200,right:x+200,top:y+200,kind:(anchor.kind+w)%4,reviewedOnly:false,minimumSpeed:0}:null);
  }
  async function step(i,spatialSeed,sharedGrid){
    const started=performance.now();
    const c=command(i,id=>get(mode,owner,id),state);
    const prepared=performance.now(),changed=c.remove.length+c.upsert.length>0;
    if(changed){
      if(c.type==='metadata'&&!json){owner=patchScalars(mode,owner,c.upsert.map(([id,r])=>[id,{reviewed:r.reviewed}]));}
      else owner=edit(mode,owner,c);
    }
    const written=performance.now();
    let wire;
    if(i===0||changed){const p=payload(mode,owner);wire=p.wire;finalUsed=p.memory.used;revision++;}
    const published=performance.now(),qs=queries(c,i),hold=[0,5,commandCount].includes(i);
    const ids=workers.map((_,w)=>[c.target,c.id??c.target,n+3,...Array.from({length:8},(_,j)=>(c.target+w*17+j*7)%n)]);
    const geometryId=['select','drag','insert-vertex','undo-delete','insert-lane','restore'].includes(c.type)?c.target:null;
    const messages=workers.map((_,j)=>({mode,step:i,revision,wire,query:qs[j],ids:ids[j],geometryId,hold,indexed:true,indexCell:256,spatialSeed,sharedGrid,...(denseScreen&&fullStep(i)?{denseStrategy,...(denseWire?{denseWire:true}:{})}:{}),changedIds:[...new Set([...c.remove,...c.upsert.map(([id])=>id)])]}));
    if(replayCheck)replayMessages.push(messages[0]);
    const replies=await Promise.all(workers.map((w,j)=>ask(w,messages[j])));
    const answered=performance.now();
    const ownerRows=c.upsert.map(([id])=>get(mode,owner,id));
    for(const id of c.remove)if(get(mode,owner,id)!==undefined)throw Error('owner delete failed');
    if(i===0){firstMs=answered-started;initialUsed=finalUsed;firstReaders=replies.map(({answer:a,timing})=>({...timing,attachProfile:a.attachProfile,attachMs:a.attachMs,indexMs:a.indexMs,pointMs:a.pointMs,scanMs:a.scanMs,serviceMs:a.serviceMs,indexRows:a.indexRows,indexCells:a.indexCells,loaded:a.loaded,hits:a.hits}));}
    else events.push({step:i,command:c.type,queryClass:fullStep(i)?'full-extent':i===72?'wide':qs[0]?'viewport':'none',changedRows:c.remove.length+c.upsert.length,revision,changed,prepareMs:prepared-started,writeMs:written-prepared,payloadMs:published-written,replyMs:answered-published,totalMs:answered-started,used:finalUsed,
      readers:replies.map(({answer:a,timing})=>({...timing,attachProfile:a.attachProfile,attachMs:a.attachMs,indexMs:a.indexMs,pointMs:a.pointMs,scanMs:a.scanMs,serviceMs:a.serviceMs,indexRows:a.indexRows,indexCells:a.indexCells,cacheSize:a.cacheSize,shadowSize:a.shadowSize,overlayRows:a.overlayRows,loaded:a.loaded,hits:a.hits,queryProfile:a.queryProfile??null}))});
    // Capture outside edit-to-answer timers, but inside wall and active memory sampling.
    const captureStarted=performance.now();
    receivedVisibleRows+=replies.reduce((n,{answer:a})=>n+(a.visible?.length??0),0);
    const historyReplies=compactOutput
      ? await Promise.all(replies.map(async ({answer,timing})=>({answer:await captureReply(answer),timing})))
      : replies;
    if(compactOutput)capturedReplies+=historyReplies.length;
    else retainedVisibleRows+=replies.reduce((n,{answer:a})=>n+(a.visible?.length??0),0);
    observations.push({i,c,qs,ids,geometryId,hold,revision,replies:historyReplies,ownerRows,ownerSize:size(mode,owner)});
    captureMs+=performance.now()-captureStarted;
  }
  globalThis.phaseTrial={
    async cold(){const t=performance.now(),ownerWallStart=Date.now();owner=binary?buildRoadColumns(n,packed.columns):build(mode,initial);
      let seed,grid;
      if(arm.includes('seeded')){const start=performance.now();seed=binary?packed.spatialSeed():packSpatialSeed(initial);
        if(sharedIndex){const started=performance.now();grid=(arm.includes('-typed-')?packTypedSharedGrid:packSharedGrid)(seed,256);gridBuildMs=performance.now()-started;seed=undefined;seedBytes=sharedGridBytes(grid);}else seedBytes=seed.byteLength;
        seedMs=performance.now()-start;}
      buildMs=performance.now()-t;ownerBuildWindow={startMs:ownerWallStart,endMs:Date.now()};
      const workerStarted=performance.now();workers=Array.from({length:readerCount},()=>new Worker(dir+'/grid-scale-worker.mjs',{type:'module'}));workerCreateMs=performance.now()-workerStarted;
      await step(0,seed,grid);coldWorkMs=performance.now()-t;},
    async inputLifetime(){
      if(ingress)throw Error('input lifetime already recorded');
      const before=ownedSource(),t=performance.now();
      sourceDigest=await digest(n,inputRow);const digestMs=performance.now()-t;
      const releaseStart=performance.now();
      if(releaseIngress){raw=null;packed=null;initial=null;}
      ingress={releaseIngress,before,after:ownedSource(),anchorCount:anchors.size,digestMs,releaseMs:performance.now()-releaseStart};
      return ingress;
    },
    async edits(){if(!ingress)throw Error('input lifetime not recorded');const t=performance.now();for(let i=1;i<=commandCount;i++)await step(i);editWallMs=performance.now()-t;},
    async verify(){
      // Independent exact pinned JSON oracle, loaded only after measured phases in every arm.
      const oracleResponse=await fetch('/road-fixture.json');if(!oracleResponse.ok)throw Error('oracle unavailable');
      const reference=await oracleResponse.json();
      if(reference.length!==n)throw Error('oracle length');
      const expected=new Map(reference.map(r=>[r.id,r])),s={},history=[],hashes=[],dead=new Set();
      const oracleDigest=await digest(n,i=>reference[i]);
      equal(sourceDigest,oracleDigest,'source after build/first reader');
      if(!releaseIngress)equal(await digest(n,inputRow),oracleDigest,'retained source after edits');
      else if(raw!==null||packed!==null||initial!==null)throw Error('source slots retained');
      let visibleRows=0,nonemptyQueries=0;
      let expectedRevision=0;
      const project=r=>r===undefined?undefined:Object.fromEntries(pointFields.map(f=>[f,r[f]]));
      for(const o of observations){
        const c=command(o.i,id=>expected.get(id),s);
        equal(o.c,c,'command/owner source');
        if(c.remove.length||c.upsert.length)expectedRevision++;
        equal(o.revision,expectedRevision,'confirmed revision');
        for(const id of c.remove){expected.delete(id);dead.add(id);}
        for(const [j,[id,r]] of c.upsert.entries()){expected.set(id,r);dead.delete(id);equal(o.ownerRows[j],r,'owner row');}
        equal(o.ownerSize,expected.size,'owner size');
        for(const [j,{answer:a}] of o.replies.entries()){
          equal(a.step,o.i,'request');equal(a.revision,expectedRevision,'revision');equal(a.size,expected.size,'reader size');
          const points=o.ids[j].map(id=>project(expected.get(id)));
          const selected=o.geometryId===null?null:expected.get(o.geometryId);
          const visible=o.qs[j]?[...expected.values()].filter(r=>mixedMatches(r,o.qs[j])).map(validateMixed).sort((a,b)=>a[0]-b[0]):null;
          if(compactOutput){
            const oracle=await captureReply({step:o.i,revision:expectedRevision,size:expected.size,indexRows:a.indexRows,points,selected,visible});
            equal(a,oracle,'complete ordered reply digest');
          }else{
            equal(a.points,points,'metadata');equal(a.selected,selected,'selected geometry');equal(a.visible,visible,'viewport');
          }
          if(visible?.length){visibleRows+=visible.length;nonemptyQueries++;}
        }
        if(o.hold){const ids=[...expected.keys()].sort((a,b)=>a-b);history.push({step:o.i,ids,missing:[...dead]});hashes.push([o.i,await digest(ids.length,i=>expected.get(ids[i]))]);}
      }
      for(const {answer:a} of await Promise.all(workers.map(w=>ask(w,{mode,verify:true,history}))))equal(a.digests,hashes,'retained snapshots');
      equal(expected.size,n,'restored size');
      const ids=[...expected.keys()].sort((a,b)=>a-b);
      equal(await digest(ids.length,i=>get(mode,owner,ids[i])),hashes.at(-1)[1],'final owner');
      if(hashes[0][1]===hashes.at(-1)[1])throw Error('permanent edits unexpectedly restored');
      let late=null;
      if(replayCheck){
        const w=new Worker(dir+'/grid-scale-worker.mjs',{type:'module'});
        const t=performance.now();
        try{
          for(let i=0;i<replayMessages.length;i++){
            if(i===1){
              // The final request may now be query-only. Select an actual
              // later publication and assert that it skips the next revision.
              const laterPublication=replayMessages.findLast(m=>m.wire!==undefined&&m.revision>1);
              if(!laterPublication)throw Error('negative replay fixture lacks later publication');
              for(const [invalid,expectedError] of [
                [{...laterPublication,step:1},'publication sequence'],
                [{...replayMessages[1],wire:undefined,revision:-1},'stale reader']
              ]){
                let rejected=false;
                try{await ask(w,invalid);}catch(e){
                  if(e.message!==expectedError)throw Error('late reader rejected for unexpected reason: '+e.message);
                  rejected=true;
                }
                if(!rejected)throw Error('late reader accepted mismatched revision: '+expectedError);
              }
            }
            const {answer:a}=await ask(w,replayMessages[i]);const expected=observations[i].replies[0].answer;
            if(compactOutput)equal(await captureReply(a),expected,'late replay '+i+' digest');
            else for(const k of ['step','revision','points','selected','visible','size','indexRows'])equal(a[k],expected[k],'late replay '+i+' '+k);
          }
          const {answer:a}=await ask(w,{mode,verify:true,history});equal(a.digests,hashes,'late replay retained roots');
          late={elapsedMs:performance.now()-t,replayed:replayMessages.length,verifiedSnapshots:hashes.length,rejectedMismatches:2};
        }finally{w.terminate();}
      }
      if(nonemptyQueries===0)throw Error('no actionable viewport results');
      equal(receivedVisibleRows,visibleRows,'complete output count');
      equal(retainedVisibleRows,compactOutput?0:visibleRows,'retained output tuples');
      equal(capturedReplies,compactOutput?(commandCount+1)*readerCount:0,'captured replies');
      return {arm,n,outputLifetime:{compactOutput,captureMs,editWallMs,receivedVisibleRows,retainedVisibleRows,capturedReplies},ingress,sourceDigest,inputMetrics,inputPreparationMs,coldWorkMs,appColdMs:inputPreparationMs+coldWorkMs,workerCreateMs,ownerBuildWindow,gridBuildMs,buildMs,seedMs,seedBytes,firstMs,firstReaders,initialUsed,finalUsed,events,visibleRows,nonemptyQueries,verified:true,verifiedSnapshots:3*readerCount,late};
    },
    release(){for(const w of workers)w.terminate();workers=[];observations.length=0;replayMessages.length=0;return {ownerRetained:!!owner};}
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
      await phase('fixture',()=>page.evaluate(install,{dir,arm,n,readerCount,commandCount,replayCheck:round===0}));
      await phase('cold',()=>page.evaluate(()=>globalThis.phaseTrial.cold()));
      const ingress=await phase('input-lifetime',()=>page.evaluate(()=>globalThis.phaseTrial.inputLifetime()));
      assert.equal(ingress.releaseIngress,true);
      if(arm.startsWith('schema-binary-')){assert.equal(ingress.before.backingBytes,producer.wire.byteLength+5*n*8);assert.equal(ingress.after.backingBytes,ingress.releaseIngress?0:ingress.before.backingBytes);}
      else{assert.equal(ingress.before.jsonRows,n);assert.equal(ingress.after.jsonRows,ingress.releaseIngress?0:n);assert.equal(ingress.after.jsonTextCodeUnits,ingress.releaseIngress?0:ingress.before.jsonTextCodeUnits);}
      await phase('edits',()=>page.evaluate(()=>globalThis.phaseTrial.edits()));
      const result=await phase('verification',()=>page.evaluate(()=>globalThis.phaseTrial.verify()));
      assert.equal(result.outputLifetime.compactOutput,arm.endsWith('-compact'));assert.equal(result.verified,true);assert.equal(result.verifiedSnapshots,3*readerCount);assert.equal(result.events.length,commandCount);if(round===0){assert.equal(result.late.rejectedMismatches,2);assert.equal(result.late.verifiedSnapshots,3);}
      const release=await phase('reader-release',()=>page.evaluate(()=>globalThis.phaseTrial.release()));
      assert.equal(release.ownerRetained,true);
      result.round=round;result.phases=phases;
      // Attribute only complete process-tree samples whose full sampling interval lies inside owner build.
      // Fast builds may have zero such samples. Never convert missing attribution into a zero-byte peak.
      const window=result.ownerBuildWindow;
      const ownerSamples=phases.cold.active.samples.filter(s=>Number.isFinite(s.pssKiB)&&s.wallStartMs>=window.startMs&&s.wallEndMs<=window.endMs);
      result.ownerBuildPss={completeSamples:ownerSamples.length,peakSampledPssKiB:ownerSamples.length?Math.max(...ownerSamples.map(s=>s.pssKiB)):null};
      report.rows.push(result);writeFileSync(output,JSON.stringify(report,null,2));
      const {phases:raw,...summary}=result;
      summary.memory=Object.fromEntries(Object.entries(raw).map(([name,v])=>[name,Object.fromEntries(Object.entries(v).map(([k,s])=>[k,{peakSampledPssKiB:s.peakSampledPssKiB,completeSamples:s.completeSamples,incompleteSamples:s.incompleteSamples}]))]));
      console.log(JSON.stringify(summary));await page.close();
    }catch(e){report.failure={round,arm,error:String(e),stack:e.stack,phases};writeFileSync(output,JSON.stringify(report,null,2));throw e;}
    finally{await browser.close();}
  }
}finally{server.close();}
