// Proof-only end-to-end structured inventory replay, not a production API.
// Run each trial in a fresh process; two actual workers, full ordered oracles.
import assert from 'node:assert/strict';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {PerformanceObserver} from 'node:perf_hooks';
import {fileURLToPath} from 'node:url';
import {Arena,SharedMap,getWorkerData,initWorker} from '../../dist/shared.js';
import {compileSchema} from './schema-runtime.mjs';
import {compileSnapshotBoundary} from './schema-snapshot-boundary.mjs';
const pinnedCompiler = ['packed-baseline','packed-aa'].includes(isMainThread ? process.argv[4] : workerData.arm)
  ? (await import('./schema-boundary-pinned.mjs')).compileSnapshotBoundary : undefined;

const definition={id:'string',quantity:'number',price:'number',active:'boolean',zone:'number',note:'string?',samples:'number[]?'};
const fields=Object.keys(definition),projection=['quantity','price','active','zone','note'];
const allocate=()=>({index:new Arena(),list:new Arena()});
const key=i=>(i%19===0?'貨物/📦/':'sku/')+((Math.imul(i+1,2654435761)>>>0).toString(36))+'/'+i;
const labels=['','école','倉庫/北','fragile','📦','A\0B'];
function row(i){
  return {id:key(i),quantity:(i*71)%1009,price:((i*113)%100003)/100,active:i%7!==0,zone:i%47,
    note:i%13===0?null:labels[i%labels.length]+(i%3===0?'':String(i%128)),
    samples:i%11===0?null:Array.from({length:i%67===0?128:i%17},(_,j)=>((i*19+j*13)%10001)/10)};
}
const projected=r=>r===undefined?undefined:Object.fromEntries(projection.map(f=>[f,r[f]]));
function digest(n,get){
  const hash=createHash('sha256');
  for(let i=0;i<n;i++){const r=get(key(i));hash.update(JSON.stringify(r===undefined?null:fields.map(f=>r[f]))+'\n');}
  return hash.digest('hex');
}
function adapter(arm){
  if(arm.startsWith('json')){
    return {
      build:rows=>new SharedMap('object',0,undefined,new Arena()).setMany(rows.map(r=>[r.id,r])),
      edit:(s,b)=>{let r=b.remove.length?s.deleteMany(b.remove):s;return b.upsert.length?r.setMany(b.upsert):r;},
      get:(s,k)=>s.get(k),project:(s,k)=>{const v=s.getView(k);return v===undefined?undefined:Object.fromEntries(projection.map(f=>[f,v.get(f)]));},
      size:s=>s.size,wire:(s,copy)=>getWorkerData({map:s},{copy}),
      attach:async(w,previous)=>(await initWorker(w,{previous:previous===undefined?undefined:{map:previous}})).map,
    };
  }
  if(['boundary','packed','packed-baseline','packed-aa','dense'].includes(arm)){
    const compile=arm==='packed-baseline'||arm==='packed-aa'?pinnedCompiler:compileSnapshotBoundary;
    assert(compile);
    const t=compile(definition,{createArenas:allocate,packedFlags:arm!=='boundary',denseBuild:arm==='dense'}),select=t.project(projection);
    return {build:t.build,edit:t.edit,get:t.get,project:select,size:t.size,wire:(s,copy)=>t.wire(s,{copy}),attach:t.attach,
      readOnly:s=>assert.throws(()=>t.edit(s,{remove:[],upsert:[]}),/read-only/)};
  }
  if(arm!=='raw')throw Error('unknown arm '+arm);
  const t=compileSchema(definition,undefined,{packedOccupancy:true,createArenas:allocate}),select=t.compileScalarProjection(projection);
  return {build:r=>t.buildPacked(r),edit:(s,b)=>t.edit(s,b,true,undefined,true),get:(s,k)=>t.get(s,k,undefined,true),
    project:select,size:t.size,wire:(s,copy)=>t.wire(s,{copy}),attach:t.attach};
}
function queries(n,step,w){
  const ids=Array.from({length:step===0?128:1024},(_,j)=>j%61===0?'missing/'+j:key((Math.imul(step*17+w*73+j+1,8191)>>>0)%n));
  const full=Array.from({length:step===0?16:64},(_,j)=>j%29===0?'missing/full':key((Math.imul(step*113+w*31+j+1,65537)>>>0)%n));
  return {ids,full};
}
function plan(n){
  const rows=Array.from({length:n},(_,i)=>row(i)),oracle=new Map(rows.map(r=>[r.id,r]));
  const held=new Map(oracle),trace=[];
  function add(remove,upsert){
    for(const k of remove)assert(oracle.delete(k));
    for(const [k,r] of upsert)oracle.set(k,r);
    trace.push({batch:{remove,upsert},expected:[0,1].map(w=>answer(oracle,queries(n,trace.length+1,w)))});
  }
  const change=(count,step,arrays=false)=>Array.from({length:count},(_,j)=>{
    const k=key((step*197+j*97)%n),old=oracle.get(k);
    assert(old);
    return [k,{...old,quantity:old.quantity+step,active:!old.active,note:step%2?'更新/'+step:old.note,
      samples:arrays?[step,j,j+1,0]:old.samples}];
  });
  // Distinct indices in each batch for the two fixed sizes (97 coprime to 10k/100k).
  add([],change(1,1));add([],change(32,2));add([],change(Math.floor(n/100),3,true));
  const removed=Array.from({length:32},(_,j)=>key((j*101+711)%n)),saved=removed.map(k=>[k,oracle.get(k)]);
  add(removed,[]);add([],saved);add([],change(32,6,true));add([],change(1,7));add([],change(128,8));
  return {rows,trace,first:[0,1].map(w=>answer(held,queries(n,0,w))),oldDigest:digest(n,k=>held.get(k)),finalDigest:digest(n,k=>oracle.get(k))};
}
function answer(oracle,q){return {size:oracle.size,points:q.ids.map(k=>projected(oracle.get(k))),full:q.full.map(k=>oracle.get(k))};}
function payloadStats(w){
  const p=w.data??w;
  return {used:p.arenas.reduce((n,a)=>n+a.used,0),arenas:p.arenas.length,
    copyBytes:p.arenas.reduce((n,a)=>n+(a.copy?.byteLength??0),0)};
}
if(!isMainThread){
  const t=adapter(workerData.arm);let current,old,sequence=-1;
  parentPort.on('message',async m=>{
    try{
      if(m.verify){
        assert(old&&current);t.readOnly?.(current);
        parentPort.postMessage({verify:true,old:digest(workerData.n,k=>t.get(old,k)),current:digest(workerData.n,k=>t.get(current,k))});return;
      }
      assert.equal(m.step,sequence+1);
      const start=performance.now();current=await t.attach(m.wire,current);const attached=performance.now();
      if(m.step===0)old=current;
      const points=m.ids.map(k=>t.project(current,k)),pointEnd=performance.now(),full=m.full.map(k=>t.get(current,k));
      sequence=m.step;
      parentPort.postMessage({step:sequence,size:t.size(current),points,full,attachMs:attached-start,pointMs:pointEnd-attached,fullMs:performance.now()-pointEnd});
    }catch(e){parentPort.postMessage({error:String(e?.stack??e)});}
  });
}else{
  const args=process.argv.slice(2);
  async function trial(n,arm,copy,diagnostic){
    const data=plan(n),t=adapter(arm),workers=[],rss=[];
    const gcEntries=[];
    const collect=entries=>{for(const e of entries)gcEntries.push({start:e.startTime,duration:e.duration,kind:e.detail?.kind,flags:e.detail?.flags});};
    const observer=diagnostic?new PerformanceObserver(list=>collect(list.getEntries())):undefined;
    if(observer){assert.equal(typeof global.gc,'function');observer.observe({entryTypes:['gc']});}
    const settle=async()=>{const start=performance.now();global.gc();await new Promise(resolve=>setImmediate(resolve));return performance.now()-start;};
    const sample=()=>rss.push(process.memoryUsage().rss);
    function request(w,msg){
      return new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>{clean();reject(Error('worker request timeout'));},90000);
        const clean=()=>{clearTimeout(timer);w.off('message',ok);w.off('error',bad);w.off('exit',exit);};
        const bad=e=>{clean();reject(e);},exit=c=>bad(Error('worker exited '+c)),ok=r=>{clean();r.error?reject(Error(r.error)):resolve(r);};
        w.once('message',ok);w.once('error',bad);w.once('exit',exit);
        try{w.postMessage(msg);}catch(e){bad(e);}
      });
    }
    async function publish(s,step,expected){
      const start=performance.now(),wire=t.wire(s,copy),packed=performance.now();
      const replies=await Promise.all(workers.map((w,j)=>request(w,{step,wire,...queries(n,step,j)})));
      const end=performance.now(),stats=payloadStats(wire);
      for(let j=0;j<2;j++){
        const a=replies[j];assert.equal(a.step,step);assert.deepEqual({size:a.size,points:a.points,full:a.full},expected[j]);
      }
      sample();
      return {step,wireMs:packed-start,roundTripMs:end-packed,totalMs:end-start,...stats,
        readers:replies.map(({attachMs,pointMs,fullMs})=>({attachMs,pointMs,fullMs}))};
    }
    try{
      sample();const start=performance.now(),old=t.build(data.rows),built=performance.now();
      for(let j=0;j<2;j++)workers.push(new Worker(new URL(import.meta.url),{workerData:{arm,n}}));
      const spawned=performance.now(),first=await publish(old,0,data.first),appColdMs=(spawned-start)+first.totalMs;
      const heapBeforeEdits=diagnostic?process.memoryUsage():undefined;
      const settleMs=diagnostic==='settled'?await settle():0;
      const heapAfterSettle=diagnostic?process.memoryUsage():undefined;
      let current=old;const edits=[];
      for(const [i,item] of data.trace.entries()){
        const profile=diagnostic?{preserveBulk:true}:undefined;
        const before=diagnostic?process.memoryUsage():undefined;
        const a=performance.now();current=t.edit(current,item.batch,profile);const writeEnd=performance.now(),writeMs=writeEnd-a;
        const after=diagnostic?process.memoryUsage():undefined;
        const result=await publish(current,i+1,item.expected);edits.push({...result,writeMs,commandMs:writeMs+result.totalMs,...(diagnostic?{writeStart:a,writeEnd,profile,heapBefore:before,heapAfter:after}:{})});
      }
      const measuredRss=Math.max(...rss);
      if(observer){await new Promise(resolve=>setImmediate(resolve));await new Promise(resolve=>setImmediate(resolve));collect(observer.takeRecords());observer.disconnect();}
      // Full root verification is deliberately outside the measured path.
      const checks=await Promise.all(workers.map(w=>request(w,{verify:true})));
      for(const c of checks)assert.deepEqual(c,{verify:true,old:data.oldDigest,current:data.finalDigest});
      assert.equal(digest(n,k=>t.get(old,k)),data.oldDigest);assert.equal(digest(n,k=>t.get(current,k)),data.finalDigest);
      return {arm,n,transport:copy?'copy':'shared',runtime:process.versions.bun?'bun '+process.versions.bun:'node '+process.versions.node,
        buildMs:built-start,spawnMs:spawned-built,appColdMs,first,edits,sampledRssBytes:measuredRss,rssSamples:rss,
        verified:true,fullRootChecks:6,...(diagnostic?{diagnostic,settleMs,heapBeforeEdits,heapAfterSettle,gcEntries,buildStart:start,buildEnd:built}:{})};
    }finally{observer?.disconnect();await Promise.all(workers.map(w=>w.terminate()));}
  }
  if(args[0]==='trial'){
    const n=Number(args[1]),arm=args[2],copy=args[3]==='copy';
    assert([10000,100000].includes(n));console.log(JSON.stringify(await trial(n,arm,copy,args[4])));
  }else{
    const n=Number(args[0]),transport=args[1];assert([10000,100000].includes(n));assert(['shared','copy'].includes(transport));
    if(args[2]==='gc-attribution'){
      assert.equal(n,100000);assert.equal(transport,'shared');assert(!process.versions.bun);
      const cells=[['packed-baseline','immediate'],['dense','immediate'],['packed-aa','immediate'],['packed-baseline','settled'],['dense','settled'],['packed-aa','settled']];
      for(let round=0;round<6;round++)for(let i=0;i<cells.length;i++){
        const [arm,mode]=cells[(i+round)%cells.length];
        const r=spawnSync(process.execPath,['--expose-gc',fileURLToPath(import.meta.url),'trial',String(n),arm,transport,mode],{encoding:'utf8',timeout:240000,maxBuffer:4*1024*1024});
        if(r.error)throw r.error;if(r.status!==0)throw Error(arm+' '+mode+' trial failed '+r.status+'\n'+r.stdout+'\n'+r.stderr);
        const result=JSON.parse(r.stdout.trim());assert.equal(result.arm,arm);assert.equal(result.diagnostic,mode);assert.equal(result.verified,true);assert.equal(result.edits[2].profile.path,'sparse-plan');
        console.log(JSON.stringify({...result,round}));
      }
    }else{
      const denseProof=args[2]==='dense-ingress';
      const arms=denseProof?['packed-baseline','dense','packed-aa','json']:['json','boundary','packed','json-control'];
      const orders=[[0,1,3,2],[1,2,0,3],[2,3,1,0],[3,0,2,1]];
      for(let round=0;round<(denseProof?8:4);round++)for(const k of orders[round%4]){
        const arm=arms[k],r=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'trial',String(n),arm,transport],{encoding:'utf8',timeout:240000,maxBuffer:4*1024*1024});
        if(r.error)throw r.error;
        if(r.status!==0)throw Error(arm+' trial failed '+r.status+'\n'+r.stdout+'\n'+r.stderr);
        const result=JSON.parse(r.stdout.trim());assert.equal(result.arm,arm);assert.equal(result.verified,true);
        console.log(JSON.stringify({...result,round}));
      }
    }
  }
}
