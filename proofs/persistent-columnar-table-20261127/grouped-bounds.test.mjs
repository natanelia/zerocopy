import test from 'node:test';
import assert from 'node:assert/strict';
import {mixedLane,mixedMatches,mixedQuery,validateMixed} from './lane-fixture.mjs';
import {build,edit,get,size,wire,attach,scanMixedBlocks,pointMetadata,spatialRows,getScalar,patchScalars,arenaUsage} from './grouped-bounds-runtime.mjs';

const rows=Array.from({length:37},(_,i)=>mixedLane(i));
const clone=value=>structuredClone(value);
test('grouped bounds preserve row shape, queries, retained roots and attachments',async()=>{
  const old=build(rows);
  assert.equal(size(old),rows.length);
  assert.deepEqual(get(old,0),rows[0]);
  assert.deepEqual(Object.keys(get(old,0)),Object.keys(rows[0]));
  const oldReader=await attach(clone(wire(old)));
  const moved={...rows[3],left:rows[3].left+2,right:rows[3].right+2,xy:rows[3].xy.map((v,i)=>i%2?v:v+2)};
  const fresh={...mixedLane(100),id:100};
  const next=edit(old,{remove:[4],upsert:[[3,moved],[100,fresh]]});
  assert.deepEqual(get(next,3),moved);
  assert.deepEqual(get(next,100),fresh);
  assert.equal(get(next,4),undefined);
  assert.deepEqual(get(old,3),rows[3]);
  assert.deepEqual(get(old,4),rows[4]);
  assert.equal(get(old,100),undefined);
  const nextReader=await attach(clone(wire(next)),oldReader);
  assert.deepEqual(get(nextReader,3),moved);
  assert.deepEqual(get(oldReader,3),rows[3]);
  assert.throws(()=>edit(nextReader,{remove:[],upsert:[]}),/read-only/);
  const copied=await attach(wire(next,{copy:true}));
  assert.deepEqual(get(copied,100),fresh);
  assert.deepEqual(get(oldReader,4),rows[4]);
  const fork=edit(old,{remove:[],upsert:[[3,{...rows[3],reviewed:!rows[3].reviewed}]]});
  assert.equal(get(fork,3).reviewed,!rows[3].reviewed);
  assert.deepEqual(get(old,3),rows[3]);
  assert.equal(getScalar(next,3,'kind'),moved.kind);
  const patched=patchScalars(next,[[3,{reviewed:!moved.reviewed}]]);
  assert.equal(get(patched,3).reviewed,!moved.reviewed);
  assert.equal(get(next,3).reviewed,moved.reviewed);
  const q=mixedQuery(rows.length,3,1);
  const expected=[...rows].filter(r=>mixedMatches(r,q)).map(validateMixed).sort((a,b)=>a[0]-b[0]);
  assert.deepEqual(scanMixedBlocks(old,q),expected);
  const spatial=[...spatialRows(old)];
  assert.equal(spatial.length,rows.length);
  assert.deepEqual(spatial[0],{id:rows[0].id,left:rows[0].left,bottom:rows[0].bottom,right:rows[0].right,top:rows[0].top,active:rows[0].active,kind:rows[0].kind});
  assert.deepEqual(pointMetadata(old,0,'selective'),{id:rows[0].id,roadName:rows[0].roadName,speedLimit:rows[0].speedLimit,reviewed:rows[0].reviewed,kind:rows[0].kind});
  assert.deepEqual(pointMetadata(old,0,'full'),{id:rows[0].id,roadName:rows[0].roadName,speedLimit:rows[0].speedLimit,reviewed:rows[0].reviewed,kind:rows[0].kind});
  assert.ok(arenaUsage(next).length>=2);
  const restored=edit(next,{remove:[100],upsert:[[4,rows[4]]]});
  assert.deepEqual(get(restored,4),rows[4]);
  assert.equal(get(next,4),undefined);
});
test('bounds input is strict and schema identity is isolated',async()=>{
  const invalid=[{...rows[0],left:NaN},{...rows[0],right:Infinity},{...rows[0],top:'1'},
    {...rows[0],left:rows[0].left,bottom:rows[0].bottom,right:rows[0].right},
    {...rows[0],extra:true}];
  for(const row of invalid)assert.throws(()=>build([row]));
  assert.throws(()=>edit(build(rows),{remove:[],upsert:[[0,{...rows[0],bottom:NaN}]]}));
  const good=build(rows);
  const bad=clone(wire(good));bad.signature='different-layout';
  await assert.rejects(attach(bad),/schema mismatch/);
});
