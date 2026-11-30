import test from 'node:test';
import assert from 'node:assert/strict';
import {build,edit,get,payload,attach,scan,scanMixedBlocks,patchScalars} from './schema-lane-runtime.mjs';
import {mixedLane,mixedMetadata,bounds,mixedMatches,validateMixed} from './lane-fixture.mjs';
const mode='schema-mixed-packed-column-bulk-direct-row-occupancy32-fieldwise-proof';
const q=(kind,more={})=>({left:-1e6,bottom:-1e6,right:1e6,top:1e6,kind,reviewedOnly:false,minimumSpeed:0,...more});
function check(s,rows){
  for(let kind=0;kind<4;kind++)for(const more of [{},{reviewedOnly:true},{minimumSpeed:40},{left:0,right:80,top:180},{right:NaN}]){
    const query=q(kind,more),profile={};
    const expected=rows.filter(r=>mixedMatches(r,query)).map(validateMixed).sort((a,b)=>a[0]-b[0]);
    assert.deepEqual(scanMixedBlocks(mode,s,query,profile),expected);
    assert.deepEqual(scan(mode,s,query),expected);
    assert(profile.blockCopies>=0);assert(profile.geometryCopies>=0);
  }
}
test('block geometry validation matches full row oracle across windows, sparse edits, retained readers and forks',async()=>{
  const rows=Array.from({length:2100},(_,id)=>mixedLane(id));
  const long=Array.from({length:10002},(_,i)=>i%14===0?0:i%128-64);
  rows[0]={...rows[0],xy:long,...bounds(long),roadName:'道路/🛣️',connections:[]};
  rows[1]={...rows[1],xy:[-5,-5,-5,-5,0,0],...bounds([-5,-5,-5,-5,0,0]),roadName:'',connections:null};
  // Valid numeric payload with incorrect recorded bounds must still return
  // the same failed geometry-validation tuple where the spatial predicate matches.
  rows[2]={...rows[2],left:rows[2].left-1};
  rows[3]={...rows[3],active:false};
  const old=build(mode,rows),r0=await attach(mode,structuredClone(payload(mode,old).wire));
  check(old,rows);check(r0,rows);
  const moved={...rows[10],xy:[-1,0,2,3,2,3],...bounds([-1,0,2,3,2,3])};
  const fresh={...mixedLane(2100),...mixedMetadata(2100,4)};
  const edited=edit(mode,old,{remove:[32,1024],upsert:[[10,moved],[2100,fresh]]});
  const next=patchScalars(mode,edited,[[11,{reviewed:true,roadName:'é\0',speedLimit:null}]]);
  const expected=rows.filter(r=>r.id!==32&&r.id!==1024).map(r=>r.id===10?moved:r.id===11?{...r,reviewed:true,roadName:'é\0',speedLimit:null}:r).concat(fresh);
  const reader=await attach(mode,structuredClone(payload(mode,next).wire),r0);check(next,expected);check(reader,expected);check(r0,rows);
  const fork=edit(mode,old,{remove:[0],upsert:[[3,{...rows[3],active:true}]]});
  check(fork,rows.filter(r=>r.id!==0).map(r=>r.id===3?{...r,active:true}:r));assert.deepEqual(get(mode,old,0),rows[0]);
});
test('empty table has no output and no geometry copies',()=>{
  const s=build(mode,[]),profile={};assert.deepEqual(scanMixedBlocks(mode,s,q(0),profile),[]);assert.equal(profile.geometryCopies,0);
});
