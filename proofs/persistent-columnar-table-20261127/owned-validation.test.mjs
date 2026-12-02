import test from 'node:test';
import assert from 'node:assert/strict';
import {compileSnapshotBoundary} from './schema-snapshot-boundary.mjs';
import {compileSchema} from './schema-runtime.mjs';

const definition={id:'string',name:'string?',xy:'number[]?',active:'boolean',n:'number'};
const a={id:'道路',name:'🛣️',xy:[0,2],active:true,n:1};
const b={id:'b',name:null,xy:null,active:false,n:2};
const changed={...a,xy:[0,3,4],name:'改',n:0};
const c={...b,id:'c',xy:[]};
test('captured validation preserves replacement, fork, retained attachment and rejection contracts',async()=>{
  for(const capturedValidation of [false,true]){
    const t=compileSnapshotBoundary(definition,{packedFlags:true,denseBuild:true,capturedValidation});
    const old=t.build([a,b]);const early=await t.attach(structuredClone(t.wire(old)));
    const badAccessor=Object.defineProperty({...a},'n',{enumerable:true,get(){throw Error('getter invoked');}});
    const badArray=Object.defineProperty([1,2],0,{get(){throw Error('getter invoked');}});
    const invalid=[{...a,n:NaN},{...a,active:1},{...a,name:'\uD800'},{...a,xy:new Array(2)},
      {...a,xy:badArray},{...a,xy:new Float64Array([1,2])},badAccessor,{...a,extra:true}];
    for(const row of invalid)assert.throws(()=>t.edit(old,{remove:[],upsert:[[a.id,row]]}),TypeError);
    assert.throws(()=>t.edit(old,{remove:[],upsert:[[b.id,a]]}),TypeError);
    assert.throws(()=>t.edit(old,{remove:[a.id],upsert:[[a.id,a]]}),/duplicate/);
    assert.throws(()=>t.edit(old,{remove:[],upsert:[[a.id,a],[a.id,a]]}),/duplicate/);
    const source=[-0,3,4];Object.defineProperty(source,Symbol.iterator,{value(){throw Error('iterator invoked');}});
    const next=t.edit(old,{remove:['b'],upsert:[[a.id,{...changed,xy:source}],['c',c]]});
    source[1]=900;
    const late=await t.attach(structuredClone(t.wire(next)),early);
    const fork=t.edit(old,{remove:[],upsert:[[b.id,{...b,n:9}]]});
    for(const root of [next,late]){assert.deepEqual(t.get(root,a.id),changed);assert.deepEqual(t.get(root,'c'),c);assert.equal(t.get(root,'b'),undefined);}
    for(const root of [old,early]){assert.deepEqual(t.get(root,a.id),a);assert.deepEqual(t.get(root,'b'),b);assert.equal(t.get(root,'c'),undefined);}
    assert.equal(t.get(fork,'b').n,9);assert.deepEqual(t.get(fork,a.id),a);
    assert.throws(()=>t.edit(late,{remove:[],upsert:[]}),/read-only/);
    const foreign=compileSnapshotBoundary(definition,{capturedValidation:true});
    assert.throws(()=>foreign.edit(old,{remove:[],upsert:[]}),/foreign/);
  }
});
test('raw schema default still checks every unrecognized row',()=>{
  const t=compileSchema(definition);const old=t.buildPacked([a,b]);
  for(const row of [{...a,n:NaN},{...a,xy:[Infinity]},{...a,active:1},{...a,extra:true}])
    assert.throws(()=>t.edit(old,{remove:[],upsert:[[a.id,row]]}),TypeError);
  assert.deepEqual(t.get(old,a.id),a);
});
