import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,sep} from 'node:path';
import {cpus} from 'node:os';
import {chromium,firefox} from 'playwright';
import {startTreeSampler} from './process-memory.mjs';
// Synthetic editor commands adapted from pinned #99; storage/reader qualification, no renderer.
const [output='phase-results.json',engine='chromium',size='100000']=process.argv.slice(2),n=Number(size);
const launcher={chromium,firefox}[engine];assert(launcher);assert([10000,100000].includes(n));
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
const report={engine,n,rounds:6,commands:36,retention:3,cpu:cpus()[0]?.model,diagnostic:'instrumented indexed replay; attribution only, not speedup proof',rows:[]};
const modes=['schema-indexed','json-indexed','json-indexed-control'];
const forward=Array.from({length:3},(_,i)=>modes.map((_,j)=>modes[(i+j)%3]));
const orders=forward.flatMap(o=>[o,[...o].reverse()]);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function install({dir,arm,n}){
  const {configureMemory}=await import('/dist/shared.js');
  const {build,edit,payload,get,size,patchScalars,pointFields}=await import(dir+'/schema-lane-runtime.mjs');
  const {mixedLane,mixedMatches,validateMixed,bounds,equal,digest}=await import(dir+'/lane-fixture.mjs');
  if(!crossOriginIsolated)throw Error('not isolated');
  configureMemory({maximumBytes:512*1024*1024});
  const json=arm.startsWith('json-'),mode=json?'json-mixed-direct':'schema-mixed-packed-column-bulk-direct-row-occupancy32-fieldwise-proof';
  const initial=Array.from({length:n},(_,i)=>mixedLane(i));
  const observations=[],events=[];
  let owner,workers=[],revision=-1,buildMs,firstMs,firstReaders,initialUsed,finalUsed,state={},previousDescriptors;
  function ask(w,m){
    return new Promise((resolve,reject)=>{
      const sent=performance.now();let postMs;
      const timer=setTimeout(()=>done(Error('reader timeout')),90000);
      function onmessage(e){const roundTripMs=performance.now()-sent;done(e.data.error?Error(e.data.error):null,{answer:e.data,timing:{postMs,roundTripMs,nonServiceMs:e.data.serviceMs===undefined?null:roundTripMs-e.data.serviceMs}});}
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
    const cycle=Math.floor((step-1)/12),k=(step-1)%12;
    const id=Math.floor((n-64)*cycle/3/64)*64+5,newId=n+cycle;
    let type,remove=[],upsert=[],target=id,pan=k>=2&&k<=7?1:0;
    const move=(r,xy)=>({...r,xy,...bounds(xy)});
    switch(k){
      case 0:type='select';break;
      case 1:{
        type='drag';const r=lookup(id);s.original=r;const xy=r.xy.slice();xy[0]+=32;upsert=[[id,move(r,xy)]];break;
      }
      case 2:type='pan';break;
      case 3:{
        type='insert-vertex';const r=lookup(id),xy=r.xy.slice();xy.splice(2,0,(xy[0]+xy[2])/2,(xy[1]+xy[3])/2);upsert=[[id,move(r,xy)]];break;
      }
      case 4:type='delete';s.deleted=lookup(id);remove=[id];break;
      case 5:type='undo-delete';upsert=[[id,s.deleted]];break;
      case 6:type='reject';break;
      case 7:{
        type='insert-lane';const r=lookup(id),fresh=mixedLane(newId),dx=r.left-fresh.left,dy=r.bottom-fresh.bottom;target=newId;
        upsert=[[newId,move(fresh,fresh.xy.map((v,j)=>v+(j%2?dy:dx)))]];break;
      }
      case 8:type='undo-insert';target=newId;remove=[newId];break;
      case 9:type='metadata';{const r=lookup(id);upsert=[[id,{...r,reviewed:!r.reviewed}]];}break;
      case 10:type='restore';upsert=[[id,s.original]];break;
      case 11:type='pan';break;
    }
    return {type,remove,upsert,target,pan,id};
  }
  function queries(c){
    const area=c.id??c.target,x=c.pan?37:-3,y=Math.floor(area/64)*12;
    const needsScan=c.type!=='select'&&c.type!=='metadata'&&c.type!=='reject';
    return workers.map((_,w)=>needsScan?{left:x,bottom:y-3,right:x+37,top:y+17,kind:(area+w)%4,reviewedOnly:false,minimumSpeed:0}:null);
  }
  async function step(i){
    const started=performance.now();
    const c=command(i,id=>get(mode,owner,id),state);
    const prepared=performance.now(),changed=c.remove.length+c.upsert.length>0;
    const editProfile=changed&&!json?{preserveBulk:true}:null;
    if(changed){
      if(c.type==='metadata'&&!json){editProfile.path='scalar';owner=patchScalars(mode,owner,c.upsert.map(([id,r])=>[id,{reviewed:r.reviewed}]));}
      else owner=edit(mode,owner,c,editProfile);
    }
    const written=performance.now();
    let wire;
    if(i===0||changed){const p=payload(mode,owner);wire=p.wire;finalUsed=p.memory.used;revision++;}
    const published=performance.now(),qs=queries(c),hold=[0,5,36].includes(i);
    const ids=workers.map((_,w)=>[c.target,c.id??c.target,n+3,...Array.from({length:8},(_,j)=>(c.target+w*17+j*7)%n)]);
    const geometryId=['select','drag','insert-vertex','undo-delete','insert-lane','restore'].includes(c.type)?c.target:null;
    const replies=await Promise.all(workers.map((w,j)=>ask(w,{mode,step:i,revision,wire,query:qs[j],ids:ids[j],geometryId,hold,indexed:true,diagnostic:true,changedIds:[...new Set([...c.remove,...c.upsert.map(([id])=>id)])]})));
    const answered=performance.now();
    let descriptorCounts=null;
    if(wire){
      const next=Object.fromEntries(Object.entries(wire.data.structures).map(([name,d])=>[name,JSON.stringify(d)]));
      descriptorCounts={total:Object.keys(next).length,changed:Object.keys(next).filter(name=>next[name]!==previousDescriptors?.[name]).length,arenas:wire.data.arenas.length};
      previousDescriptors=next;
    }
    const ownerRows=c.upsert.map(([id])=>get(mode,owner,id));
    for(const id of c.remove)if(get(mode,owner,id)!==undefined)throw Error('owner delete failed');
    observations.push({i,c,qs,ids,geometryId,hold,revision,replies,ownerRows,ownerSize:size(mode,owner)});
    if(i===0){firstMs=answered-started;initialUsed=finalUsed;firstReaders=replies.map(({answer:a,timing})=>({...timing,attachProfile:a.attachProfile,attachMs:a.attachMs,indexMs:a.indexMs,pointMs:a.pointMs,scanMs:a.scanMs,serviceMs:a.serviceMs,indexRows:a.indexRows,indexCells:a.indexCells,loaded:a.loaded,hits:a.hits}));}
    else events.push({step:i,command:c.type,revision,changed,editProfile,descriptorCounts,prepareMs:prepared-started,writeMs:written-prepared,payloadMs:published-written,replyMs:answered-published,totalMs:answered-started,used:finalUsed,
      readers:replies.map(({answer:a,timing})=>({...timing,attachProfile:a.attachProfile,attachMs:a.attachMs,indexMs:a.indexMs,pointMs:a.pointMs,scanMs:a.scanMs,serviceMs:a.serviceMs,indexRows:a.indexRows,indexCells:a.indexCells,cacheSize:a.cacheSize,loaded:a.loaded,hits:a.hits}))});
  }
  globalThis.phaseTrial={
    async cold(){const t=performance.now();owner=build(mode,initial);buildMs=performance.now()-t;
      workers=Array.from({length:4},()=>new Worker(dir+'/editor-command-worker.mjs',{type:'module'}));await step(0);},
    async edits(){for(let i=1;i<=36;i++)await step(i);},
    async verify(){
      const expected=new Map(initial.map(r=>[r.id,r])),s={},history=[],hashes=[],dead=new Set();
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
        }
        if(o.hold){const ids=[...expected.keys()].sort((a,b)=>a-b);history.push({step:o.i,ids,missing:[...dead]});hashes.push([o.i,await digest(ids.length,i=>expected.get(ids[i]))]);}
      }
      for(const {answer:a} of await Promise.all(workers.map(w=>ask(w,{mode,verify:true,history}))))equal(a.digests,hashes,'retained snapshots');
      equal(expected.size,n,'restored size');
      const ids=[...expected.keys()].sort((a,b)=>a-b);
      equal(await digest(ids.length,i=>get(mode,owner,ids[i])),hashes.at(-1)[1],'final owner');
      equal(hashes[0][1],hashes.at(-1)[1],'restored content');
      return {arm,n,buildMs,firstMs,firstReaders,initialUsed,finalUsed,events,verified:true,verifiedSnapshots:12};
    },
    release(){for(const w of workers)w.terminate();workers=[];observations.length=0;return {ownerRetained:!!owner};}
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
      assert.equal(result.verified,true);assert.equal(result.verifiedSnapshots,12);assert.equal(result.events.length,36);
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
