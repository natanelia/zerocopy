import test from 'node:test';
import assert from 'node:assert/strict';
import {mixedLane} from './lane-fixture.mjs';
import {packRows,unpackRows,rowTransfers,packBatch,unpackBatch,batchTransfers} from './writer-transport.mjs';
test('mixed rows preserve data and null/empty distinction across actual transfer',()=>{
  const rows=Array.from({length:70},(_,i)=>mixedLane(i));
  rows[1]={...rows[1],roadName:'道路/🛣️',speedLimit:-0,connections:[]};
  rows[2]={...rows[2],roadName:'',connections:null};
  rows[3]={...rows[3],xy:[-0,1,2,3]};
  const packed=packRows(rows);
  const received=structuredClone(packed,{transfer:rowTransfers(packed)});
  assert.equal(packed.xy.byteLength,0);
  assert.deepEqual(unpackRows(received),rows);
  assert.deepEqual(unpackRows(packRows([])),[]);
});
test('batch keys, removals, new ids and empty updates survive transfer',()=>{
  const row=mixedLane(7),b={remove:[4,5],upsert:[[9007199254740991,row]],nextId:99};
  const packed=packBatch(b);
  assert.deepEqual(unpackBatch(structuredClone(packed,{transfer:batchTransfers(packed)})),b);
  const empty={remove:[],upsert:[],nextId:99};
  assert.deepEqual(unpackBatch(packBatch(empty)),empty);
  const broken=packRows([row]);broken.fixed[10]=1e9;
  assert.throws(()=>unpackRows(broken),/range mismatch/);
});
