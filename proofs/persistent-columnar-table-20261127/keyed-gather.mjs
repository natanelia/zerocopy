// Proof-only read qualification. No production API or kernel changes.
import assert from 'node:assert/strict';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {Arena,SharedMap,getWorkerData,initWorker} from '../../dist/shared.js';
import {compileSchema} from './schema-runtime.mjs';

const definition={id:'number',kind:'number',active:'boolean',left:'number',bottom:'number',right:'number',top:'number',xy:'number[]',roadName:'string?',speedLimit:'number?',reviewed:'boolean',connections:'number[]?'};
const fields=Object.keys(definition), selection=['kind','active','left','bottom','right','top','roadName','speedLimit','reviewed'];
const schema=compileSchema(definition,undefined,{packedOccupancy:true,createArenas:()=>({index:new Arena(),list:new Arena()})});
const select=schema.compileScalarProjection(selection);
const projection=r=>r===undefined?undefined:Object.fromEntries(selection.map(k=>[k,r[k]]));
const checked=id=>{if(!Number.isSafeInteger(id))throw TypeError('invalid numeric identity');return id===0?0:id;};
const descriptors=selection.map(name=>({name,root:'f'+fields.indexOf(name),nullable:definition[name].endsWith('?')}));
function gather(root,ids,sorted=false,profile) {
  const start=profile?performance.now():0;
  const hits=[],out=new Array(ids.length).fill(undefined);
  const columns=root.columns;
  for(let j=0;j<ids.length;j++){
    const id=checked(ids[j]),slot=root.index.get(String(id));
    if(slot===undefined)continue;
    if(!schema.isLive(root,slot)||columns.f0.get(slot)!==id)throw Error('slot identity mismatch');
    hits.push({slot,j});
    out[j]={};
  }
  const looked=profile?performance.now():0;
  if(sorted)hits.sort((a,b)=>a.slot-b.slot||a.j-b.j);
  const ordered=profile?performance.now():0;
  for(const {name,root:column,nullable} of descriptors){
    const values=columns[column],present=nullable?columns[column+'p']:undefined;
    for(const {slot,j} of hits)out[j][name]=present&&!present.get(slot)?null:values.get(slot);
  }
  if(profile)Object.assign(profile,{lookupMs:looked-start,sortMs:ordered-looked,gatherMs:performance.now()-ordered,hits:hits.length});
  return out;
}
function adapter(mode){
  if(mode==='json')return {
    build:rows=>new SharedMap('object',0,undefined,new Arena()).setMany(rows.map(r=>[String(r.id),r])),
    edit:(s,b)=>{let next=b.remove.length?s.deleteMany(b.remove.map(String)):s;return b.upsert.length?next.setMany(b.upsert.map(([k,v])=>[String(k),v])):next;},
    wire:s=>getWorkerData({map:s}),attach:async(w,prev)=>(await initWorker(w,{previous:prev?{map:prev}:undefined})).map,
    get:(s,k)=>s.get(String(k)),project:(s,ids)=>ids.map(id=>{const v=s.getView(String(checked(id)));return v===undefined?undefined:Object.fromEntries(selection.map(f=>[f,v.get(f)]));})
  };
  if(mode==='native')return {
    build:rows=>new Map(rows.map(r=>[r.id,r])),
    edit:(s,b)=>{const next=new Map(s);for(const id of b.remove)next.delete(id);for(const [id,r] of b.upsert)next.set(id,r);return next;},
    wire:s=>s,attach:async w=>w,get:(s,k)=>s.get(k),project:(s,ids)=>ids.map(id=>projection(s.get(checked(id))))
  };
  return {build:schema.buildPacked,edit:(s,b)=>schema.edit(s,b,true,undefined,true),wire:s=>schema.wire(s),attach:schema.attach,
    get:(s,k)=>schema.get(s,k,undefined,true),
    project:mode==='gather'||mode==='sorted'?(s,ids)=>gather(s,ids,mode==='sorted'):(s,ids)=>ids.map(id=>select(s,checked(id)))};
}
function digest(n,get){
  const h=createHash('sha256');
  for(let i=0;i<n;i++){const r=get(i);h.update(JSON.stringify(r===undefined?null:fields.map(k=>r[k]))+'\n');}
  return h.digest('hex');
}
// Deterministic permutation; rotating queries consume successive slices (wrap only
// when required); clustered means consecutive source IDs, not spatial proximity.
function permutation(n,seed){
  const a=Array.from({length:n},(_,i)=>i);
  for(let i=n-1;i>0;i--){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const j=seed%(i+1);[a[i],a[j]]=[a[j],a[i]];}
  return a;
}
function requests(n,step,w){
  const p=permutation(n,12345+w*7919),out=[];
  for(const count of [1,8,32,128,1024]){
    for(const kind of ['rotating','repeated','clustered']){
      const offset=kind==='repeated'?0:step*count+w*113+count;
      const ids=Array.from({length:count},(_,j)=>j%61===60?-1-j:kind==='clustered'?(offset+j)%n:p[(offset+j)%n]);
      out.push({kind,count,ids});
    }
  }
  // Vary batch order per revision, same order across all arms.
  const shift=(step*7)%out.length;
  return out.slice(shift).concat(out.slice(0,shift));
}
function editPlan(oracle,step,n){
  const id=step===2?7:step*13,old=oracle.get(id);
  if(step===1)return {remove:[7],upsert:[[id,{...old,reviewed:true,speedLimit:30}]]};
  if(step===2)return {remove:[],upsert:[[7,{...oracle.get(8),id:7,roadName:'道路/🛣️',reviewed:true}]]};
  return {remove:[],upsert:[[id,{...old,active:!old.active,roadName:null}]]};
}
function apply(oracle,b){for(const id of b.remove)oracle.delete(id);for(const [id,r] of b.upsert)oracle.set(id,r);}
if(!isMainThread){
  const t=adapter(workerData.mode);let current,old;
  parentPort.on('message',async m=>{
    try{
      if(m.kind==='digest'){
        parentPort.postMessage({digest:digest(m.n,k=>t.get(m.old?old:current,k))});return;
      }
      if(m.kind==='attach'){
        const begin=performance.now();current=await t.attach(m.wire,current);
        if(m.step===0)old=current;
        parentPort.postMessage({attachMs:performance.now()-begin});return;
      }
      if(m.kind==='profile'){
        const profile={};gather(current,m.ids,workerData.mode==='sorted',profile);
        parentPort.postMessage({profile});return;
      }
      const start=performance.now(),values=t.project(m.old?old:current,m.ids),end=performance.now();
      parentPort.postMessage({values,serviceMs:end-start});
    }catch(e){parentPort.postMessage({error:String(e?.stack??e)});}
  });
}else{
  const args=process.argv.slice(2);
  if(args[0]==='selftest'){
    const rows=JSON.parse(readFileSync('road-input/roads-10000.json','utf8')).slice(0,70);
    const root=schema.buildPacked(rows),next=schema.edit(root,{remove:[7],upsert:[[8,{...rows[8],roadName:'道路/🛣️',speedLimit:25}]]},true,undefined,true);
    const reinsert=schema.edit(next,{remove:[],upsert:[[7,{...rows[7],roadName:null}]]},true,undefined,true);
    const packed=schema.repack(reinsert,true);
    for(const snapshot of [root,next,reinsert,packed,await schema.attach(structuredClone(schema.wire(root))),await schema.attach(structuredClone(schema.wire(packed)))]){
      const ids=[8,7,-1,63,8,0,69,7,1,32];
      const expected=ids.map(k=>select(snapshot,k));
      for(const sorted of [false,true]){
        const got=gather(snapshot,ids,sorted);assert.deepEqual(got,expected);
        assert.notEqual(got[0],got[4]);got[0].roadName='mutated';assert.deepEqual(got[4],expected[4]);
        assert.deepEqual(gather(snapshot,[],sorted),[]);
        assert.throws(()=>gather(snapshot,[1.2],sorted),TypeError);
        assert.throws(()=>gather(snapshot,['1'],sorted),TypeError);
      }
    }
    const bad={...root,index:root.index.set('8',9)};
    assert.throws(()=>gather(bad,[8]),/identity/);
    const deleted={...next,index:next.index.set('7',7)};
    assert.throws(()=>gather(deleted,[7]),/identity/);
    console.log('gather selftest verified old/current/repacked/attached roots, misses, duplicates, nullable fields, malformed index and IDs');
  }else if(args[0]==='trial'){
    const n=Number(args[1]),mode=args[2],round=Number(args[3]);
    const source=JSON.parse(readFileSync('road-input/roads-'+(n===1000?10000:n)+'.json','utf8')).slice(0,n);
    assert.equal(source.length,n);for(let i=0;i<n;i++)assert.equal(source[i].id,i);
    const oracle=new Map(source.map(r=>[r.id,r])),initial=new Map(oracle),t=adapter(mode);
    const start=performance.now();let root=t.build(source);const buildMs=performance.now()-start;
    const workers=Array.from({length:2},()=>new Worker(new URL(import.meta.url),{workerData:{mode}}));
    function ask(worker,message){
      return new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>done(Error('worker timeout')),60000);
        function done(error,value){clearTimeout(timer);worker.off('message',receive);worker.off('error',fail);worker.off('exit',exit);error?reject(error):resolve(value);}
        function receive(r){done(r.error?Error(r.error):null,r);}
        function fail(e){done(e);}
        function exit(code){done(Error('worker exit '+code));}
        worker.once('message',receive);worker.once('error',fail);worker.once('exit',exit);
        try{worker.postMessage(message);}catch(e){done(e);}
      });
    }
    const events=[],publications=[],profiles=[];let coldMs;
    const seen=workers.map(()=>new Set());
    let sampledRss=process.memoryUsage.rss();
    try{
      for(let step=0;step<4;step++){
        if(step){const b=editPlan(oracle,step,n);root=t.edit(root,b);apply(oracle,b);}
        const pub=performance.now(),wire=t.wire(root);
        const attached=await Promise.all(workers.map(w=>ask(w,{kind:'attach',wire,step})));
        publications.push({step,roundTripMs:performance.now()-pub,attachMs:attached.map(x=>x.attachMs)});
        const lists=workers.map((_,w)=>requests(n,step,w));
        for(let i=0;i<lists[0].length;i++){
          // Each reader independently checks a distinct ordered request list.
          const qs=lists.map(x=>x[i]);
          const coverage=qs.map((q,j)=>{let hits=0,previousHits=0;for(const k of q.ids){if(oracle.has(k)){hits++;if(seen[j].has(k))previousHits++;seen[j].add(k);}}return {hits,previousHits};});
          for(let repeat=0;repeat<2;repeat++){
            const begin=performance.now();
            const answers=await Promise.all(workers.map((w,j)=>ask(w,{kind:'query',ids:qs[j].ids})));
            const wallMs=performance.now()-begin;
            for(let j=0;j<answers.length;j++)assert.deepEqual(answers[j].values,qs[j].ids.map(k=>projection(oracle.get(k))));
            if(coldMs===undefined)coldMs=performance.now()-start;
            events.push({step,repeat,wallMs,readers:answers.map((x,j)=>({kind:qs[j].kind,count:qs[j].count,serviceMs:x.serviceMs,...coverage[j]}))});
            sampledRss=Math.max(sampledRss,process.memoryUsage.rss());
          }
        }
      }
      // Attribution is deliberately outside all primary timing.
      if(mode==='gather'||mode==='sorted'){
        for(const q of requests(n,4,0)){
          const {profile}=await ask(workers[0],{kind:'profile',ids:q.ids});profiles.push({kind:q.kind,count:q.count,...profile});
        }
      }
      const oldDigest=digest(n,k=>initial.get(k)),newDigest=digest(n,k=>oracle.get(k));
      assert.equal(digest(n,k=>t.get(root,k)),newDigest);
      for(const w of workers){
        assert.equal((await ask(w,{kind:'digest',old:true,n})).digest,oldDigest);
        assert.equal((await ask(w,{kind:'digest',old:false,n})).digest,newDigest);
        const ids=[7,13,39,0,-1,7];
        assert.deepEqual((await ask(w,{kind:'query',old:true,ids})).values,ids.map(k=>projection(initial.get(k))));
      }
      console.log(JSON.stringify({n,mode,round,buildMs,coldMs,events,publications,profiles,sampledRss,oldDigest,newDigest,verified:true}));
    }finally{await Promise.all(workers.map(w=>w.terminate()));}
  }else{
    const n=Number(args[0]);assert([1000,10000,100000].includes(n));
    const arms=['baseline','gather','sorted','json','native','aa'],order=[0,1,5,2,4,3];
    for(let round=0;round<6;round++)for(const index of order){
      const mode=arms[(index+round)%arms.length];
      const result=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'trial',String(n),mode,String(round)],{encoding:'utf8',maxBuffer:8*1024*1024,timeout:180000});
      if(result.stderr)process.stderr.write(result.stderr);
      if(result.stdout)process.stdout.write(result.stdout);
      if(result.error)throw result.error;
      assert.equal(result.status,0,'failed '+mode+' round '+round);
    }
  }
}
