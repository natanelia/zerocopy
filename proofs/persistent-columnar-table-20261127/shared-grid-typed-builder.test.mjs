import test from 'node:test';
import assert from 'node:assert/strict';
import {packSpatialSeed} from './editor-viewport-index.mjs';
import {packSharedGrid,SharedBaseViewportIndex} from './shared-viewport-grid.mjs';
import {packTypedSharedGrid} from './shared-grid-typed-builder.mjs';
const row=(id,left,bottom,right,top,active=true,kind=id%4)=>({id,left,bottom,right,top,active,kind});
const fields=['keys','offsets','members','overflow'];
function verify(rows,cell){
  const seed=packSpatialSeed(rows),a=packSharedGrid(seed,cell),b=packTypedSharedGrid(seed,cell);
  assert.equal(a.activeCount,b.activeCount);assert.equal(a.cell,b.cell);assert.equal(b.seed,seed);
  for(const field of fields){
    assert.deepEqual(b[field],a[field],field);
    assert(b[field].buffer instanceof SharedArrayBuffer);
  }
  const ia=new SharedBaseViewportIndex(a,rows.length,cell),ib=new SharedBaseViewportIndex(b,rows.length,cell);
  for(let kind=0;kind<4;kind++)for(const [left,bottom,right,top] of [[-10,-10,10,10],[-1e20,-1e20,1e20,1e20],[0,0,0,0],[-256,-256,512,512]]){
    const q={left,bottom,right,top,kind};
    assert.deepEqual(ib.candidates(q).sort((x,y)=>x-y),ia.candidates(q).sort((x,y)=>x-y));
  }
}
test('exact same descriptor across empty, inactive, boundary, overflow and signed coordinates',()=>{
  verify([],64);
  verify([row(0,-0,-0,0,0),row(1,-64,-64,0,0),row(2,-100,-100,100,100,false),row(3,-1e9,-1e9,1e9,1e9),
    row(4,100,100,-100,-100),row(5,Number.MAX_SAFE_INTEGER,0,Number.MAX_SAFE_INTEGER,0),
    row(6,-Number.MAX_SAFE_INTEGER,0,-Number.MAX_SAFE_INTEGER,0),row(7,1e20,1e20,1e20,1e20)],1);
});
test('resize, repeated memberships and deterministic scattered real-like coordinates',()=>{
  const rows=Array.from({length:8192},(_,id)=>{
    const x=(Math.imul(id+7,2654435761)%4096)*8,y=(Math.imul(id+3,1597334677)%2048)*8;
    return row(id,x,y,x+(id%23),y+(id%19),id%13!==0);
  });
  for(const cell of [16,64,256])verify(rows,cell);
  // Deliberately collide low 32-bit words while preserving large safe integer coordinates.
  verify(Array.from({length:2048},(_,id)=>row(id,(id-1024)*2**32,0,(id-1024)*2**32,0)),1);
});
test('reject invalid seed shape and row data before publication',()=>{
  assert.throws(()=>packTypedSharedGrid(new Float64Array(7),64),/invalid dense grid shape/);
  assert.throws(()=>packTypedSharedGrid(packSpatialSeed([row(4,0,0,1,1)]),64),/dense seed/);
  const seed=packSpatialSeed([row(0,0,0,1,1)]);
  for(const [i,value] of [[1,Infinity],[5,2],[6,0.5]]){
    const old=seed[i];seed[i]=value;
    assert.throws(()=>packTypedSharedGrid(seed,64),/invalid seed row/);seed[i]=old;
  }
  assert.throws(()=>packTypedSharedGrid(seed,0),/invalid dense grid shape/);
});
