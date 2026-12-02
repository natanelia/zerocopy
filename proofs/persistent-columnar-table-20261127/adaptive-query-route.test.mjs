import test from 'node:test';
import assert from 'node:assert/strict';
import {mixedLane} from './lane-fixture.mjs';
import {packSpatialSeed} from './editor-viewport-index.mjs';
import {packSharedGrid,SharedBaseViewportIndex} from './shared-viewport-grid.mjs';
import {packTypedSharedGrid} from './shared-grid-typed-builder.mjs';
import {adaptiveQueryFilters,adaptiveThresholdForRows,chooseAdaptiveQueryRoute,estimateCandidateUpperBound} from './adaptive-query-route.mjs';

const extent=kind=>({left:-Infinity,bottom:-Infinity,right:Infinity,top:Infinity,kind});
const local=(row,kind=row.kind)=>({left:row.left-20,bottom:row.bottom-20,right:row.right+20,top:row.top+20,kind});

test('every adaptive arm receives the same selective query shape and fixed arms stay unfiltered',()=>{
  const query={left:1,bottom:2,right:3,top:4,kind:2};
  assert.deepEqual([0,1,2,3].map(i=>adaptiveQueryFilters(query,i,true)),[
    {...query,reviewedOnly:false,minimumSpeed:0},
    {...query,reviewedOnly:true,minimumSpeed:0},
    {...query,reviewedOnly:false,minimumSpeed:40},
    {...query,reviewedOnly:true,minimumSpeed:40},
  ]);
  assert.deepEqual([0,1,2,3].map(i=>adaptiveQueryFilters(query,i,false)),[
    {...query,reviewedOnly:false,minimumSpeed:0},
    {...query,reviewedOnly:false,minimumSpeed:0},
    {...query,reviewedOnly:false,minimumSpeed:0},
    {...query,reviewedOnly:false,minimumSpeed:0},
  ]);
  assert.throws(()=>adaptiveQueryFilters(query,-1,true),/adaptive query filters/);
});

test('row-count threshold has a bounded small-table floor',()=>{
  assert.equal(adaptiveThresholdForRows(1_000),256);
  assert.equal(adaptiveThresholdForRows(10_000),256);
  assert.equal(adaptiveThresholdForRows(100_000),2_000);
  assert.throws(()=>adaptiveThresholdForRows(0),/row count/);
});

test('per-kind upper bounds cover broad and local candidate sets in both grid builders',()=>{
  const rows=Array.from({length:1_000},(_,id)=>mixedLane(id));
  const seed=packSpatialSeed(rows);
  for(const grid of [packSharedGrid(seed,256),packTypedSharedGrid(seed,256)]){
    assert.deepEqual(grid.kindCounts,[250,250,250,250]);
    const index=new SharedBaseViewportIndex(grid,rows.length,256);
    for(let kind=0;kind<4;kind++){
      for(const query of [extent(kind),local(rows[kind],kind)]){
        const actual=index.candidates(query).length;
        const estimate=estimateCandidateUpperBound(index,query);
        assert(estimate.count>=actual,JSON.stringify({kind,query,actual,estimate}));
      }
    }
  }
});

test('overflow, deletions, moved rows and inserted overlays cannot undercount',()=>{
  const rows=Array.from({length:1_000},(_,id)=>mixedLane(id));
  rows[0]={...rows[0],left:-1_000_000,bottom:-1_000_000,right:1_000_000,top:1_000_000};
  const seed=packSpatialSeed(rows);
  const index=new SharedBaseViewportIndex(packTypedSharedGrid(seed,256),rows.length,256);
  index.remove(1);
  index.upsert({id:2,left:500,bottom:500,right:520,top:520,active:true,kind:3});
  index.upsert({id:1_001,left:0,bottom:0,right:10,top:10,active:true,kind:0});
  for(const query of [extent(0),extent(1),local(rows[0],0),{left:-50,bottom:-50,right:50,top:50,kind:0}]){
    const actual=index.candidates(query).length;
    const estimate=estimateCandidateUpperBound(index,query);
    assert(estimate.count>=actual,JSON.stringify({query,actual,estimate}));
  }
});

test('unbounded cell enumeration selects block scan while finite sparse queries stay indexed',()=>{
  const rows=Array.from({length:1_000},(_,id)=>mixedLane(id));
  const index=new SharedBaseViewportIndex(packTypedSharedGrid(packSpatialSeed(rows),256),rows.length,256);
  const full=chooseAdaptiveQueryRoute(index,extent(0),251);
  assert.equal(full.count,250);
  assert.equal(full.cellEnumerationCapped,true);
  assert.equal(full.selectedStrategy,'blockscan');

  const sparse={left:1_000_000,bottom:1_000_000,right:1_000_001,top:1_000_001,kind:0};
  const indexed=chooseAdaptiveQueryRoute(index,sparse,251);
  assert.equal(indexed.count,0);
  assert.equal(indexed.cellEnumerationCapped,false);
  assert.equal(indexed.selectedStrategy,'noinsert');
});

test('finite-cell queries still use the row-count threshold',()=>{
  const rows=Array.from({length:1_000},(_,id)=>({...mixedLane(id),left:0,bottom:0,right:10,top:10}));
  const index=new SharedBaseViewportIndex(packTypedSharedGrid(packSpatialSeed(rows),256),rows.length,256);
  const query={left:-1,bottom:-1,right:11,top:11,kind:0};
  assert.notEqual(index.keys(query),null);
  assert.equal(estimateCandidateUpperBound(index,query).count,250);
  assert.equal(chooseAdaptiveQueryRoute(index,query,251).selectedStrategy,'noinsert');
  assert.equal(chooseAdaptiveQueryRoute(index,query,250).selectedStrategy,'blockscan');
  assert.throws(()=>chooseAdaptiveQueryRoute(index,query,0),/threshold/);
});
