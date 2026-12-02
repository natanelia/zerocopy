import test from 'node:test';
import assert from 'node:assert/strict';
import {compileSnapshotBoundary} from './schema-snapshot-boundary.mjs';

for(const splitValidation of ['split','warm'])test('diagnostic retains validation and snapshots: '+splitValidation,async()=>{
  const profiles=[];
  const t=compileSnapshotBoundary({id:'string',xy:'number[]',name:'string?',reviewed:'boolean'},{packedFlags:true,onEditPhase:p=>profiles.push(p),splitValidation});
  const a={id:'道路',xy:[1,2],name:null,reviewed:false},b={id:'🛣️',xy:[3,4],name:'road',reviewed:true};
  const old=t.build([a,b]);
  for(const batch of [
    {remove:[],upsert:[[a.id,b]]},
    {remove:[],upsert:[[a.id,{...a,xy:[NaN]}]]},
    {remove:[],upsert:[[a.id,a],[a.id,a]]},
    {remove:[a.id],upsert:[[a.id,a]]},
    {remove:['missing'],upsert:[]},
  ])assert.throws(()=>t.edit(old,batch));
  assert.equal(profiles.length,0);
  const changed={...a,xy:[5,6,7,8]},c={...b,id:'new'};
  const next=t.edit(old,{remove:[b.id],upsert:[[a.id,changed],[c.id,c]]});
  const reader=await t.attach(structuredClone(t.wire(next)));
  assert.deepEqual(t.get(old,a.id),a);assert.deepEqual(t.get(old,b.id),b);
  for(const root of [next,reader]){
    assert.deepEqual(t.get(root,a.id),changed);
    assert.deepEqual(t.get(root,c.id),c);
    assert.equal(t.get(root,b.id),undefined);
  }
  assert.throws(()=>t.edit(reader,{remove:[],upsert:[]}),/read-only/);
  assert.equal(profiles.length,1);
  for(const k of ['deletionLookupMs','ownedRowValidationMs','prewarmMs','upsertLookupMs'])assert(Number.isFinite(profiles[0][k])&&profiles[0][k]>=0);
});
