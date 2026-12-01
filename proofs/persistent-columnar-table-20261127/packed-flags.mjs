// Isolated proof: three existing boolean/validity columns versus a single
// persistent numeric bitfield. No change to schema runtime or public format.
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {Arena,SharedList,getWorkerData,initWorker} from '../../dist/shared.js';

const n=Number(process.argv[2]),arm=process.argv[3],round=Number(process.argv[4]);
assert([10000,100000].includes(n));
assert(['plain','aa','packed'].includes(arm));
const packed=arm==='packed',rowsPerWord=10,flagCount=3,mask=7;
const arena=new Arena();
const initial=Uint8Array.from({length:n},(_,i)=>(i%7!==0?1:0)|(i%13!==0?2:0)|(i%11!==0?4:0));
const words=flags=>{
  const result=new Float64Array(Math.ceil(flags.length/rowsPerWord));
  for(let i=0;i<flags.length;i++)result[Math.floor(i/rowsPerWord)]|=flags[i]<<((i%rowsPerWord)*flagCount);
  return result;
};
const create=(type,values)=>new SharedList(type,0,0,0,arena).pushMany(values);
const read=(roots,i)=>packed?(roots.bits.get(Math.floor(i/rowsPerWord))>>>((i%rowsPerWord)*flagCount))&mask:
  (roots.active.get(i)?1:0)|(roots.note.get(i)?2:0)|(roots.samples.get(i)?4:0);
const used=roots=>getWorkerData(roots,{copy:false}).arenas.reduce((s,a)=>s+a.used,0);
const start=performance.now();
let roots=packed?{bits:create('number',words(initial))}:Object.fromEntries(['active','note','samples'].map((name,k)=>[name,create('boolean',Array.from(initial,v=>!!(v&(1<<k))))]));
const buildMs=performance.now()-start,initialBytes=used(roots);
const retained=[{roots,flags:initial.slice()}],oracle=initial.slice();
function apply(old,edits){
  if(packed){
    const patches=new Map();
    for(const [i,next] of edits){
      const word=Math.floor(i/rowsPerWord),shift=(i%rowsPerWord)*flagCount;
      const v=patches.has(word)?patches.get(word):old.bits.get(word);
      const value=(v&~(mask<<shift))|(next<<shift);
      if(value!==v)patches.set(word,value);
    }
    return patches.size?{bits:old.bits.setMany([...patches])}:old;
  }
  const next={...old};
  for(const [k,name] of ['active','note','samples'].entries()){
    const changes=[];
    for(const [i,v] of edits){const value=!!(v&(1<<k));if(old[name].get(i)!==value)changes.push([i,value]);}
    if(changes.length)next[name]=old[name].setMany(changes);
  }
  return next;
}
function verify(r,flags){for(let i=0;i<n;i++)assert.equal(read(r,i),flags[i],`row ${i}`);}
function queries(r,flags,indices){
  const t=performance.now();let sum=0;
  for(const i of indices)sum+=read(r,i);
  const ms=performance.now()-t;
  let expected=0;for(const i of indices)expected+=flags[i];
  assert.equal(sum,expected);return ms;
}
const cold=queries(roots,oracle,Array.from({length:128},(_,j)=>(j*97+197)%n));
const steps=[];
for(const [step,count] of [[1,1],[2,32],[3,n/100],[4,n]]){
  // First three steps mirror the inventory flag changes. The dense control
  // changes all flags, so it also exercises multiple edits to each packed word.
  const edits=Array.from({length:count},(_,j)=>{
    const i=step===4?j:(step*197+j*97)%n,old=oracle[i];
    return [i,step===4?old^mask:((old^1)|(step%2?2:0)|(step===3?4:0))];
  });
  const before=used(roots),t=performance.now();
  roots=apply(roots,edits);
  const editMs=performance.now()-t,after=used(roots);
  for(const [i,v] of edits)oracle[i]=v;
  const att=performance.now(),attached=await initWorker(structuredClone(getWorkerData(roots,{copy:false})));
  const attachMs=performance.now()-att;
  const pointMs=queries(attached,oracle,Array.from({length:1024},(_,j)=>(step*313+j*97)%n));
  const scanMs=queries(attached,oracle,Array.from({length:n},(_,i)=>i));
  verify(roots,oracle);verify(attached,oracle);
  retained.push({roots,flags:oracle.slice()});
  steps.push({step,count,editMs,attachMs,pointMs,scanMs,delta:after-before,used:after});
}
for(const snapshot of retained){verify(snapshot.roots,snapshot.flags);verify(await initWorker(structuredClone(getWorkerData(snapshot.roots,{copy:false}))),snapshot.flags);}
console.log(JSON.stringify({n,arm,round,buildMs,initialBytes,cold,steps,verified:true,retainedRootChecks:retained.length*2}));
