import assert from 'node:assert/strict';
import {Arena, SharedList, getWorkerData, initWorker, configureMemory, arenaOf} from '../../dist/shared.js';
import {setManyLeafAddresses} from './leaf-addresses.mjs';
configureMemory({maximumBytes:512*1024*1024});
const make=values=>new SharedList('number',0,0,0,new Arena()).pushMany(values);
const used=list=>getWorkerData({list},{copy:false}).arenas[0].used;
function check(list,expected) {
  const actual=new Float64Array(expected.length);
  list.copyToFloat64Array(actual);
  assert.deepEqual(actual,expected);
}
let cases=0;
async function run(n, entries, label) {
  const values=Float64Array.from({length:n},(_,i)=>i+0.5);
  const edits=[...entries,[entries[0][0],-0]];
  const expected=values.slice(), distinct=new Set();
  for(const [i,v] of edits){expected[i]=v;distinct.add(i);}
  const treeLeaves=new Set([...distinct].filter(i=>i<((n-1)&~31)).map(i=>i>>>5)).size;
  const baseline=make(values), candidate=make(values);
  const beforeA=used(baseline),beforeB=used(candidate);
  const memoryBefore=arenaOf(candidate).memory.buffer.byteLength;
  const a=baseline.setMany(edits), b=setManyLeafAddresses(candidate,edits);
  check(a,expected);check(b,expected);check(candidate,values);
  const deltaA=used(a)-beforeA,deltaB=used(b)-beforeB;
  const packet=distinct.size>4096&&treeLeaves<=12288?Math.ceil(distinct.size*12/8)*8:0;
  assert.equal(deltaA-deltaB,packet);
  const fork=b.set(0,999.25), forkExpected=expected.slice();forkExpected[0]=999.25;
  check(fork,forkExpected);check(b,expected);check(candidate,values);
  for(const copy of [false,true]){
    const attached=await initWorker(getWorkerData({candidate,b,fork},{copy}));
    check(attached.candidate,values);check(attached.b,expected);check(attached.fork,forkExpected);
    assert.throws(()=>setManyLeafAddresses(attached.b,edits),/read-only/);
  }
  if(edits.length>4096){
    const before=used(fork);
    assert.throws(()=>setManyLeafAddresses(fork,[...edits,[n,123]]),RangeError);
    assert.equal(used(fork),before);
    check(fork,forkExpected);
  }
  console.log(JSON.stringify({label,n,distinct:distinct.size,treeLeaves,deltaA,deltaB,packet,memoryBefore,memoryAfter:arenaOf(candidate).memory.buffer.byteLength,verified:true}));
  cases++;
}
for(const count of [4095,4096,4097,10000,100000]){
  for(const sparse of [false,true]){
    const n=100003;
    await run(n,Array.from({length:count},(_,j)=>[(sparse?j*97+123:n-count+j)%n,-j-0.5]).reverse(),sparse?'scattered':'contiguous');
  }
}
// Exactly full scratch and one leaf over the cap; partial tail included.
for(const n of [393217,393249]){
  await run(n,Array.from({length:Math.ceil(n/32)},(_,j)=>[j*32,j+0.125]),'leaf capacity');
}
assert.equal(cases,12);
