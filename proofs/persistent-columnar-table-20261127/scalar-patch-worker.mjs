// Proof only: same metadata operations, immutable publications, two real readers.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {fileURLToPath} from 'node:url';
import {writeFileSync} from 'node:fs';
import {SharedMap,configureMemory,resetMap,resetSharedList,getWorkerData,initWorker} from '../../dist/shared.js';
import {compileSchema} from './schema-runtime.mjs';
import {mixedLane,key,digest} from './lane-fixture.mjs';
const definition={id:'number',kind:'number',active:'boolean',left:'number',bottom:'number',right:'number',top:'number',xy:'number[]',roadName:'string?',speedLimit:'number?',reviewed:'boolean',connections:'number[]?'};
const table=compileSchema(definition,key,{packedOccupancy:true});
const get=(json,s,id)=>json?s.map.get(key(id)):table.get(s,id,undefined,true);
if(!isMainThread){
  const {json,n}=workerData;let latest,held=new Map(),revision=-1;
  parentPort.on('message',async m=>{
    try{
      if(m.op==='read'){
        assert.equal(m.rev,revision+1);revision=m.rev;
        latest=json?await initWorker(m.wire,{previous:latest}):await table.attach(m.wire,latest);
        if([0,12,24].includes(revision))held.set(revision,latest);
        parentPort.postMessage({rev:revision,rows:m.ids.map(id=>get(json,latest,id))});
      }else{
        const hashes={};
        for(const [rev,s] of held)hashes[rev]=await digest(n,id=>get(json,s,id));
        parentPort.postMessage({hashes});
      }
    }catch(e){parentPort.postMessage({error:String(e.stack??e)});}
  });
}else{
  const self=fileURLToPath(import.meta.url);
  function ask(w,m){return new Promise((resolve,reject)=>{
    const onMessage=x=>{cleanup();x.error?reject(Error(x.error)):resolve(x);};
    const onError=e=>{cleanup();reject(e);};
    const onExit=c=>{cleanup();reject(Error('worker exit '+c));};
    const cleanup=()=>{w.off('message',onMessage);w.off('error',onError);w.off('exit',onExit);};
    w.once('message',onMessage);w.once('error',onError);w.once('exit',onExit);w.postMessage(m);
  });}
  async function trial(n,mode){
    assert.ok([12500,100000].includes(n));assert.ok(['schema','patch','json','schema-control'].includes(mode));
    configureMemory({maximumBytes:512*1024*1024});resetMap();resetSharedList();
    const json=mode==='json',partial=mode==='patch',initial=Array.from({length:n},(_,i)=>mixedLane(i));
    let owner=json?{map:new SharedMap('object').setMany(initial.map(r=>[key(r.id),r]))}:table.buildPacked(initial);
    const wire=()=>json?getWorkerData(owner,{copy:false}):table.wire(owner);
    const usage=()=> (json?wire().arenas:table.arenaUsage(owner)).reduce((s,a)=>s+a.used,0);
    const expected=new Map(initial.map(r=>[r.id,r])),hashes={},rows=[],initialUsed=usage();
    const workers=Array.from({length:2},()=>new Worker(new URL(import.meta.url),{workerData:{json,n}}));
    async function read(rev,ids){
      const payload=wire();
      return Promise.all(workers.map((w,j)=>ask(w,{op:'read',rev,wire:payload,ids:ids[j]})));
    }
    function verify(res,rev,ids){
      res.forEach((x,j)=>{assert.equal(x.rev,rev);assert.deepEqual(x.rows,ids[j].map(id=>expected.get(id)));});
    }
    try{
      const cold=[[0,1,2],[n-1,n-2,n-3]],start=performance.now();
      const first=await read(0,cold),firstMs=performance.now()-start;verify(first,0,cold);
      hashes[0]=await digest(n,id=>expected.get(id));
      for(let rev=1;rev<=24;rev++){
        const count=[1,32,512][(rev-1)%3],ids=Array.from({length:count},(_,j)=>((Math.imul(rev,8191)>>>0)+Math.floor(j*n/count))%n);
        assert.equal(new Set(ids).size,count);
        const queries=Array.from({length:2},(_,w)=>[...ids.slice(w*8,w*8+8),ids.at(-1),(rev*97+w)%n]);
        const t=performance.now();
        const edits=ids.map(id=>{if(partial)return [id,{reviewed:!table.getScalar(owner,id,'reviewed')}];const row=get(json,owner,id);return [id,{...row,reviewed:!row.reviewed}];});
        const prepared=performance.now();
        owner=partial?table.patchScalars(owner,edits):json?{map:owner.map.setMany(edits.map(([id,row])=>[key(id),row]))}:table.edit(owner,{remove:[],upsert:edits},true,undefined,true);
        const written=performance.now(),res=await read(rev,queries),answered=performance.now();
        for(const id of ids){const row=expected.get(id);expected.set(id,{...row,reviewed:!row.reviewed});assert.deepEqual(get(json,owner,id),expected.get(id));}
        verify(res,rev,queries);
        rows.push({rev,count,prepareMs:prepared-t,writeMs:written-prepared,publicationMs:answered-written,totalMs:answered-t,used:usage()});
        if(rev===12||rev===24)hashes[rev]=await digest(n,id=>expected.get(id));
      }
      for(const w of workers)assert.deepEqual((await ask(w,{op:'verify'})).hashes,hashes);
      return {n,mode,firstMs,initialUsed,finalUsed:usage(),rows,verified:true,verifiedSnapshots:6};
    }finally{await Promise.all(workers.map(w=>w.terminate()));}
  }
  if(process.argv[2]==='trial')console.log(JSON.stringify(await trial(Number(process.argv[3]),process.argv[4])));
  else{
    const n=Number(process.argv[2]),output=process.argv[3]??'results.json';
    const modes=['schema','patch','json','schema-control'],report={n,node:process.version,trials:[]};
    function run(mode,round){
      const result=spawnSync(process.execPath,[self,'trial',String(n),mode],{encoding:'utf8',maxBuffer:16*1024*1024,timeout:240000});
      if(result.error||result.status!==0)throw Error(String(result.error??result.stderr??result.status));
      const item={...JSON.parse(result.stdout.trim()),round};
      assert.equal(item.verified,true);assert.equal(item.verifiedSnapshots,6);
      report.trials.push(item);writeFileSync(output,JSON.stringify(report,null,2));console.log(JSON.stringify(item));
    }
    for(const m of modes)run(m,-1);
    const orders=[modes,[...modes].reverse(),[modes[1],modes[3],modes[0],modes[2]],[modes[2],modes[0],modes[3],modes[1]]];
    orders.forEach((order,round)=>order.forEach(m=>run(m,round)));
  }
}
