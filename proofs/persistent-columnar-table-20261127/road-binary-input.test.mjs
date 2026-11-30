import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeRoads,decodeRoads} from './road-binary-input.mjs';
import {buildRoadColumns,build,get,edit,payload,attach} from './schema-lane-runtime.mjs';
import {bounds} from './lane-fixture.mjs';
import {compileSchema} from './schema-runtime.mjs';
const mode='schema-mixed-packed-column-bulk-direct-row-occupancy32-fieldwise-proof';
const rows=[null,'','道路\0é🛣️','\uFEFFroad'].map((roadName,id)=>{
  const xy=[id,2,id+0.125,3];
  return {id,kind:id%4,active:id!==1,...bounds(xy),xy,roadName,speedLimit:null,reviewed:false,connections:null};
});
test('binary input preserves full rows, null/empty/UTF8, seed and persistent old roots',async()=>{
  const binary=encodeRoads(rows),source=decodeRoads(binary,rows.length);
  const old=buildRoadColumns(source.n,source.columns),control=build(mode,rows);
  for(const row of rows){
    assert.deepEqual(source.rowAt(row.id),row);
    assert.deepEqual(get(mode,old,row.id),get(mode,control,row.id));
  }
  const seed=source.spatialSeed();assert.equal(seed.length,rows.length*7);
  for(const r of rows)assert.deepEqual(Array.from(seed.subarray(r.id*7,r.id*7+7)),[r.id,r.left,r.bottom,r.right,r.top,+r.active,r.kind]);
  const oldReader=await attach(mode,structuredClone(payload(mode,old).wire));
  const changed={...rows[0],roadName:'changed',xy:[0,2,1,3],...bounds([0,2,1,3])};
  const batch={remove:[1],upsert:[[0,changed]]};
  const next=edit(mode,old,batch),expected=edit(mode,control,batch);
  const reader=await attach(mode,structuredClone(payload(mode,next).wire),oldReader);
  for(const r of rows){assert.deepEqual(get(mode,reader,r.id),get(mode,expected,r.id));assert.deepEqual(get(mode,oldReader,r.id),r);}
  source.columns.xy.data[0]=99;source.columns.roadName.values[2]='changed scratch';
  assert.deepEqual(get(mode,old,0),rows[0]);assert.deepEqual(get(mode,old,2),rows[2]);
});
test('reject malformed binary dimensions, offsets, flags, geometry and UTF8',()=>{
  const good=encodeRoads(rows),n=rows.length,coords=rows.reduce((s,r)=>s+r.xy.length,0);
  const offsets=24+32*n+8*coords,flags=offsets+8*(n+1),labels=flags+3*n;
  function bad(write){const copy=good.slice(0);write(new DataView(copy));assert.throws(()=>decodeRoads(copy,n));}
  assert.throws(()=>decodeRoads(good,n+1));assert.throws(()=>decodeRoads(good.slice(0,-1),n));
  bad(v=>v.setUint32(0,0,true));bad(v=>v.setUint32(12,0xffffffff,true));
  bad(v=>v.setUint32(offsets+4,0xffffffff,true));bad(v=>v.setUint8(flags,9));
  bad(v=>v.setUint8(flags+n,2));bad(v=>v.setUint8(flags+2*n,2));
  bad(v=>v.setFloat64(24+32*n,NaN,true));bad(v=>v.setUint8(labels,0xff));
  assert.throws(()=>encodeRoads([{...rows[0],roadName:'\ud800'}]));
  assert.throws(()=>encodeRoads([{...rows[0],speedLimit:20}]));
});
test('dense schema builder rejects invalid counts, missing columns, duplicate keys and noncanonical nulls',()=>{
  const schema=compileSchema({id:'number',label:'string?',xy:'number[]?'});
  const make=()=>({id:{values:Float64Array.of(1,2)},label:{values:['','x'],present:[false,true]},xy:{values:Float64Array.of(0,0),counts:Float64Array.of(0,2),data:Float64Array.of(1,2),present:[false,true]}});
  const s=schema.buildDenseColumns(2,make());
  assert.deepEqual(schema.get(s,1),{id:1,label:null,xy:null});
  assert.deepEqual(schema.get(s,2),{id:2,label:'x',xy:[1,2]});
  for(const mutate of [c=>delete c.label,c=>c.id.values[1]=1,c=>c.label.values[0]='bad',c=>c.xy.counts[0]=1,c=>c.xy.data[0]=Infinity]){
    const c=make();mutate(c);assert.throws(()=>schema.buildDenseColumns(2,c),TypeError);
  }
});
