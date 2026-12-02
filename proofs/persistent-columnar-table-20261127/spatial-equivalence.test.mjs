import test from 'node:test';
import assert from 'node:assert/strict';
import {SharedMap} from '../../dist/shared.js';
import {compileSnapshotBoundary} from './schema-snapshot-boundary.mjs';
import {packSpatialSeed,spatialFields} from './editor-viewport-index.mjs';
import {packSharedGrid,SharedBaseViewportIndex} from './shared-viewport-grid.mjs';
import {jsonSpatialRow} from './spatial-membership.mjs';
import {refreshSpatialMembershipEquivalent} from './spatial-equivalence.mjs';
import {bounds,mixedMatches,validateMixed,key} from './lane-fixture.mjs';

const definition={id:'number',kind:'number',active:'boolean',left:'number',bottom:'number',right:'number',top:'number',xy:'number[]',roadName:'string?',speedLimit:'number?',reviewed:'boolean',connections:'number[]?'};
const row=(id,xy,{active=true,kind=0,reviewed=false,speedLimit=30}={})=>({
  id,kind,active,...bounds(xy),xy,roadName:'道路',speedLimit,reviewed,connections:[1,2],
});
const initial=[
  row(0,[0,0,5,5,10,10]),
  row(1,[20,20,25,25,30,30],{active:false}),
  row(2,[40,40,45,45,50,50],{kind:1}),
];
const q0={left:-5,bottom:-5,right:15,top:15,kind:0,reviewedOnly:false,minimumSpeed:0};
const expected=(oracle,q)=>[...oracle.values()].filter(r=>mixedMatches(r,q)).map(validateMixed).sort((a,b)=>a[0]-b[0]);

for(const mode of ['json','columnar'])test('equivalent spatial refresh preserves correctness and cache invalidation: '+mode,()=>{
  const table=compileSnapshotBoundary(definition,{packedFlags:true});
  const projection=table.project(spatialFields);
  let root=mode==='json'
    ?new SharedMap('object').setMany(initial.map(r=>[key(r.id),r]))
    :table.build(initial);
  const read=(snapshot,id)=>mode==='json'?snapshot.get(key(id)):table.get(snapshot,id);
  const readSpatial=(snapshot,id)=>mode==='json'?jsonSpatialRow(snapshot.getView(key(id))):projection(snapshot,id);
  const edit=(snapshot,{remove=[],upsert=[]})=>{
    if(mode!=='json')return table.edit(snapshot,{remove,upsert});
    let next=snapshot;
    if(remove.length)next=next.deleteMany(remove.map(key));
    if(upsert.length)next=next.setMany(upsert.map(([id,r])=>[key(id),r]));
    return next;
  };
  const oldRoot=root,oracle=new Map(initial.map(r=>[r.id,r]));
  const index=new SharedBaseViewportIndex(packSharedGrid(packSpatialSeed(initial),64),initial.length,64,32);
  const runQuery=q=>{
    const result=index.query(q,id=>read(root,id),mixedMatches,validateMixed);
    assert.deepEqual(result.visible,expected(oracle,q));
    return result.visible;
  };
  const refresh=ids=>refreshSpatialMembershipEquivalent(index,ids,id=>readSpatial(root,id));

  // Prime a full-row cache entry, then change only fields excluded from the
  // spatial projection. Membership stays on the shared base; cached content
  // must be invalidated and reloaded.
  runQuery(q0);
  assert(index.cache.has(0));
  const metadata={...oracle.get(0),reviewed:true,speedLimit:60};
  root=edit(root,{upsert:[[0,metadata]]});oracle.set(0,metadata);
  const metaStats=refresh([0]);
  assert.equal(metaStats.equivalent,1);assert.equal(metaStats.upserted,0);assert.equal(metaStats.removed,0);assert.equal(metaStats.invalidatedCached,1);
  assert.equal(index.shadow.size,0);assert.equal(index.rows.size,0);assert.equal(index.cache.has(0),false);
  const reviewedQuery={...q0,reviewedOnly:true,minimumSpeed:50};
  assert.deepEqual(runQuery(reviewedQuery).map(r=>r[0]),[0]);
  assert.equal(index.cache.get(0).row.reviewed,true);
  assert.deepEqual(read(oldRoot,0),initial[0]);

  // An interior geometry edit can change validation output without changing
  // the indexed bounds. It must not create a shadow row, but it must invalidate
  // the cached full geometry.
  const beforeGeometry=oracle.get(0),geometry={...beforeGeometry,xy:[0,0,0,0,10,10]};
  root=edit(root,{upsert:[[0,geometry]]});oracle.set(0,geometry);
  const geometryStats=refresh([0]);
  assert.equal(geometryStats.equivalent,1);assert.equal(geometryStats.upserted,0);
  assert.equal(geometryStats.invalidatedCached,1);assert.equal(index.shadow.size,0);
  assert.equal(index.cache.has(0),false);
  assert.equal(runQuery(reviewedQuery)[0][2],1);

  // A true spatial change updates the overlay and moves query membership.
  const moved={...oracle.get(0),kind:1,xy:[100,100,105,105,110,110],...bounds([100,100,105,105,110,110])};
  root=edit(root,{upsert:[[0,moved]]});oracle.set(0,moved);
  const moveStats=refresh([0]);
  assert.equal(moveStats.upserted,1);assert.equal(moveStats.equivalent,0);
  assert.deepEqual(index.rowFor(0),Object.fromEntries(spatialFields.map(f=>[f,moved[f]])));
  assert.equal(index.shadow.has(0),true);
  assert.deepEqual(runQuery(reviewedQuery).map(r=>r[0]),[]);
  const movedQuery={left:99,bottom:99,right:111,top:111,kind:1,reviewedOnly:true,minimumSpeed:50};
  assert.deepEqual(runQuery(movedQuery).map(r=>r[0]),[0]);

  // Inactive -> active, active -> inactive, insertion, and deletion all update
  // membership rather than taking the equivalent fast path.
  const activated={...oracle.get(1),active:true};
  root=edit(root,{upsert:[[1,activated]]});oracle.set(1,activated);
  assert.equal(refresh([1]).upserted,1);
  const row1Query={left:19,bottom:19,right:31,top:31,kind:0,reviewedOnly:false,minimumSpeed:0};
  assert.deepEqual(runQuery(row1Query).map(r=>r[0]),[1]);
  const deactivated={...oracle.get(1),active:false};
  root=edit(root,{upsert:[[1,deactivated]]});oracle.set(1,deactivated);
  assert.equal(refresh([1]).removed,1);
  assert.deepEqual(runQuery(row1Query).map(r=>r[0]),[]);

  const inserted=row(3,[60,60,65,65,70,70]);
  root=edit(root,{upsert:[[3,inserted]]});oracle.set(3,inserted);
  assert.equal(refresh([3]).upserted,1);
  const insertedQuery={left:59,bottom:59,right:71,top:71,kind:0,reviewedOnly:false,minimumSpeed:0};
  assert.deepEqual(runQuery(insertedQuery).map(r=>r[0]),[3]);
  root=edit(root,{remove:[3]});oracle.delete(3);
  assert.equal(refresh([3]).removed,1);
  assert.deepEqual(runQuery(insertedQuery).map(r=>r[0]),[]);

  // Identity and duplicate failures are detected before any index mutation.
  runQuery(reviewedQuery);
  const before={rows:index.rows.size,shadow:index.shadow.size,cache:[...index.cache.keys()].sort(),row:index.rowFor(0)};
  assert.throws(()=>refreshSpatialMembershipEquivalent(index,[0,2],id=>id===0?readSpatial(root,0):{...readSpatial(root,2),id:999}),/Expected values/);
  assert.throws(()=>refreshSpatialMembershipEquivalent(index,[0,0],id=>readSpatial(root,id)),/duplicate changed id/);
  assert.equal(index.rows.size,before.rows);assert.equal(index.shadow.size,before.shadow);
  assert.deepEqual([...index.cache.keys()].sort(),before.cache);assert.deepEqual(index.rowFor(0),before.row);
  assert.deepEqual(read(oldRoot,0),initial[0]);
});
