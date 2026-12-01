import assert from 'node:assert/strict';
import {pack, unpack, MAX_COUNT} from './codec.mjs';
for (const start of [0, 1, 2**21-1, 2**21, 2**26, 2**32-2, 2**32-1]) {
  for (const count of [0, 1, 5880, MAX_COUNT-1, MAX_COUNT]) {
    const value=pack(start,count);
    assert(Number.isSafeInteger(value));
    assert.deepEqual(unpack(value),[start,count]);
  }
}
assert.equal(pack(2**32-1, MAX_COUNT),Number.MAX_SAFE_INTEGER);
for (const args of [[-1,0],[2**32,0],[0,-1],[0,MAX_COUNT+1],[0,0.1],[NaN,0],[0,Infinity]]) {
  assert.throws(()=>pack(...args),RangeError);
}
for (const v of [-1,0.1,NaN,Infinity,2**53]) assert.throws(()=>unpack(v),RangeError);
let state=12345;
for(let i=0;i<100000;i++){
  state=(Math.imul(state,1664525)+1013904223)>>>0;
  const a=state;
  state=(Math.imul(state,1664525)+1013904223)>>>0;
  const b=state%(MAX_COUNT+1);
  assert.deepEqual(unpack(pack(a,b)),[a,b]);
}
console.log('packed range arithmetic passed');
