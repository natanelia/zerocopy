import test from 'node:test';
import assert from 'node:assert/strict';
import {ViewportIndex,packSpatialSeed} from './editor-viewport-index.mjs';
import {packSharedGrid,SharedBaseViewportIndex} from './shared-viewport-grid.mjs';
const row=(id,left,right,active=true,kind=0)=>({id,left,right,bottom:-64,top:0,active,kind,value:id});
const rows=[row(0,-100,-64),row(1,0,1),row(2,-64,0,false),row(3,-1e7,1e7),row(4,1,2,true,1),row(5,-100,100)];
const queries=[{left:-64,right:0,bottom:-64,top:0,kind:0},{left:1,right:2,bottom:-64,top:0,kind:1},{left:-1e8,right:1e8,bottom:-1e8,top:1e8,kind:0}];
const matches=(r,q)=>r.active&&r.kind===q.kind&&r.left<=q.right&&r.right>=q.left&&r.bottom<=q.top&&r.top>=q.bottom;
test('base sharing, independent overlay, cache invalidation, inclusive bounds, overflow and revision restoration',()=>{
  const base=packSharedGrid(packSpatialSeed(rows),64);
  const a=new SharedBaseViewportIndex(base,rows.length,64,2),b=new SharedBaseViewportIndex(base,rows.length,64,2),direct=new ViewportIndex(64,2);
  const oracle=new Map(rows.map(r=>[r.id,r]));for(const r of rows)direct.upsert(r);
  const check=()=>{
    for(const q of queries){
      const expected=[...oracle.values()].filter(r=>matches(r,q)).map(r=>[r.id,r.value]).sort((a,b)=>a[0]-b[0]);
      for(const index of [a,direct])assert.deepEqual(index.query(q,id=>oracle.get(id),matches,r=>[r.id,r.value]).visible,expected);
      assert(a.cache.size<=2);
    }
    assert.equal(a.rowCount,[...oracle.values()].filter(r=>r.active).length);
    for(const [id,r] of oracle)assert.deepEqual(a.rowFor(id),r.active?Object.fromEntries(['id','left','bottom','right','top','active','kind'].map(f=>[f,r[f]])):undefined);
  };
  // Overlay rows store only the projected fields as in the worker.
  const projection=r=>Object.fromEntries(['id','left','bottom','right','top','active','kind'].map(f=>[f,r[f]]));
  const put=r=>{oracle.set(r.id,r);a.upsert(projection(r));direct.upsert(r);check();};
  const remove=id=>{oracle.delete(id);a.remove(id);direct.remove(id);check();};
  check();put({...row(0,200,201),value:20});put(row(2,-64,0));remove(3);put(row(6,-2,0));put({...row(5,-100,100),value:100});remove(6);put(rows[0]);put(rows[3]);put(rows[2]);check();
  for(const q of queries)assert.deepEqual(b.candidates(q).sort((a,b)=>a-b),rows.filter(r=>matches(r,q)).map(r=>r.id).sort((a,b)=>a-b));
  assert.equal(b.rowCount,rows.filter(r=>r.active).length);
  assert.throws(()=>packSharedGrid(packSpatialSeed([row(4,0,1)]),64),/dense seed/);
  assert.throws(()=>new SharedBaseViewportIndex(base,rows.length+1,64),/invalid shared grid/);
});
