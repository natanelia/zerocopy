// Component proof only: actual persistent-list occupancy, no production changes.
// Compare against the existing boolean column using the same append/delete replay.
import assert from 'node:assert/strict';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {configureMemory,resetSharedList,SharedList,getWorkerData,initWorker} from '../../dist/shared.js';

const mask=n=>n===32?0xffffffff:(2**n-1)>>>0;
const bit=(list,i,packed)=>packed?((list.get(i>>>5) >>> (i&31))&1)===1:list.get(i)===true;
function verify(list,expected,packed){
  assert.equal(list.size,packed?Math.ceil(expected.length/32):expected.length);
  for(let i=0;i<expected.length;i++)assert.equal(bit(list,i,packed),expected[i]===1,'slot '+i);
  if(packed&&expected.length%32)assert.equal((list.get(list.size-1)>>>0)&(~mask(expected.length%32)),0,'padding bits');
}
function update(list,oldN,removed,added,packed){
  if(!packed){
    if(removed.length)list=list.setMany(removed.map(i=>[i,false]));
    if(added)list=list.pushMany(new Array(added).fill(true));
    return list;
  }
  const patches=new Map(),newN=oldN+added,oldWords=Math.ceil(oldN/32),newWords=Math.ceil(newN/32);
  const current=w=>patches.has(w)?patches.get(w):list.get(w)>>>0;
  for(const i of removed){
    const w=i>>>5;patches.set(w,(current(w)&~(1<<(i&31)))>>>0);
  }
  if(added&&oldN%32){
    const w=oldWords-1,end=Math.min(32,newN-w*32);
    patches.set(w,(current(w)|(mask(end)&~mask(oldN%32)))>>>0);
  }
  if(patches.size)list=list.setMany(Array.from(patches));
  if(newWords>oldWords){
    const extra=new Float64Array(newWords-oldWords);extra.fill(0xffffffff);
    if(newN%32)extra[extra.length-1]=mask(newN%32);
    list=list.pushMany(extra);
  }
  return list;
}
function scan(list,n,packed){
  let sum=0,count=0;
  if(packed){
    for(let w=0;w<list.size;w++){
      let bits=list.get(w)>>>0;
      while(bits){const i=w*32+31-Math.clz32(bits&-bits);if(i>=n)throw Error('padding');sum+=i;count++;bits=(bits&(bits-1))>>>0;}
    }
  }else for(let i=0;i<n;i++)if(list.get(i)){sum+=i;count++;}
  return [count,sum];
}
function oracle(expected){let count=0,sum=0;for(let i=0;i<expected.length;i++)if(expected[i]){count++;sum+=i;}return [count,sum];}
function usage(list){const a=getWorkerData({root:list},{copy:false}).arenas;assert.equal(a.length,1);return {used:a[0].used,capacity:a[0].memory.buffer.byteLength};}
async function verifyWorker(held,packed){
  const roots=Object.fromEntries(held.map((h,i)=>['s'+i,h.list]));
  await new Promise((resolve,reject)=>{
    const w=new Worker(new URL(import.meta.url),{workerData:{packed,wire:getWorkerData(roots,{copy:false}),expected:held.map(h=>h.expected)}});
    let verified=false;
    w.on('message',m=>{verified=m===true;});
    w.on('error',reject);
    w.on('exit',code=>code===0&&verified?resolve():reject(Error('worker verification failed '+code)));
  });
}
async function trial(n,mode){
  const packed=mode==='packed';
  resetSharedList();
  let expected=new Uint8Array(n).fill(1),slots=Array.from({length:n},(_,i)=>i);
  let start=performance.now();
  let list;
  if(packed){const words=new Float64Array(Math.ceil(n/32));words.fill(0xffffffff);if(n%32)words[words.length-1]=mask(n%32);list=new SharedList('number').pushMany(words);}
  else list=new SharedList('boolean').pushMany(new Array(n).fill(true));
  const buildMs=performance.now()-start,initial=usage(list),held=[{list,expected:expected.slice()}],revisions=[];
  for(let rev=4;rev<=24;rev+=4){
    const count=Math.floor(n/10),oldN=expected.length,removed=[];
    for(let j=0;j<count;j++){
      const slot=((Math.imul(rev,8191)>>>0)+Math.floor(j*n/count))%n;
      removed.push(slots[slot]);slots[slot]=oldN+j;
    }
    const next=new Uint8Array(oldN+count);next.set(expected);next.fill(1,oldN);for(const i of removed)next[i]=0;
    start=performance.now();list=update(list,oldN,removed,count,packed);const mutationMs=performance.now()-start;
    expected=next;
    start=performance.now();const scanResult=scan(list,expected.length,packed);const scanMs=performance.now()-start;
    assert.deepEqual(scanResult,oracle(expected));
    // Strong sequential iterator control for the uncompressed representation.
    // Run 46211274868 failed before measurement: SharedList exposes values(), not Symbol.iterator.
    let iteratorMs=null;
    if(!packed){start=performance.now();let i=0,sum=0,count=0;for(const live of list.values()){if(live){count++;sum+=i;}i++;}iteratorMs=performance.now()-start;assert.equal(i,expected.length);assert.deepEqual([count,sum],scanResult);}
    const points=Array.from({length:4096},(_,j)=>(Math.imul(j+rev,2654435761)>>>0)%expected.length);
    start=performance.now();const answers=points.map(i=>bit(list,i,packed));const pointMs=performance.now()-start;
    for(let j=0;j<points.length;j++)assert.equal(answers[j],expected[points[j]]===1);
    verify(list,expected,packed);
    revisions.push({rev,mutationMs,scanMs,iteratorMs,pointMs,...usage(list),slots:expected.length,live:scanResult[0]});
    if(rev===12)held.push({list,expected:expected.slice()});
  }
  held.push({list,expected:expected.slice()});for(const h of held)verify(h.list,h.expected,packed);
  await verifyWorker(held,packed);
  return {mode,n,buildMs,initial,final:usage(list),revisions,verified:true};
}
if(!isMainThread){
  const roots=await initWorker(workerData.wire);
  for(let i=0;i<workerData.expected.length;i++)verify(roots['s'+i],workerData.expected[i],workerData.packed);
  parentPort.postMessage(true);parentPort.close();
}else{
  const n=Number(process.argv[2]);assert.ok([12500,100000].includes(n));
  configureMemory({maximumBytes:512*1024*1024});
  const modes=['boolean','packed','boolean-aa'];
  for(const mode of modes){await trial(n,mode);global.gc?.();}
  const trials=[];
  for(let round=0;round<6;round++){
    const order=round<3?modes.map((_,i)=>modes[(i+round)%3]):modes.map((_,i)=>modes[(round-3-i+3)%3]);
    for(const mode of order){global.gc?.();trials.push({round,...await trial(n,mode)});}
  }
  console.log(JSON.stringify({n,trials,verified:true}));
}
