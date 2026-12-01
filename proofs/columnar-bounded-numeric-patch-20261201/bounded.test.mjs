import assert from 'node:assert/strict';
import {Arena, SharedList, getWorkerData, configureMemory} from '../../dist/shared.js';
import {setManyBounded} from './bounded.mjs';
configureMemory({maximumBytes:512*1024*1024});
const n=100003, values=Float64Array.from({length:n},(_,i)=>i+0.5);
const make=()=>new SharedList('number',0,0,0,new Arena()).pushMany(values);
const used=list=>getWorkerData({list},{copy:false}).arenas[0].used;
function check(list, expected) {
  const actual=new Float64Array(n);
  list.copyToFloat64Array(actual);
  assert.deepEqual(actual,expected);
}
for (const count of [4095,4096,4097,10000,100000]) {
  for (const sparse of [false,true]) {
    const edits=Array.from({length:count},(_,j)=>[(sparse?j*97+123:n-count+j)%n,-j-0.5]).reverse();
    assert.equal(new Set(edits.map(e=>e[0])).size,count);
    const duplicate=[edits[0][0],123.75];
    // Exercise last-wins across an original ordering boundary.
    edits.push(duplicate);
    const expected=values.slice();
    for(const [i,v] of edits)expected[i]=v;
    const baseline=make(), candidate=make();
    const oldBytes=used(candidate), baselineBytes=used(baseline);
    const a=baseline.setMany(edits), b=setManyBounded(candidate,edits);
    check(a,expected);check(b,expected);check(candidate,values);
    const candidateGrowth=used(b)-oldBytes;
    const fork=b.set(0,999.25), forkExpected=expected.slice();forkExpected[0]=999.25;
    check(fork,forkExpected);check(b,expected);check(candidate,values);
    const before=used(fork);
    assert.throws(()=>setManyBounded(fork,[...edits,[n,123]]),RangeError);
    assert.equal(used(fork),before);
    console.log(JSON.stringify({count,sparse,baselineGrowth:used(a)-baselineBytes,candidateGrowth,verified:true}));
  }
}
