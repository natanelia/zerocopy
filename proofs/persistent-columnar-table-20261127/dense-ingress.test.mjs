import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena} from '../../dist/shared.js';
import {compileSnapshotBoundary} from './schema-snapshot-boundary.mjs';

const definition={id:'string',quantity:'number',active:'boolean?',note:'string?',samples:'number[]?',other:'number[]'};
const row={id:'道路/📦',quantity:0,active:false,note:'é\0',samples:[0,2],other:[]};
const second={id:'',quantity:3,active:null,note:null,samples:null,other:[4,5]};
const arenas=()=>({index:new Arena(),list:new Arena()});
const compile=denseBuild=>compileSnapshotBoundary(definition,{createArenas:arenas,packedFlags:true,denseBuild});

test('owned dense capture matches row capture with forks and shared/copied attachments',async()=>{
  const a=compile(false),b=compile(true);
  for(const rows of [[],[row,second],Array.from({length:37},(_,i)=>({...row,id:'r'+i,active:i%3===0?null:i%2===0,samples:i%5===0?null:[i,i+1],other:[i]}))]){
    const old=a.build(rows),next=b.build(rows);
    assert.equal(a.size(old),b.size(next));
    assert.equal(a.wire(old).signature,b.wire(next).signature);
    const attached=await a.attach(structuredClone(b.wire(next)));
    const copied=await b.attach(structuredClone(a.wire(old,{copy:true})));
    for(const r of rows)for(const got of [a.get(old,r.id),b.get(next,r.id),a.get(attached,r.id),b.get(copied,r.id)])assert.deepEqual(got,r);
    if(rows.length){
      const r=rows[0],changed={...r,quantity:88,samples:[7,8,9]};
      const edit=b.edit(next,{remove:[],upsert:[[r.id,changed]]});
      const reader=await b.attach(structuredClone(b.wire(edit)),copied);
      assert.deepEqual(b.get(reader,r.id),changed);
      assert.deepEqual(b.get(next,r.id),r);
      assert.deepEqual(b.get(copied,r.id),r);
      assert.throws(()=>b.edit(reader,{remove:[],upsert:[]}),/read-only/);
    }
  }
});

test('dense capture rejects invalid data before allocating persistent arenas',()=>{
  let allocations=0;
  const b=compileSnapshotBoundary(definition,{packedFlags:true,denseBuild:true,createArenas:()=>{allocations++;return arenas();}});
  const getter=Object.defineProperty({...row},'note',{enumerable:true,get(){throw Error('getter invoked');}});
  const arrayGetter=Object.defineProperty([1],0,{get(){throw Error('getter invoked');}});
  const invalid=[[row,row],[{...row,id:'\uD800'}],[{...row,note:'\uDC00'}],[{...row,quantity:Infinity}],[{...row,active:1}],[{...row,samples:new Array(1)}],[{...row,samples:arrayGetter}],[{...row,samples:new Float64Array([1])}],[{...row,other:null}],[{...row,other:[NaN]}],[{...row,extra:1}],[getter],new Array(1)];
  for(const rows of invalid)assert.throws(()=>b.build(rows),TypeError);
  assert.equal(allocations,0);
  const old=b.build([row]);assert.deepEqual(b.get(old,row.id),row);assert.equal(allocations,1);
});

test('dense ingress captures indexed values once, not iterators or later proxy mutations',()=>{
  const b=compile(true);
  const source=[-0,2];source[Symbol.iterator]=()=>{throw Error('iterator invoked');};
  const earlier={...row,quantity:-0,samples:source};
  const later=new Proxy(second,{getOwnPropertyDescriptor(target,key){
    source[0]=99;earlier.quantity=99;
    return Reflect.getOwnPropertyDescriptor(target,key);
  }});
  const rows=[earlier,later];rows[Symbol.iterator]=()=>{throw Error('iterator invoked');};
  const snapshot=b.build(rows);
  assert.deepEqual(b.get(snapshot,row.id),row);
  assert.deepEqual(b.get(snapshot,second.id),second);
  const n=compileSnapshotBoundary({id:'number',value:'number?'},{denseBuild:true,packedFlags:true,createArenas:arenas});
  assert.deepEqual(n.get(n.build([{id:-0,value:-0}]),0),{id:0,value:0});
  assert.throws(()=>n.build([{id:0.5,value:0}]),TypeError);
});
