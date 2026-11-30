import test from 'node:test';
import assert from 'node:assert/strict';
import {compileSchema} from './schema-runtime.mjs';
import {compileSnapshotBoundary} from './schema-snapshot-boundary.mjs';

const withIterator=(values,iter)=>Object.freeze(Object.defineProperty(values,Symbol.iterator,{
  value:function*(){yield*iter;}
}));
const a={id:'A',xy:withIterator([11,12],[11])};
const b={id:'B',xy:withIterator([99,100],[99,100,101])};
const expectedA={id:'A',xy:[11,12]},expectedB={id:'B',xy:[99,100]};
test('indexed range lengths cannot overlap through custom iterators across storage paths',async()=>{
  for(const packedOccupancy of [false,true]){
    const t=compileSchema({id:'string',xy:'number[]'},undefined,{packedOccupancy,allowFloat64Arrays:true});
    const empty=t.buildPacked([]);
    for(const old of [t.build([a,b]),t.buildPacked([a,b]),t.buildPacked([a,b],{fieldwise:true}),
      t.edit(empty,{remove:[],upsert:[['A',a],['B',b]]},false),
      t.edit(empty,{remove:[],upsert:[['A',a],['B',b]]},true),
      t.edit(empty,{remove:[],upsert:[['A',a],['B',b]]},true,undefined,true)]){
      assert.deepEqual(t.get(old,'A'),expectedA);assert.deepEqual(t.get(old,'B'),expectedB);
      const early=await t.attach(structuredClone(t.wire(old)));
      const next=t.edit(old,{remove:[],upsert:[['B',{id:'B',xy:new Float64Array([200,201])}]]},true);
      const grown=t.edit(next,{remove:[],upsert:[['B',{id:'B',xy:withIterator([6,7,8],[999])}]]},true);
      const late=await t.attach(structuredClone(t.wire(grown)),early);
      const fork=t.edit(old,{remove:['B'],upsert:[['C',{id:'C',xy:[0]}]]},true,undefined,true,true);
      for(const root of [old,early,next,grown,late,fork,t.repack(grown,true)])assert.deepEqual(t.get(root,'A'),expectedA);
      assert.deepEqual(t.get(next,'B').xy,[200,201]);assert.deepEqual(t.get(late,'B').xy,[6,7,8]);
      assert.deepEqual(t.get(early,'B'),expectedB);assert.equal(t.get(fork,'B'),undefined);
      assert.deepEqual(t.get(fork,'C').xy,[0]);
    }
    for(const xy of [new Array(2),[undefined],[Infinity],[NaN],{0:1,length:1}])
      assert.throws(()=>t.buildPacked([{id:'bad',xy}]),TypeError);
  }
});
test('opaque boundary rejects lossy strings and unstable input before publication',async()=>{
  const t=compileSnapshotBoundary({id:'string',name:'string?',xy:'number[]?'});
  const row={id:'\uFFFD',name:'\uFEFF道路/🛣️\0',xy:[-0,2]},expected={...row,xy:[0,2]};
  const old=t.build([row,{id:'',name:'',xy:[]}]);const early=await t.attach(structuredClone(t.wire(old)));
  const project=t.project(['name']);
  for(const bad of ['\uD800','\uDC00','a\uD800b']){
    assert.throws(()=>t.build([row,{...row,id:bad}]),/ill-formed/);
    assert.throws(()=>t.build([{...row,name:bad}]),/ill-formed/);
    assert.throws(()=>t.edit(old,{remove:[],upsert:[['', {...row,id:'',name:bad}]]}),/ill-formed/);
    assert.throws(()=>t.patchScalars(old,[[row.id,{name:bad}]]),/ill-formed/);
    assert.throws(()=>t.get(old,bad),/ill-formed/);assert.throws(()=>project(early,bad),/ill-formed/);
    assert.throws(()=>t.edit(old,{remove:[bad],upsert:[]}),/ill-formed/);
  }
  for(const id of [1,null,undefined,{}])assert.throws(()=>t.get(old,id),TypeError);
  const accessor=Object.defineProperty({...row},'xy',{get(){throw Error('getter called');},enumerable:true});
  const accessorArray=Object.defineProperty([1,2],0,{get(){throw Error('getter called');}});
  for(const input of [accessor,{...row,xy:accessorArray},{...row,xy:new Array(1)},{...row,xy:new Float64Array([1,2])},{...row,xy:[NaN]}])
    assert.throws(()=>t.edit(old,{remove:[],upsert:[[row.id,input]]}),TypeError);
  const source=withIterator([5,6],[100]);const next=t.edit(old,{remove:[],upsert:[[row.id,{...row,xy:source,name:null}]]});
  const late=await t.attach(structuredClone(t.wire(next)),early);
  assert.deepEqual(t.get(late,row.id),{id:row.id,xy:[5,6],name:null});
  assert.deepEqual(project(late,row.id),{name:null});assert.deepEqual(t.get(early,row.id),expected);
  assert.deepEqual(t.get(old,row.id),expected);assert.equal(t.size(next),2);
  assert.deepEqual(t.get(late,''),{id:'',name:'',xy:[]});
  const n=compileSnapshotBoundary({id:'number',xy:'number[]'}),zero=n.build([{id:-0,xy:[0]}]);
  assert.deepEqual(n.get(zero,0),{id:0,xy:[0]});
  for(const id of ['0',0.5,NaN,Infinity])assert.throws(()=>n.get(zero,id),TypeError);
});
