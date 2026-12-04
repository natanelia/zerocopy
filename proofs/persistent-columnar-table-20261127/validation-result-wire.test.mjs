import test from 'node:test';
import assert from 'node:assert/strict';
import {packValidationRows,unpackValidationRows} from './validation-result-wire.mjs';
test('owned numeric transfer preserves full ordered validation tuples and source rows',()=>{
  const rows=[
    [2,2,0,true,-0,-8,0,7,'道路/🛣️',null,false,null],
    [9,3,1,false,NaN,Infinity,-Infinity,0,'',0,true,[]],
    [17,4,0,true,1,2,3,4,null,40,false,[5,6]]
  ];
  const original=structuredClone(rows),wire=packValidationRows(rows);
  assert.equal(wire.numbers.buffer.byteLength,3*8*8);
  const received=structuredClone(wire,{transfer:[wire.numbers.buffer]});
  assert.equal(wire.numbers.buffer.byteLength,0);
  const unpacked=unpackValidationRows(received);
  assert.deepEqual(unpacked,original);
  assert.deepEqual(rows,original);
  unpacked[2][11].push(7);assert.deepEqual(rows,original);
});
test('empty result and malformed shape or flag',()=>{
  const empty=packValidationRows([]);assert.deepEqual(unpackValidationRows(structuredClone(empty,{transfer:[empty.numbers.buffer]})),[]);
  for(const malformed of [{numbers:[1],metadata:[]},{numbers:new Float64Array(7),metadata:[]},{numbers:new Float64Array(8),metadata:[]},{numbers:new Float64Array([1,2,0,2,1,2,3,4]),metadata:[null,null,false,null]}]){
    assert.throws(()=>unpackValidationRows(malformed),/invalid validation/);
  }
});
