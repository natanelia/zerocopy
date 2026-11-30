import test from 'node:test';
import assert from 'node:assert/strict';
import {ViewportIndex,packSpatialSeed,hydrateSpatialSeed} from './editor-viewport-index.mjs';
const row=(id,left,right,active=true)=>({id,left,right,bottom:-64,top:0,active,kind:0,value:id});
const q={left:-64,right:0,bottom:-64,top:0,kind:0};
const matches=(r,q)=>r.active&&r.kind===q.kind&&r.left<=q.right&&r.right>=q.left&&r.bottom<=q.top&&r.top>=q.bottom;
test('inclusive edges, negative cells, overflow, mutation and bounded cache',()=>{
  const index=new ViewportIndex(64,2),rows=new Map();
  const put=r=>{rows.set(r.id,r);index.upsert(r);};
  const remove=id=>{rows.delete(id);index.remove(id);};
  const check=(query=q)=>assert.deepEqual(index.query(query,id=>rows.get(id),matches,r=>[r.id,r.value]).visible,[...rows.values()].filter(r=>matches(r,query)).map(r=>[r.id,r.value]).sort((a,b)=>a[0]-b[0]));
  for(const r of [row(1,-100,-64),row(2,0,1),row(3,-100,100),row(4,-1e7,1e7),row(5,1,2),row(6,-64,0,false)])put(r);
  check();check();assert.equal(index.cache.size,2);
  put({...row(2,100,101),value:42});check();
  put({...row(1,-100,-64),value:99});check();
  remove(4);check();put(row(4,-1,0));check();put(row(3,-100,100,false));check();
  check({...q,left:-1e8,right:1e8});
});

test('shared import seed hydrates the same grid and rejects malformed buffers',()=>{
  const rows=[row(1,-100,-64),row(2,0,1),row(3,-64,0,false),row(4,-1e7,1e7)];
  const seed=packSpatialSeed(rows),direct=new ViewportIndex(),seeded=new ViewportIndex();
  for(const {id,left,bottom,right,top,active,kind} of rows)direct.upsert({id,left,bottom,right,top,active,kind});
  hydrateSpatialSeed(seeded,seed,rows.length);
  assert.deepEqual(seeded.rows,direct.rows);assert.deepEqual(seeded.cells,direct.cells);
  assert.deepEqual(seeded.overflow,direct.overflow);
  assert.throws(()=>hydrateSpatialSeed(new ViewportIndex(),seed,rows.length+1),/invalid spatial seed/);
  assert.throws(()=>hydrateSpatialSeed(new ViewportIndex(),new Float64Array(seed),rows.length),/invalid spatial seed/);
  seed[5]=2;assert.throws(()=>hydrateSpatialSeed(new ViewportIndex(),seed,rows.length),/invalid seed row/);
});

test('dense no-insert query preserves hot cache and exact output across updates',()=>{
  const index=new ViewportIndex(64,2),rows=new Map();
  const put=r=>{rows.set(r.id,r);index.upsert(r);};
  for(const r of [row(1,-64,0),row(2,0,1),row(3,1000,1001),row(4,2000,2001),row(5,3000,3001)])put(r);
  const read=id=>rows.get(id),validate=r=>[r.id,r.value];
  const narrow={...q,right:0},full={...q,left:-1e8,right:1e8};
  const cached=index.query(narrow,read,matches,validate);assert.equal(cached.visible.length,2);
  const hot=[...index.cache.keys()],profile={};
  const dense=index.query(full,read,matches,validate,{cacheMisses:false,profile});
  assert.deepEqual(dense.visible,[1,2,3,4,5].map(id=>[id,id]));assert.deepEqual([...index.cache.keys()],hot);
  assert.equal(dense.hits,2);assert.equal(dense.loaded,3);assert.equal(profile.candidates,5);
  assert.equal(index.query(narrow,read,matches,validate).hits,2);
  put({...row(1,-64,0),value:99});
  assert.deepEqual(index.query(full,read,matches,validate,{cacheMisses:false}).visible,[[1,99],[2,2],[3,3],[4,4],[5,5]]);
  assert.deepEqual([...index.cache.keys()],[2]);
  assert.equal(index.query(narrow,read,matches,validate).loaded,1);
});
