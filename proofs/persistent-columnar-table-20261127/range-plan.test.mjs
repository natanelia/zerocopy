import test from 'node:test';
import assert from 'node:assert/strict';
import {compileSchema} from './schema-runtime.mjs';
import {compileSnapshotBoundary} from './schema-snapshot-boundary.mjs';

const definition={id:'string',xy:'number[]?',other:'number[]',reviewed:'boolean'};
const a={id:'道路',xy:[1,2],other:[9],reviewed:false};
const b={id:'b',xy:null,other:[],reviewed:true};
const c={id:'c',xy:[],other:[8,7],reviewed:true};
const rows=[a,b,c],d={...b,id:'d',xy:[0,4],other:[6,5]};
const batches=[
  {remove:[],upsert:[[a.id,{...a,xy:[3,4],other:[9]}],['b',{...b,xy:[],other:[1,2]}],['c',{...c,xy:null,other:[]}]]},
  {remove:['b'],upsert:[[a.id,{...a,xy:null,other:[2,3,4]}],['d',d]]},
  {remove:[],upsert:[['e',{...d,id:'e',xy:[],other:[]}]]},
  {remove:[],upsert:[[a.id,{...a,xy:[-0,5],other:[9]}],['d',{...d,xy:[0,4],other:[6,5]}]]},
  {remove:[],upsert:[]},
];
test('single-pass ranges match the original with reused slots, multiple arrays and old reader roots',async()=>{
  const left=compileSchema(definition,undefined,{packedOccupancy:true,packedFlags:true});
  const right=compileSchema(definition,undefined,{packedOccupancy:true,packedFlags:true,singlePassRanges:true});
  let x=left.buildPacked(rows),y=right.buildPacked(rows);
  const old=await right.attach(structuredClone(right.wire(y)));
  let previous=old;
  for(const batch of batches){
    x=left.edit(x,batch,true,undefined,true,true);y=right.edit(y,batch,true,undefined,true,true);
    previous=await right.attach(structuredClone(right.wire(y)),previous);
    assert.equal(left.slotCount(x),right.slotCount(y));
    for(const id of [a.id,'b','c','d','e']){
      assert.deepEqual(right.get(y,id),left.get(x,id));
      assert.deepEqual(right.get(previous,id),left.get(x,id));
    }
  }
  for(const row of rows)assert.deepEqual(right.get(old,row.id),row);
});
test('owned range edits retain capture, validation, bulk append and reader restrictions',async()=>{
  const profiles=[];
  const t=compileSnapshotBoundary(definition,{denseBuild:true,packedFlags:true,singlePassRanges:true,onEditPhase:p=>profiles.push(p)});
  const old=t.build(rows);
  for(const batch of [
    {remove:[],upsert:[[a.id,{...a,xy:[NaN]}]]},
    {remove:[],upsert:[[a.id,a],[a.id,a]]},
    {remove:['missing'],upsert:[]},
  ])assert.throws(()=>t.edit(old,batch));
  assert.equal(profiles.length,0);
  const next=t.edit(old,{remove:[],upsert:[[a.id,{...a,xy:[-0,6,7],other:[]}]]});
  const added=t.edit(next,{remove:[],upsert:[['d',d]]});
  const reader=await t.attach(structuredClone(t.wire(added)));
  assert.deepEqual(t.get(reader,a.id),{...a,xy:[0,6,7],other:[]});
  assert.deepEqual(t.get(reader,'d'),d);
  assert.deepEqual(t.get(old,a.id),a);
  assert.equal(t.get(old,'d'),undefined);
  assert.equal(profiles[0].path,'sparse-plan');assert.equal(profiles[1].path,'bulk-append');
  for(const profile of profiles)for(const key of ['sizePayloadMs','planMs'])assert(Number.isFinite(profile[key])&&profile[key]>=0);
  assert.throws(()=>t.edit(reader,{remove:[],upsert:[]}),/read-only/);
});
