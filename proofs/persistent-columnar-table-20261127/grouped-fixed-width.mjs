// Fixed-width storage feasibility only: same values and edits, two layouts.
// No schema integration, new format, or application/worker latency claims.
import assert from 'node:assert/strict';
import {Arena,SharedList,getWorkerData,initWorker} from '../../dist/shared.js';
const [sizeArg,mode,roundArg]=process.argv.slice(2);
const n=Number(sizeArg),round=Number(roundArg),width=4;
assert([1000,10000,100000].includes(n));
assert(['split','aa','grouped'].includes(mode));
assert(Number.isInteger(round)&&round>=0);
const grouped=mode==='grouped';
const arena=new Arena();
const list=()=>new SharedList('number',0,0,0,arena);
const initial=new Float64Array(n*width);
for(let i=0;i<n;i++)for(let f=0;f<width;f++)initial[i*width+f]=(i*97+f*113)%100003;
const values=Float64Array.from(initial);
const now=()=>performance.now();
const used=roots=>getWorkerData(roots,{copy:false}).arenas.reduce((s,a)=>s+a.used,0);
let start=now();
let roots=grouped?{all:list().pushMany(initial)}:Object.fromEntries(Array.from({length:width},(_,f)=>{
  const col=new Float64Array(n);
  for(let i=0;i<n;i++)col[i]=initial[i*width+f];
  return ['c'+f,list().pushMany(col)];
}));
const buildMs=now()-start,initialBytes=used(roots),old=roots;
const get=(s,i,f)=>grouped?s.all.get(i*width+f):s['c'+f].get(i);
function verify(s,expected){
  for(let i=0;i<n;i++)for(let f=0;f<width;f++)assert.equal(get(s,i,f),expected[i*width+f]);
}
verify(roots,values);
const retained=[{roots,values:Float64Array.from(values)}];
function scan(s,one){
  // Same scan output: sum selected values, contiguous numeric export in both arms.
  const block=1024,scratch=new Float64Array(block*(grouped?width:1));
  let sum=0;
  for(let i=0;i<n;i+=block){
    const end=Math.min(i+block,n),len=end-i;
    if(grouped){
      s.all.copyToFloat64Array(scratch,{start:i*width,end:end*width});
      for(let j=0;j<len;j++)for(let f=0;f<(one?1:width);f++)sum+=scratch[j*width+f];
    }else for(let f=0;f<(one?1:width);f++){
      s['c'+f].copyToFloat64Array(scratch,{start:i,end});
      for(let j=0;j<len;j++)sum+=scratch[j];
    }
  }
  return sum;
}
const expectedSum=one=>{let s=0;for(let i=0;i<n;i++)for(let f=0;f<(one?1:width);f++)s+=values[i*width+f];return s;};
function queries(s){
  const out={};
  for(const [name,one] of [['singleScan',true],['fullScan',false]]){
    const expected=expectedSum(one),times=[];
    for(let j=0;j<5;j++){const t=now();const got=scan(s,one);times.push(now()-t);assert.equal(got,expected);}
    out[name]=times;
  }
  let expected=0;
  const ids=Array.from({length:Math.min(2048,n)},(_,j)=>(j*97+round*197)%n);
  assert.equal(new Set(ids).size,ids.length);
  for(const i of ids)for(let f=0;f<width;f++)expected+=values[i*width+f];
  out.point=[];
  for(let j=0;j<5;j++){let sum=0;const t=now();for(const i of ids)for(let f=0;f<width;f++)sum+=get(s,i,f);out.point.push(now()-t);assert.equal(sum,expected);}
  return out;
}
const cold=queries(roots);
const edits=[];
const trace=[
  ['single-field sparse',32,[0],false],
  ['coupled sparse',32,[0,2,3],false],
  ['coupled dispersed 1%',n/100,[0,2,3],false],
  ['coupled clustered 1%',n/100,[0,2,3],true],
  ['all fields dispersed 10%',n/10,[0,1,2,3],false],
  ['single-field dispersed 1%',n/100,[1],false],
  ['coupled dispersed 1% repeat',n/100,[0,2,3],false],
];
for(let k=0;k<trace.length;k++){
  const [name,count,fields,clustered]=trace[k];
  const ids=Array.from({length:count},(_,j)=>(round*197+k*733+j*(clustered?1:97))%n);
  assert.equal(new Set(ids).size,count);
  const before=used(roots);start=now();
  const plans=Array.from({length:grouped?1:width},()=>[]);
  for(const i of ids)for(const f of fields){
    const at=i*width+f,next=values[at]+k+1;
    plans[grouped?0:f].push([grouped?at:i,next]);
    values[at]=next;
  }
  const planningMs=now()-start;
  start=now();
  if(grouped)roots={all:roots.all.setMany(plans[0])};
  else roots=Object.fromEntries(Object.entries(roots).map(([name,col],f)=>[name,plans[f].length?col.setMany(plans[f]):col]));
  const applyMs=now()-start;
  edits.push({name,count,fields:fields.length,planningMs,applyMs,bytes:used(roots)-before});
  verify(roots,values);
  retained.push({roots,values:Float64Array.from(values)});
}
const warm=queries(roots);
for(const s of retained)verify(s.roots,s.values);
const reader=await initWorker(structuredClone(getWorkerData(old,{copy:false})));
const shared=await initWorker(structuredClone(getWorkerData(roots,{copy:false})),{previous:reader});
const copied=await initWorker(structuredClone(getWorkerData(roots,{copy:true})));
verify(reader,initial);verify(shared,values);verify(copied,values);verify(reader,initial);
console.log(JSON.stringify({n,mode,round,buildMs,initialBytes,finalBytes:used(roots),cold,warm,edits,fullRootChecks:1+edits.length+retained.length+4,verified:true}));
