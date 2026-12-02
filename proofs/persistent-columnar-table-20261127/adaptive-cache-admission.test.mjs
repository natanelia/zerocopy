import test from 'node:test';
import assert from 'node:assert/strict';
import {ViewportIndex} from './editor-viewport-index.mjs';

const row=(id,kind=0,value=id,left=0,right=10)=>({id,kind,value,left,right,bottom:0,top:10,active:true});
const query=(kind=0,left=0,right=10)=>({kind,left,right,bottom:0,top:10});
const matches=(r,q)=>r.kind===q.kind&&r.left<=q.right&&r.right>=q.left&&r.bottom<=q.top&&r.top>=q.bottom;
const validate=r=>[r.id,r.value];
const load=index=>id=>index.rowFor(id);

test('if-fits admits a candidate set that fits the remaining cache capacity',()=>{
  const index=new ViewportIndex(64,3);
  index.upsert(row(0));index.upsert(row(1));
  const profile={};
  const first=index.query(query(),load(index),matches,validate,{cacheMisses:'if-fits',profile});
  assert.deepEqual(first.visible,[[0,0],[1,1]]);
  assert.equal(profile.cacheCandidates,2);
  assert.equal(profile.cacheFreeBefore,3);
  assert.equal(profile.cacheAdmission,true);
  assert.equal(profile.cacheAdmissions,2);
  assert.equal(profile.cacheEvictions,0);
  assert.equal(profile.cacheBypassed,0);
  assert.equal(index.cache.size,2);
  const secondProfile={};
  const second=index.query(query(),load(index),matches,validate,{cacheMisses:'if-fits',profile:secondProfile});
  assert.deepEqual(second.visible,first.visible);
  assert.equal(second.hits,2);
  assert.equal(second.loaded,0);
  assert.equal(secondProfile.cacheAdmission,false);
  assert.equal(secondProfile.cacheAdmissions,0);
  assert.equal(secondProfile.cacheEvictions,0);
  assert.equal(index.cache.size,2);
});

test('if-fits bypasses a set larger than free capacity without evicting useful entries',()=>{
  const index=new ViewportIndex(64,3);
  index.upsert(row(0,1));index.upsert(row(1));index.upsert(row(2));index.upsert(row(3));
  index.query(query(1),load(index),matches,validate,{cacheMisses:true});
  const retained=[...index.cache.keys()];
  assert.deepEqual(retained,[0]);
  const profile={};
  const result=index.query(query(),load(index),matches,validate,{cacheMisses:'if-fits',profile});
  assert.deepEqual(result.visible,[[1,1],[2,2],[3,3]]);
  assert.equal(result.hits,0);
  assert.equal(result.loaded,3);
  assert.equal(profile.cacheCandidates,3);
  assert.equal(profile.cacheFreeBefore,2);
  assert.equal(profile.cacheAdmission,false);
  assert.equal(profile.cacheAdmissions,0);
  assert.equal(profile.cacheEvictions,0);
  assert.equal(profile.cacheBypassed,3);
  assert.deepEqual([...index.cache.keys()],retained);
});

test('a full cache still serves hits when conservative admission is denied',()=>{
  const index=new ViewportIndex(64,2);
  index.upsert(row(0));index.upsert(row(1));
  index.query(query(),load(index),matches,validate,{cacheMisses:true});
  const profile={};
  const result=index.query(query(),load(index),matches,validate,{cacheMisses:'if-fits',profile});
  assert.deepEqual(result.visible,[[0,0],[1,1]]);
  assert.equal(result.hits,2);
  assert.equal(result.loaded,0);
  assert.equal(profile.cacheAdmission,false);
  assert.equal(profile.cacheEvictions,0);
  assert.equal(index.cache.size,2);
});

test('updates and deletions invalidate cached identities before the next query',()=>{
  const index=new ViewportIndex(64,4);
  index.upsert(row(0));index.upsert(row(1));
  index.query(query(),load(index),matches,validate,{cacheMisses:true});
  assert.equal(index.cacheInvalidations,0);
  index.upsert(row(0,0,99));
  assert.equal(index.cacheInvalidations,1);
  const updated=index.query(query(),load(index),matches,validate,{cacheMisses:'if-fits'});
  assert.deepEqual(updated.visible,[[0,99],[1,1]]);
  index.remove(1);
  assert.equal(index.cacheInvalidations,2);
  const final=index.query(query(),load(index),matches,validate,{cacheMisses:'if-fits'});
  assert.deepEqual(final.visible,[[0,99]]);
  assert.equal(final.hits,1);
  assert.equal(final.loaded,0);
});
