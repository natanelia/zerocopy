import test from 'node:test';
import assert from 'node:assert/strict';
import {compileSchema} from './schema-runtime.mjs';
test('scalar patches preserve nullable values, unchanged roots, forks and reader snapshots',async()=>{
  for(const packedOccupancy of [false,true]){
    const t=compileSchema({id:'number',reviewed:'boolean',name:'string?',speed:'number?',xy:'number[]'},undefined,{packedOccupancy});
    const a={id:1,reviewed:false,name:'道路',speed:20,xy:[1,2]},b={id:2,reviewed:true,name:null,speed:null,xy:[]};
    const old=t.buildPacked([a,b]),reader=await t.attach(structuredClone(t.wire(old)));
    assert.equal(t.getScalar(old,1,'reviewed'),false);
    assert.equal(t.getScalar(old,99,'reviewed'),undefined);
    assert.throws(()=>t.getScalar(old,1,'xy'),TypeError);
    const usage=()=>t.arenaUsage(old).map(x=>x.used);
    const before=usage();
    for(const bad of [[[1,{reviewed:true}],[2,{speed:NaN}]],[[1,{reviewed:true}],[1,{name:'x'}]],[[99,{name:'x'}]],[[1,{id:3}]],[[1,{xy:[3]}]],[[1,{reviewed:null}]],[[1,{unknown:true}]]]){
      assert.throws(()=>t.patchScalars(old,bad));assert.deepEqual(usage(),before);
    }
    assert.equal(t.patchScalars(old,[[1,{reviewed:false}]]),old);
    const next=t.patchScalars(old,[[1,{reviewed:true,name:null,speed:-0}],[2,{name:'é 🌏',speed:40}]]);
    assert.equal(next.index,old.index);for(const r of ['occupied','f0','f4','f4n','f4a'])assert.equal(next.columns[r],old.columns[r]);
    const attached=await t.attach(structuredClone(t.wire(next)),reader);
    assert.deepEqual(t.get(attached,1),{...a,reviewed:true,name:null,speed:0});
    assert.deepEqual(t.get(attached,2),{...b,name:'é 🌏',speed:40});
    assert.deepEqual(t.get(reader,1),a);assert.deepEqual(t.get(reader,2),b);
    const fork=t.patchScalars(old,[[1,{speed:60}]]);assert.deepEqual(t.get(fork,1),{...a,speed:60});
    const deleted=t.edit(next,{remove:[2],upsert:[]});assert.throws(()=>t.patchScalars(deleted,[[2,{reviewed:false}]]));
    assert.deepEqual(t.get(t.repack(deleted,true),1),t.get(next,1));
  }
});
