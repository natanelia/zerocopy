import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena,SharedMap,SharedList,getWorkerData} from '../../dist/shared.js';
import {compileSchema} from './schema-runtime.mjs';
import {compileSnapshotBoundary} from './schema-snapshot-boundary.mjs';

// Arena is exported only in the ephemeral contract-test build, from the
// same module graph as SharedMap/List (no duplicate class identities).
const definition={id:'string',speed:'number',xy:'number[]',name:'string?'};
const row={id:'道路',speed:30,xy:[1,2],name:null};
const changed={...row,speed:60,xy:[3,4,5,6],name:'é'};
const fresh={id:'new',speed:10,xy:[],name:''};
const allocate=()=>({index:new Arena(),list:new Arena()});
const ids=s=>s.data.arenas.map(a=>a.id).sort();
const usage=s=>s.data.arenas.map(a=>[a.id,a.used]).sort((a,b)=>a[0].localeCompare(b[0]));
const structures=s=>({index:s.index,...s.columns});
const copied=s=>getWorkerData(structures(s),{copy:true});
const used=p=>p.arenas.reduce((n,x)=>n+x.copy.byteLength,0);

test('independent table generations leave unrelated owners and default arenas untouched',async()=>{
  const defaultMap=new SharedMap('number').set('ordinary',1),defaultList=new SharedList('number').push(2);
  const defaults=()=>getWorkerData({defaultMap,defaultList},{copy:false}).arenas.map(a=>[a.id,a.used]);
  const beforeDefaults=defaults();
  const a=compileSchema(definition,undefined,{packedOccupancy:true,createArenas:allocate});
  const b=compileSchema(definition,undefined,{packedOccupancy:true,createArenas:allocate});
  const old=a.buildPacked([row],{fieldwise:true}),oldWire=a.wire(old),oldCopy=copied(old);
  const other=b.build(Array.from({length:1000},(_,i)=>({id:'b'+i,speed:i,xy:[i,i+1],name:null})));
  const otherBefore=usage(b.wire(other)),otherIds=ids(b.wire(other));
  assert.equal(ids(oldWire).length,2);assert.equal(otherIds.length,2);
  assert(!ids(oldWire).some(id=>otherIds.includes(id)));
  assert.deepEqual(usage(a.wire(old)),usage(oldWire));assert.equal(used(copied(old)),used(oldCopy));
  const reader=await a.attach(structuredClone(oldWire));
  const edited=a.edit(old,{remove:[],upsert:[[row.id,changed],[fresh.id,fresh]]},true,undefined,true);
  assert.deepEqual(ids(a.wire(edited)),ids(oldWire));
  // Old roots retain values, but copied exports include subsequent allocations
  // in their own generation; do not mistake these bytes for reachable bytes.
  assert(used(copied(old))>used(oldCopy));
  const compacted=a.repack(edited,true);
  assert(!ids(a.wire(compacted)).some(id=>ids(oldWire).includes(id)||otherIds.includes(id)));
  const late=await a.attach(structuredClone(a.wire(compacted)),reader);
  for(const [s,expected] of [[old,row],[reader,row],[edited,changed],[compacted,changed],[late,changed]])assert.deepEqual(a.get(s,row.id),expected);
  assert.deepEqual(a.get(late,fresh.id),fresh);assert.equal(a.get(reader,fresh.id),undefined);
  assert.deepEqual(usage(b.wire(other)),otherBefore);assert.equal(b.size(other),1000);assert.deepEqual(b.get(other,'b999'),{id:'b999',speed:999,xy:[999,1000],name:null});
  assert.deepEqual(defaults(),beforeDefaults);
  // A reset would change the default arena for subsequently created collections.
  assert.deepEqual(getWorkerData({m:new SharedMap('number'),l:new SharedList('number')},{copy:false}).arenas.map(a=>a.id),beforeDefaults.map(a=>a[0]));
  assert.equal(defaultMap.get('ordinary'),1);assert.equal(defaultList.get(0),2);
  const boundary=compileSnapshotBoundary(definition,{createArenas:allocate});
  const h=boundary.build([row]),h2=boundary.edit(h,{remove:[],upsert:[[row.id,changed]]});
  const r=await boundary.attach(structuredClone(boundary.wire(h2)));
  assert.deepEqual(boundary.get(h,row.id),row);assert.deepEqual(boundary.get(r,row.id),changed);
  assert.throws(()=>boundary.patchScalars(r,[]),/read-only/);
});

test('real fixed-capacity index failure after successful column writes preserves all published roots',async()=>{
  const fixed=()=>new Arena({memory:new WebAssembly.Memory({initial:4,maximum:4,shared:true})});
  let pair;
  const a=compileSchema(definition,undefined,{packedOccupancy:true,createArenas:()=>pair={index:fixed(),list:fixed()}});
  const b=compileSchema(definition,undefined,{packedOccupancy:true,createArenas:allocate});
  const other=b.buildPacked([fresh]),otherBefore=usage(b.wire(other));
  const old=a.buildPacked([row]),reader=await a.attach(structuredClone(a.wire(old)));
  const oldDescriptor=copied(old).structures,ends=[pair.index.used,pair.list.used];
  const bytes=[pair.index.buf.slice(65536,ends[0]),pair.list.buf.slice(65536,ends[1])];
  pair.index.alloc(0);pair.index.alloc(pair.index.memory.buffer.byteLength-pair.index.used);
  const mark=pair.list.used;
  // The append-only path writes columns first; index is exhausted at insert.
  assert.throws(()=>a.edit(old,{remove:[],upsert:[[fresh.id,fresh]]},true,undefined,true),WebAssembly.RuntimeError);
  assert(pair.list.used>mark,'at least one column write completed before index failure');
  assert.deepEqual(copied(old).structures,oldDescriptor);
  assert.deepEqual(pair.index.buf.slice(65536,ends[0]),bytes[0]);assert.deepEqual(pair.list.buf.slice(65536,ends[1]),bytes[1]);
  assert.deepEqual(a.get(old,row.id),row);assert.deepEqual(a.get(reader,row.id),row);assert.equal(a.get(old,fresh.id),undefined);
  const late=await a.attach({signature:a.wire(old).signature,data:copied(old)});
  assert.deepEqual(a.get(late,row.id),row);assert.equal(a.size(late),1);
  const recovery=a.patchScalars(old,[[row.id,{speed:80}]]);
  assert.deepEqual(a.get(recovery,row.id),{...row,speed:80});
  assert.deepEqual(a.get(old,row.id),row);
  assert.deepEqual(usage(b.wire(other)),otherBefore);assert.deepEqual(b.get(other,fresh.id),fresh);
});

test('attachment rejects missing, wrong-kind, wrong-codec, extra and oversized index roots before reads',async()=>{
  const a=compileSchema(definition,undefined,{packedOccupancy:true,createArenas:allocate});
  const old=a.buildPacked([row]),good=a.wire(old),reader=await a.attach(structuredClone(good));
  const base=structures(old),{index,...columns}=base;
  const malformed=[
    columns,
    {...base,index:new SharedList('number').push(0)},
    {...base,index:new SharedMap('string').set(row.id,'0')},
    {...base,extra:new SharedList('number')},
    {...base,f1:new SharedMap('number').set('0',30)},
    {...base,index:index.set('extra',0)},
    {...base,f1:new SharedList('number')},
  ];
  for(const roots of malformed){
    const bad={signature:good.signature,data:getWorkerData(roots,{copy:false})};
    await assert.rejects(a.attach(structuredClone(bad)));
    await assert.rejects(a.attach(structuredClone(bad),reader));
    assert.deepEqual(a.get(reader,row.id),row);
  }
  const empty=await a.attach(structuredClone(a.wire(a.buildPacked([]))));
  assert.equal(a.size(empty),0);
  const next=a.patchScalars(old,[[row.id,{speed:60}]]);
  const newer=await a.attach(structuredClone(a.wire(next)),reader);
  assert.equal(a.get(newer,row.id).speed,60);assert.deepEqual(a.get(reader,row.id),row);
});
