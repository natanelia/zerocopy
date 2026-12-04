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

test('view decoding reuses only the transferred command payload and preserves exact ranges',()=>{
  const rows=[{...mixedLane(0),xy:[-0,2],connections:[]},{...mixedLane(1),xy:[3,4],connections:null},{...mixedLane(2),connections:[7,8]}];
  const packed=packRows(rows),received=structuredClone(packed,{transfer:rowTransfers(packed)});
  const views=unpackRows(received,true);
  assert.equal(views[0].xy.buffer,received.xy.buffer);
  assert.equal(views[1].xy.byteOffset,16);
  assert.equal(views[0].connections.length,0);
  assert.equal(views[1].connections,null);
  assert.equal(views[2].connections.buffer,received.connections.buffer);
  for(let i=0;i<rows.length;i++){
    const row=views[i];
    assert.deepEqual({...row,xy:Array.from(row.xy),connections:row.connections===null?null:Array.from(row.connections)},rows[i]);
  }
  const batch={remove:[8],upsert:[[9,rows[0]]],nextId:10};
  const wire=packBatch(batch),copy=structuredClone(wire,{transfer:batchTransfers(wire)});
  const decoded=unpackBatch(copy,true);
  assert.equal(decoded.upsert[0][0],9);
  assert.equal(decoded.upsert[0][1].xy.buffer,copy.rows.xy.buffer);
  copy.rows.fixed[10]=1e9;
  assert.throws(()=>unpackBatch(copy,true),/range mismatch/);
});

import {pairedMaintenance} from './parallel-writer.mjs';
test('paired maintenance selects independent owners, honors a deadline and preserves cadence',()=>{
  assert.deepEqual(pairedMaintenance(9,0,{removed:100}),[]);
  assert.deepEqual(pairedMaintenance(10,0,{removed:100}),[0,1]);
  assert.deepEqual(pairedMaintenance(11,0,{removed:0}),[]);
  assert.deepEqual(pairedMaintenance(12,0,{removed:0}),[0,1]);
  assert.deepEqual(pairedMaintenance(13,2,{removed:100}),[]);
  assert.deepEqual(pairedMaintenance(100,8,{removed:0}),[0,1]);
  assert.throws(()=>pairedMaintenance(12,1,{removed:0}),/invalid maintenance state/);
  for(const pattern of ['bulk','sparse']){
    let done=0;const counts=Array(8).fill(0);
    for(let rev=1;rev<=96;rev++){
      const picked=pairedMaintenance(rev,done,{removed:pattern==='bulk'&&rev%4===0?100:0});
      assert(picked.length===0||picked[0]%2!==picked[1]%2);
      for(const id of picked)counts[id]++;
      done+=picked.length;
    }
    assert.equal(done,16);assert.deepEqual(counts,Array(8).fill(2));
  }
});

import {growthMaintenance} from './parallel-writer.mjs';
test('growth maintenance observes allocated bytes, not revision cadence',()=>{
  assert.equal(growthMaintenance([100,100],[130,149]),null);
  assert.equal(growthMaintenance([100,100],[150,150]),0);
  assert.equal(growthMaintenance([100,200],[150,400]),1);
  assert.equal(growthMaintenance([100,200],[149,301]),1);
  assert.equal(growthMaintenance([100,125],[100,125]),null);
  assert.throws(()=>growthMaintenance([0],[10]),/invalid shard usage/);
  assert.throws(()=>growthMaintenance([100],[99]),/invalid shard usage/);
  assert.throws(()=>growthMaintenance([100,100],[200]),/invalid growth state/);
});
