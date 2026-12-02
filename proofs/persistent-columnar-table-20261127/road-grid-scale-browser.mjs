import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,sep} from 'node:path';
import {cpus} from 'node:os';
import {chromium,firefox} from 'playwright';
import {startTreeSampler} from './process-memory.mjs';
import {encodeRoads} from './road-binary-input.mjs';
import {createHash} from 'node:crypto';
// Real public road geometry; simulated editor commands, no renderer or HD topology.
const [output='phase-results.json',engine='chromium',size='100000',readerArg='4',experiment='crossover']=process.argv.slice(2),n=Number(size),readerCount=Number(readerArg);
assert([1000,10000,100000].includes(n));assert([1,2,4,8].includes(readerCount));
assert(['crossover','builder','dense','blockscan','resultwire','architecture','grouped-bounds','adaptive'].includes(experiment));
const builderScreen=experiment==='builder',blockScreen=experiment==='blockscan',wireScreen=experiment==='resultwire',architectureScreen=experiment==='architecture',groupedScreen=experiment==='grouped-bounds',adaptiveScreen=experiment==='adaptive',denseScreen=experiment==='dense'||blockScreen||wireScreen||architectureScreen||groupedScreen||adaptiveScreen;
const commandCount=denseScreen?88:84;
const launcher={chromium,firefox}[engine];assert(launcher);assert([1000,10000,100000].includes(n));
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
const report={engine,n,rounds:architectureScreen||groupedScreen||adaptiveScreen?6:4,commands:commandCount,readerCount,retention:3,additionalChurnCommands:48,batchSize:32,experiment,baselineHead:adaptiveScreen?'3c25151b5bfbe66d53b95a44d5f74acb191b868c':architectureScreen?'1747689349cc3d176948fd69b0c42acd842bc83f':groupedScreen?'6508e2a759923ded158389aa032e20bbf256c64a':wireScreen?'c344802941b696f3e064e0a4f2f14502df412801':blockScreen?'03942b53689428e2746184446d56454c4bb93ed8':denseScreen?'d7834cbd9e93b49aef02650e5a790df699919a55':builderScreen?'d7a82ededaf7e10c1b30a4d56ad389c040a498f8':'de0df6ceaeb6e44e116127caaff20a520b1b83df',candidateHead:process.env.GITHUB_SHA??null,queryWorkload:adaptiveScreen?'adaptive-selective':'unfiltered',cpu:cpus()[0]?.model,fixture:'2025 TIGER/Line Los Angeles County real centerlines; simulated editor replay',indexCell:256,diagnostic:adaptiveScreen?'same typed shared grid and binary road columns; fixed indexed-noinsert, fixed blockscan and adaptive upper-bound routing with independent A/A controls; kind counts plus conservative cell-membership bounds; six balanced rounds, four actual browser workers, 88 commands, full outputs and retained snapshots':groupedScreen?'same JSON ingress and typed shared grid; four separate scalar bounds versus one interleaved bounds root; baseline and grouped A/A; four actual readers, 88 commands, two full scans and retained snapshots; all owner, publication, index and reader phases charged':architectureScreen?'matched selective JSON direct scan and indexed no-insert, schema with JSON and binary ingestion plus bounded block scan; same typed shared grid, clone output, duplicate direct JSON and schema binary A/A; all owner and reader phases charged':wireScreen?'same bounded block validation and complete output tuples; structured clone vs owned numeric buffer transfer plus metadata clone and receiver reconstruction; A/A for each; all packing/unpacking charged':blockScreen?'same typed shared grid; broad direct column scan vs bounded block projection, no-insert control and column scan A/A; identical full tuples, revisions and viewport code':denseScreen?'same typed shared grid; cached index versus no-insert dense query and existing column scan, cached A/A; full result oracle; repeat full extent then return to local viewport':builderScreen?'same binary and storage; typed vs legacy owner-built shared grid, legacy shared A/A and worker-local control; owner and first reply charged; order/carryover balanced; browser app timers exclude harness pauses':'paired same binary delivery and storage; local grid vs owner-built shared grid; build charged to owner; A/A local control; cold phases summed',wire:{jsonBytes:fixture.byteLength,binaryBytes:producer.wire.byteLength,jsonSha256:hash(fixture),binarySha256:hash(producer.wire),producerParseMs:producer.parseMs,producerEncodeMs:producer.encodeMs},rows:[]};
const modes=adaptiveScreen?['schema-binary-shared-typed-seeded-dense-noinsert','schema-binary-shared-typed-seeded-dense-noinsert-control','schema-binary-shared-typed-seeded-dense-blockscan','schema-binary-shared-typed-seeded-dense-blockscan-control','schema-binary-shared-typed-seeded-dense-adaptive','schema-binary-shared-typed-seeded-dense-adaptive-control']:groupedScreen?['schema-json-shared-typed-seeded-dense-blockscan','schema-json-shared-typed-seeded-dense-blockscan-control','schema-json-shared-typed-seeded-dense-blockscan-grouped-bounds','schema-json-shared-typed-seeded-dense-blockscan-grouped-bounds-control']:architectureScreen?['json-shared-typed-seeded-dense-columnscan','json-shared-typed-seeded-dense-noinsert','schema-json-shared-typed-seeded-dense-blockscan','schema-binary-shared-typed-seeded-dense-blockscan','json-shared-typed-seeded-dense-columnscan-control','schema-binary-shared-typed-seeded-dense-blockscan-control']:wireScreen?['schema-binary-shared-typed-seeded-dense-blockscan','schema-binary-shared-typed-seeded-dense-blockscan-wire','schema-binary-shared-typed-seeded-dense-blockscan-control','schema-binary-shared-typed-seeded-dense-blockscan-wire-control']:blockScreen?['schema-binary-shared-typed-seeded-dense-columnscan','schema-binary-shared-typed-seeded-dense-blockscan','schema-binary-shared-typed-seeded-dense-noinsert','schema-binary-shared-typed-seeded-dense-columnscan-control']:denseScreen?['schema-binary-shared-typed-seeded-dense-cached','schema-binary-shared-typed-seeded-dense-noinsert','schema-binary-shared-typed-seeded-dense-columnscan','schema-binary-shared-typed-seeded-dense-cached-control']:builderScreen?['schema-binary-seeded','schema-binary-shared-seeded','schema-binary-shared-typed-seeded','schema-binary-shared-seeded-control']:['schema-binary-seeded','schema-binary-shared-seeded','schema-binary-seeded-control','schema-binary-shared-seeded-control'];
const forward=Array.from({length:4},(_,i)=>[0,1,2,3].map(j=>modes[(i+j)%4]));
const orders=adaptiveScreen?Array.from({length:6},(_,i)=>Array.from({length:6},(_,j)=>modes[(i+j)%6])):architectureScreen?Array.from({length:6},(_,i)=>[0,1,5,2,4,3].map(j=>modes[(i+j)%6])):groupedScreen?Array.from({length:6},(_,i)=>[0,1,2,3].map(j=>modes[(i+j)%4])):(builderScreen||denseScreen)?[[0,1,3,2],[1,2,0,3],[2,3,1,0],[3,0,2,1]].map(row=>row.map(i=>modes[i])):forward;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function install({dir,arm,n,readerCount,commandCount,replayCheck,adaptiveWorkload}){
  const {configureMemory}=await import('/dist/shared.js');
  const {build,buildRoadColumns,edit,payload,get,size,patchScalars,pointFields}=await import(dir+'/schema-lane-runtime.mjs');
  const {mixedMatches,validateMixed,bounds,equal,digest}=await import(dir+'/lane-fixture.mjs');
  const {packSpatialSeed}=await import(dir+'/editor-viewport-index.mjs');
  const {packSharedGrid,sharedGridBytes}=await import(dir+'/shared-viewport-grid.mjs');
  const {packTypedSharedGrid}=await import(dir+'/shared-grid-typed-builder.mjs');
  const {decodeRoads}=await import(dir+'/road-binary-input.mjs');
  const {adaptiveQueryFilters}=await import(dir+'/adaptive-query-route.mjs');
  const {unpackValidationRows}=await import(dir+'/validation-result-wire.mjs');
  if(!crossOriginIsolated)throw Error('not isolated');
  configureMemory({maximumBytes:512*1024*1024});
  const json=arm.startsWith('json-'),groupedBounds=arm.includes('-grouped-bounds-'),mode=json?'json-mixed-direct':groupedBounds?'schema-mixed-packed-column-bulk-direct-row-occupancy32-grouped-bounds-fieldwise-proof':'schema-mixed-packed-column-bulk-direct-row-occupancy32-fieldwise-proof';
  const inputStarted=performance.now();
  const binary=arm.startsWith('schema-binary-'),sharedIndex=arm.includes('-shared-'),denseScreen=arm.includes('-dense-'),adaptiveScreen=adaptiveWorkload===true;
  const denseStrategy=arm.includes('-dense-adaptive')?'adaptive':arm.includes('-dense-blockscan')?'blockscan':arm.includes('-dense-noinsert')?'noinsert':arm.includes('-dense-columnscan')?'columnscan':'cached';
  const denseWire=arm.includes('-dense-blockscan-wire');
  const fullStep=i=>denseScreen?i===84||i===86:i===commandCount;
  const response=await fetch(binary?'/road-fixture.bin':'/road-fixture.json');if(!response.ok)throw Error('road input unavailable');
  const raw=binary?await response.arrayBuffer():await response.text(),received=performance.now();
  let initial,packed,parsed;
  if(binary){packed=decodeRoads(raw,n);parsed=performance.now();}
  else{
    initial=JSON.parse(raw);parsed=performance.now();
    if(initial.length!==n)throw Error('fixture size');
    for(let i=0;i<n;i++){const r=initial[i];if(r.id!==i||!validateMixed(r)[3]||r.speedLimit!==null||r.connections!==null||r.reviewed!==false)throw Error('fixture row '+i);}
  }
  const inputMetrics={fetchMs:received-inputStarted,parseOrDecodeMs:parsed-received,validateMs:binary?null:performance.now()-parsed,decodeIncludesValidation:binary};
  const inputRow=i=>binary?packed.rowAt(i):initial[i];
  const observations=[],events=[],replayMessages=[];
  const extent={left:Infinity,bottom:Infinity,right:-Infinity,top:-Infinity};
  for(let i=0;i<n;i++){
    if(binary){const c=packed.columns;extent.left=Math.min(extent.left,c.left.values[i]);extent.bottom=Math.min(extent.bottom,c.bottom.values[i]);extent.right=Math.max(extent.right,c.right.values[i]);extent.top=Math.max(extent.top,c.top.values[i]);}
    else{const r=initial[i];extent.left=Math.min(extent.left,r.left);extent.bottom=Math.min(extent.bottom,r.bottom);extent.right=Math.max(extent.right,r.right);extent.top=Math.max(extent.top,r.top);}
  }
  for(const k of ['left','bottom'])extent[k]-=1000;
  for(const k of ['right','top'])extent[k]+=1000;
  const inputPreparationMs=performance.now()-inputStarted;
  let owner,workers=[],revision=-1,buildMs,firstMs,firstReaders,firstQuerySignature,initialUsed,finalUsed,state={},seedMs=0,seedBytes=0;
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
    const area=c.id??c.target,anchor=inputRow(area),x=anchor.xy[0]+(c.pan?125:0),y=anchor.xy[1];
    if(fullStep(step))return workers.map((_,w)=>adaptiveQueryFilters({...extent,kind:(anchor.kind+w)%4},w,adaptiveScreen));
    if(step===72)return workers.map((_,w)=>adaptiveQueryFilters({left:x-5000,bottom:y-5000,right:x+5000,top:y+5000,kind:(anchor.kind+w)%4},w,adaptiveScreen));
    const needsScan=c.type!=='select'&&c.type!=='metadata'&&c.type!=='reject';
    return workers.map((_,w)=>needsScan?adaptiveQueryFilters({left:x-200,bottom:y-200,right:x+200,top:y+200,kind:(anchor.kind+w)%4},w,adaptiveScreen):null);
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
    const routeStep=fullStep(i)||(adaptiveScreen&&(i===0||i===72));
    const messages=workers.map((_,j)=>({mode,step:i,revision,wire,query:qs[j],ids:ids[j],geometryId,hold,indexed:true,indexCell:256,spatialSeed,sharedGrid,...(denseScreen&&routeStep?{denseStrategy,...(adaptiveScreen?{adaptiveThreshold:Math.max(256,Math.ceil(n*0.02))}:{}),...(denseWire?{denseWire:true}:{})}:{}),changedIds:[...new Set([...c.remove,...c.upsert.map(([id])=>id)])]}));
    if(replayCheck)replayMessages.push(messages[0]);
    const replies=await Promise.all(workers.map((w,j)=>ask(w,messages[j])));
    const answered=performance.now();
    const ownerRows=c.upsert.map(([id])=>get(mode,owner,id));
    for(const id of c.remove)if(get(mode,owner,id)!==undefined)throw Error('owner delete failed');
    observations.push({i,c,qs,ids,geometryId,hold,revision,replies,ownerRows,ownerSize:size(mode,owner)});
    if(i===0){firstMs=answered-started;firstQuerySignature=qs.map(q=>q?{kind:q.kind,reviewedOnly:q.reviewedOnly,minimumSpeed:q.minimumSpeed}:null);initialUsed=finalUsed;firstReaders=replies.map(({answer:a,timing})=>({...timing,attachProfile:a.attachProfile,attachMs:a.attachMs,indexMs:a.indexMs,pointMs:a.pointMs,scanMs:a.scanMs,serviceMs:a.serviceMs,indexRows:a.indexRows,indexCells:a.indexCells,loaded:a.loaded,hits:a.hits,queryProfile:a.queryProfile??null}));}
    else events.push({step:i,command:c.type,queryClass:fullStep(i)?'full-extent':i===72?'wide':qs[0]?'viewport':'none',querySignature:qs.map(q=>q?{kind:q.kind,reviewedOnly:q.reviewedOnly,minimumSpeed:q.minimumSpeed}:null),changedRows:c.remove.length+c.upsert.length,revision,changed,prepareMs:prepared-started,writeMs:written-prepared,payloadMs:published-written,replyMs:answered-published,totalMs:answered-started,used:finalUsed,
      readers:replies.map(({answer:a,timing})=>({...timing,attachProfile:a.attachProfile,attachMs:a.attachMs,indexMs:a.indexMs,pointMs:a.pointMs,scanMs:a.scanMs,serviceMs:a.serviceMs,indexRows:a.indexRows,indexCells:a.indexCells,cacheSize:a.cacheSize,shadowSize:a.shadowSize,overlayRows:a.overlayRows,loaded:a.loaded,hits:a.hits,queryProfile:a.queryProfile??null}))});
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
    async edits(){for(let i=1;i<=commandCount;i++)await step(i);},
    async verify(){
      // Independent exact pinned JSON oracle, loaded only after measured phases in binary arm.
      const reference=binary?await (await fetch('/road-fixture.json')).json():initial;
      if(reference.length!==n)throw Error('oracle length');
      const expected=new Map(reference.map(r=>[r.id,r])),s={},history=[],hashes=[],dead=new Set();
      if(binary){equal(await digest(n,i=>packed.rowAt(i)),await digest(n,i=>reference[i]),'binary source');}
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
          equal(a.points,o.ids[j].map(id=>project(expected.get(id))),'metadata');
          equal(a.selected,o.geometryId===null?null:expected.get(o.geometryId),'selected geometry');
          equal(a.visible,o.qs[j]?[...expected.values()].filter(r=>mixedMatches(r,o.qs[j])).map(validateMixed).sort((a,b)=>a[0]-b[0]):null,'viewport');
          if(a.visible?.length){visibleRows+=a.visible.length;nonemptyQueries++;}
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
            for(const k of ['step','revision','points','selected','visible','size','indexRows'])equal(a[k],expected[k],'late replay '+i+' '+k);
          }
          const {answer:a}=await ask(w,{mode,verify:true,history});equal(a.digests,hashes,'late replay retained roots');
          late={elapsedMs:performance.now()-t,replayed:replayMessages.length,verifiedSnapshots:hashes.length,rejectedMismatches:2};
        }finally{w.terminate();}
      }
      if(nonemptyQueries===0)throw Error('no actionable viewport results');
      return {arm,n,inputMetrics,inputPreparationMs,coldWorkMs,appColdMs:inputPreparationMs+coldWorkMs,workerCreateMs,ownerBuildWindow,gridBuildMs,buildMs,seedMs,seedBytes,firstMs,firstQuerySignature,firstReaders,initialUsed,finalUsed,events,visibleRows,nonemptyQueries,verified:true,verifiedSnapshots:3*readerCount,late};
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
      await phase('fixture',()=>page.evaluate(install,{dir,arm,n,readerCount,commandCount,replayCheck:round===0,adaptiveWorkload:adaptiveScreen}));
      await phase('cold',()=>page.evaluate(()=>globalThis.phaseTrial.cold()));
      await phase('edits',()=>page.evaluate(()=>globalThis.phaseTrial.edits()));
      const result=await phase('verification',()=>page.evaluate(()=>globalThis.phaseTrial.verify()));
      assert.equal(result.verified,true);assert.equal(result.verifiedSnapshots,3*readerCount);assert.equal(result.events.length,commandCount);if(round===0){assert.equal(result.late.rejectedMismatches,2);assert.equal(result.late.verifiedSnapshots,3);}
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
