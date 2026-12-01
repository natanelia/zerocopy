import test from 'node:test';
import assert from 'node:assert/strict';
import {compileSnapshotBoundary} from './schema-snapshot-boundary.mjs';
import {SharedMap} from '../../dist/shared.js';
import {packSpatialSeed,spatialFields} from './editor-viewport-index.mjs';
import {packSharedGrid,SharedBaseViewportIndex} from './shared-viewport-grid.mjs';
import {jsonSpatialRow,refreshSpatialMembership} from './spatial-membership.mjs';
import {key,mixedMatches,validateMixed,bounds} from './lane-fixture.mjs';

const definition={id:'number',kind:'number',active:'boolean',left:'number',bottom:'number',right:'number',top:'number',xy:'number[]',roadName:'string?',speedLimit:'number?',reviewed:'boolean',connections:'number[]?'};
const row=(id,xy,active=true,kind=0)=>({id,kind,active,...bounds(xy),xy,roadName:'道路',speedLimit:30,reviewed:false,connections:[1]});
const initial=[row(0,[0,0,5,5,10,10]),row(1,[20,20,30,30],false),row(2,[-1e6,0,1e6,10])];
const projected=r=>r===undefined?undefined:Object.fromEntries(spatialFields.map(f=>[f,r[f]]));
const queries=[{left:-20,bottom:-20,right:40,top:40,kind:0},{left:100,bottom:100,right:200,top:200,kind:1},{left:-2e6,bottom:-2e6,right:2e6,top:2e6,kind:0}].flatMap(q=>[false,true].map(reviewedOnly=>({...q,reviewedOnly,minimumSpeed:0})));
for(const mode of ['json','columnar'])test('checked spatial projection, cache and historical roots: '+mode,()=>{
  const t=compileSnapshotBoundary(definition,{packedFlags:true});
  const old=mode==='json'?new SharedMap('object').setMany(initial.map(r=>[key(r.id),r])):t.build(initial);
  const read=mode==='json'?(s,id)=>s.get(key(id)):t.get;
  const select=mode==='json'?(s,id)=>jsonSpatialRow(s.getView(key(id))):t.project(spatialFields);
  const edit=mode==='json'?(s,b)=>s.deleteMany(b.remove.map(key)).setMany(b.upsert.map(([id,r])=>[key(id),r])):t.edit;
  const index=new SharedBaseViewportIndex(packSharedGrid(packSpatialSeed(initial),64),initial.length,64,16);
  const oracle=new Map(initial.map(r=>[r.id,r]));
  let root=old;
  function check(){
    for(let id=0;id<4;id++){
      const expected=oracle.get(id);
      assert.deepEqual(select(root,id),projected(expected));
      assert.deepEqual(index.rowFor(id),expected?.active?projected(expected):undefined);
      assert.deepEqual(read(old,id),initial[id]);
    }
    for(const q of queries){
      const expected=[...oracle.values()].filter(r=>mixedMatches(r,q)).map(validateMixed).sort((a,b)=>a[0]-b[0]);
      assert.deepEqual(index.query(q,id=>read(root,id),mixedMatches,validateMixed).visible,expected);
    }
  }
  function apply(remove,upsert){
    const b={remove,upsert};root=edit(root,b);
    for(const id of remove)oracle.delete(id);
    for(const [id,r] of upsert)oracle.set(id,r);
    refreshSpatialMembership(index,[...remove,...upsert.map(([id])=>id)],id=>select(root,id));
    check();
  }
  check();assert(index.cache.has(0));
  // Interior vertex moves without changing the bbox; cached full row must refresh.
  apply([],[[0,{...initial[0],xy:[0,0,0,0,10,10]}]]);
  apply([],[[0,{...oracle.get(0),reviewed:true}]]);
  apply([],[[0,row(0,[120,120,130,130],true,1)],[1,{...initial[1],active:true}]]);
  apply([2],[[3,row(3,[2,2,3,3])]]);
  apply([3],[[2,initial[2]],[0,initial[0]],[1,initial[1]]]);
  const before=index.rowFor(0);
  assert.throws(()=>refreshSpatialMembership(index,[0],()=>projected(initial[1])),/Expected values/);
  assert.deepEqual(index.rowFor(0),before);
});
