import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {configureMemory} from '../../dist/shared.js';
import {encodeRoads,decodeRoads} from './road-binary-input.mjs';
import {buildRoadColumns,get,edit,payload,attach} from './schema-lane-runtime.mjs';
import {bounds,digest} from './lane-fixture.mjs';

const mode='schema-mixed-packed-column-bulk-direct-row-occupancy32-fieldwise-proof';

test('all exclusively owned binary input stores may be detached after construction',async()=>{
  configureMemory({maximumBytes:512*1024*1024});
  const rows=JSON.parse(readFileSync('road-input/roads-10000.json','utf8'));
  const n=rows.length;assert.equal(n,10000);
  const raw=encodeRoads(rows),source=decodeRoads(raw,n);
  const old=buildRoadColumns(n,source.columns);
  const oldWire=payload(mode,old).wire;
  const early=await attach(mode,structuredClone(oldWire));
  const expected=await digest(n,i=>rows[i]);
  assert.equal(await digest(n,i=>get(mode,early,i)),expected);
  const buffers=new Set([raw]);
  for(const column of Object.values(source.columns))for(const value of Object.values(column))
    if(ArrayBuffer.isView(value)&&value.buffer instanceof ArrayBuffer&&value.buffer.byteLength>0)buffers.add(value.buffer);
  assert.equal(buffers.size,6);
  const byteLength=[...buffers].reduce((sum,b)=>sum+b.byteLength,0);
  assert.equal(byteLength,raw.byteLength+5*n*8);
  // Only transfer exclusively owned decoder input; no published arena is transferred.
  structuredClone([...buffers],{transfer:[...buffers]});
  for(const buffer of buffers)assert.equal(buffer.byteLength,0);
  source.columns.roadName.values.fill('poisoned source');
  source.columns.active.values.fill(false);
  source.columns.roadName.present.fill(false);
  assert.equal(await digest(n,i=>get(mode,old,i)),expected);
  assert.equal(await digest(n,i=>get(mode,early,i)),expected);
  const xy=rows[0].xy.slice();xy[0]+=0.25;
  const changed={...rows[0],xy,...bounds(xy),roadName:'edited after detach'};
  const next=edit(mode,old,{remove:[1],upsert:[[0,changed]]});
  const nextWire=payload(mode,next).wire;
  const updated=await attach(mode,structuredClone(nextWire),early);
  const lateOld=await attach(mode,structuredClone(oldWire));
  const lateNew=await attach(mode,structuredClone(nextWire));
  assert.equal(await digest(n,i=>get(mode,lateOld,i)),expected);
  assert.equal(await digest(n,i=>get(mode,early,i)),expected);
  assert.equal(get(mode,updated,1),undefined);
  assert.equal(get(mode,lateNew,1),undefined);
  const expectedNext=await digest(n-1,i=>i===0?changed:rows[i+1]);
  for(const reader of [next,updated,lateNew])assert.equal(await digest(n-1,i=>get(mode,reader,i===0?0:i+1)),expectedNext);
  console.log(JSON.stringify({n,detachedBuffers:buffers.size,detachedBackingBytes:byteLength,verified:true}));
});
