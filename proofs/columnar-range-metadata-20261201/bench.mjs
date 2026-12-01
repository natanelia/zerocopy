// Component screen: same persistent numeric payload, three range layouts.
// Only metadata layout changes. No schema API or production format change.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Worker,isMainThread,parentPort} from 'node:worker_threads';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Arena,SharedList,getWorkerData,initWorker,configureMemory} from '../../dist/shared.js';
import {pack,unpack} from './codec.mjs';

function range(roots,arm,i){
  if(arm==='packed')return unpack(roots.range.get(i));
  if(arm==='interleaved')return [roots.range.get(2*i),roots.range.get(2*i+1)];
  return [roots.start.get(i),roots.count.get(i)];
}
function hashRows(rows){
  const h=createHash('sha256'),header=Buffer.alloc(4);
  for(const row of rows){
    header.writeUInt32LE(row.length);h.update(header);
    const bytes=Float64Array.from(row);
    h.update(Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength));
  }
  return h.digest('hex');
}
function digest(roots,arm,n){
  const data=new Float64Array(roots.data.size);
  if(data.length)roots.data.copyToFloat64Array(data);
  function* rows(){
    for(let i=0;i<n;i++){
      const [s,c]=range(roots,arm,i);
      assert(Number.isSafeInteger(s)&&Number.isSafeInteger(c)&&s>=0&&c>=0&&s+c<=data.length);
      yield data.subarray(s,s+c);
    }
  }
  return hashRows(rows());
}
function used(roots){
  return getWorkerData(roots,{copy:false}).arenas.reduce((a,b)=>a+b.used,0);
}
function metadata(roots){
  const {data,...rest}=roots;
  return used(rest);
}
function make(arm,rows){
  // Separate arenas make metadata attribution exact; all arms use two arenas.
  const metaArena=new Arena(),dataArena=new Arena();
  const list=(arena,values)=>new SharedList('number',0,0,0,arena).pushMany(values);
  const starts=new Float64Array(rows.length),counts=new Float64Array(rows.length);
  let total=0;
  for(let i=0;i<rows.length;i++){starts[i]=total;counts[i]=rows[i].length;total+=counts[i];}
  const values=new Float64Array(total);
  for(let i=0;i<rows.length;i++)values.set(rows[i],starts[i]);
  let roots;
  if(arm==='packed')roots={range:list(metaArena,Float64Array.from(starts,(s,i)=>pack(s,counts[i])))};
  else if(arm==='interleaved'){
    const pairs=new Float64Array(rows.length*2);
    for(let i=0;i<rows.length;i++){pairs[2*i]=starts[i];pairs[2*i+1]=counts[i];}
    roots={range:list(metaArena,pairs)};
  }else roots={start:list(metaArena,starts),count:list(metaArena,counts)};
  return {...roots,data:list(dataArena,values)};
}
function edit(roots,arm,edits){
  const next={...roots},start=[],count=[],pairs=[],dataPatches=[],append=[];
  // Inputs are unique row IDs, already validated by the test harness.
  for(const [id,values] of edits){
    const [oldStart,oldCount]=range(roots,arm,id);
    if(values.length===oldCount){
      for(let j=0;j<oldCount;j++){
        if(!Object.is(roots.data.get(oldStart+j),values[j]))dataPatches.push([oldStart+j,values[j]]);
      }
      continue;
    }
    const offset=roots.data.size+append.length;
    if(arm==='packed')pairs.push([id,pack(offset,values.length)]);
    else if(arm==='interleaved'){
      if(offset!==oldStart)pairs.push([id*2,offset]);
      if(values.length!==oldCount)pairs.push([id*2+1,values.length]);
    }else{
      if(offset!==oldStart)start.push([id,offset]);
      if(values.length!==oldCount)count.push([id,values.length]);
    }
    for(const v of values)append.push(v);
  }
  if(pairs.length)next.range=roots.range.setMany(pairs);
  if(start.length)next.start=roots.start.setMany(start);
  if(count.length)next.count=roots.count.setMany(count);
  if(dataPatches.length)next.data=roots.data.setMany(dataPatches);
  if(append.length)next.data=next.data.pushMany(Float64Array.from(append));
  return next;
}
async function ask(worker,msg){
  return new Promise((resolve,reject)=>{
    const cleanup=()=>{clearTimeout(timer);worker.off('message',on);worker.off('error',fail);worker.off('exit',exit);};
    const fail=e=>{cleanup();reject(e);};
    const exit=code=>fail(Error('worker exit '+code));
    const on=result=>{cleanup();result.error?reject(Error(result.error)):resolve(result);};
    const timer=setTimeout(()=>fail(Error('worker timeout')),120000);
    worker.once('message',on);worker.once('error',fail);worker.once('exit',exit);
    try{worker.postMessage(msg);}catch(e){fail(e);}
  });
}
if(!isMainThread){
  parentPort.on('message',async ({wires,arm,n})=>{
    try{
      const roots=[];
      for(const wire of wires)roots.push(await initWorker(wire));
      parentPort.postMessage({hashes:roots.map(r=>digest(r,arm,n))});
    }catch(e){parentPort.postMessage({error:String(e.stack??e)});}
  });
}else if(process.argv[2]==='trial'){
  const n=Number(process.argv[3]),arm=process.argv[4],round=Number(process.argv[5]);
  assert([10000,100000].includes(n));assert(['plain','aa','interleaved','packed'].includes(arm));
  configureMemory({maximumBytes:512*1024*1024});
  const input=JSON.parse(readFileSync('road-input/roads-'+n+'.json','utf8'));
  assert.equal(input.length,n);
  const oracle=input.map((r,i)=>{
    assert.equal(r.id,i);assert(Array.isArray(r.xy)&&r.xy.length>=4&&r.xy.length%2===0&&r.xy.every(Number.isFinite));
    return r.xy;
  });
  let start=performance.now(),roots=make(arm,oracle);
  const buildMs=performance.now()-start,initialBytes=used(roots),initialMeta=metadata(roots);
  const retained=[{roots,hash:hashRows(oracle)}],steps=[];
  let sampledRss=process.memoryUsage.rss();
  for(const [step,count,kind] of [[1,1,'insert'],[2,32,'move'],[3,n/100,'insert'],[4,n/10,'insert'],[5,32,'empty']]){
    const edits=Array.from({length:count},(_,j)=>{
      const id=(step*197+j*97)%n,old=oracle[id];
      if(kind==='empty')return [id,[]];
      if(kind==='move'){
        const next=old.slice();if(next.length)next[0]+=0.25;return [id,next];
      }
      return [id,[...old.slice(0,2),...(old.length?[(old[0]+old[2])/2,(old[1]+old[3])/2]:[0,0,1,1]),...old.slice(2)]];
    });
    assert.equal(new Set(edits.map(e=>e[0])).size,edits.length);
    const before=used(roots),metaBefore=metadata(roots);
    start=performance.now();roots=edit(roots,arm,edits);
    const editMs=performance.now()-start,after=used(roots),metaAfter=metadata(roots);
    sampledRss=Math.max(sampledRss,process.memoryUsage.rss());
    for(const [id,row] of edits)oracle[id]=row;
    const hash=hashRows(oracle);assert.equal(digest(roots,arm,n),hash);
    retained.push({roots,hash});
    steps.push({step,kind,count,editMs,totalDelta:after-before,metaDelta:metaAfter-metaBefore,dataDelta:after-before-(metaAfter-metaBefore)});
  }
  for(const {roots:r,hash} of retained)assert.equal(digest(r,arm,n),hash);
  const expected=retained.map(r=>r.hash);
  // Two real readers: shared and copied; all six roots verified on both.
  const workers=[new Worker(new URL(import.meta.url)),new Worker(new URL(import.meta.url))];
  try{
    const shared=retained.map(r=>getWorkerData(r.roots,{copy:false}));
    const copied=retained.map(r=>getWorkerData(r.roots,{copy:true}));
    const results=await Promise.all([ask(workers[0],{wires:shared,arm,n}),ask(workers[1],{wires:copied,arm,n})]);
    for(const result of results)assert.deepEqual(result.hashes,expected);
  }finally{await Promise.all(workers.map(w=>w.terminate()));}
  console.log(JSON.stringify({n,arm,round,buildMs,initialBytes,initialMeta,steps,finalBytes:used(roots),finalMeta:metadata(roots),sampledRssBeforeWorkerHandoff:sampledRss,retainedRootChecks:retained.length*3,verified:true}));
}else{
  const n=Number(process.argv[2]),arms=['plain','packed','aa','interleaved'];
  // Balanced cyclic rotation plus reverse ordering across eight rounds.
  for(let round=-1;round<8;round++){
    const k=Math.max(0,round)%arms.length;
    let order=[...arms.slice(k),...arms.slice(0,k)];
    if(round>=4)order.reverse();
    for(const arm of order){
      const r=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'trial',String(n),arm,String(round)],{encoding:'utf8',timeout:180000,maxBuffer:1024*1024});
      assert.equal(r.status,0,String(r.error??'')+'\n'+r.stderr);
      const result=JSON.parse(r.stdout);assert(result.verified);console.log(JSON.stringify(result));
    }
  }
}
