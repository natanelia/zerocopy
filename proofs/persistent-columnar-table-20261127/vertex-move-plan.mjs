import {pathToFileURL} from 'node:url';
// Isolated algorithm screen only; no ZeroCopy runtime, WASM or worker benchmark.
// Uses synthetic coordinates, not the pinned real-road input. The size strata
// reflect road fixture lengths (median 6, p95 35, max 2940 vertices), not its distribution.
// Reproduce: node proofs/persistent-columnar-table-20261127/vertex-move-plan.mjs
// Base: 699751040508b13fdc5d2ab08fc0b160cdfa57bb. Do not treat these read counters as time or memory savings.
// Exact bounds are a trusted-root invariant, never accept caller-provided bounds.
// Integration must resolve id + occupancy + coordinate range from that root,
// reject stale revisions, and atomically publish the two coordinate patches and
// recomputed scalar bounds. All other roots must be identical. No length changes,
// null arrays, unvalidated wire roots, or public API in this proof.
export function planVertexMove(count, oldBounds, read, vertex, x, y) {
  if (!Number.isSafeInteger(count)||count<4||count%2!==0||!Number.isSafeInteger(vertex)||vertex<0||vertex>=count/2||!Number.isFinite(x)||!Number.isFinite(y)) throw new RangeError("invalid vertex move");
  // Caller must resolve a live row of a trusted, validated immutable snapshot and its exact stored bounds.
  const norm=v=>v===0?0:v;
  x=norm(x);y=norm(y);
  const i=vertex*2,ox=norm(read(i)),oy=norm(read(i+1));
  const patches=[];
  if(ox!==x)patches.push([i,x]);
  if(oy!==y)patches.push([i+1,y]);
  const {left,bottom,right,top}=oldBounds;
  if(!patches.length)return {patches,bounds:oldBounds,fallback:false};
  // Inward movement of a possibly unique extreme requires exact recomputation.
  const fallback=(ox===left&&x>left)||(ox===right&&x<right)||(oy===bottom&&y>bottom)||(oy===top&&y<top);
  if(!fallback)return {patches,bounds:{left:norm(Math.min(left,x)),bottom:norm(Math.min(bottom,y)),right:norm(Math.max(right,x)),top:norm(Math.max(top,y))},fallback};
  let l=x,b=y,r=x,t=y;
  for(let j=0;j<count;j+=2){if(j===i)continue;const u=read(j),v=read(j+1);l=Math.min(l,u);r=Math.max(r,u);b=Math.min(b,v);t=Math.max(t,v);}
  return {patches,bounds:{left:norm(l),bottom:norm(b),right:norm(r),top:norm(t)},fallback};
}

function runProof() {
  const assert=(v,m)=>{if(!v)throw Error(m)};
  const bounds=xy=>{let left=Infinity,bottom=Infinity,right=-Infinity,top=-Infinity;for(let j=0;j<xy.length;j+=2){left=Math.min(left,xy[j]);right=Math.max(right,xy[j]);bottom=Math.min(bottom,xy[j+1]);top=Math.max(top,xy[j+1]);}return {left:left===0?0:left,bottom:bottom===0?0:bottom,right:right===0?0:right,top:top===0?0:top}};
  let seed=0x54f0123a;
  const random=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n};
  const report=[];
  for(const [vertices,trials] of [[2,5000],[6,10000],[35,10000],[2940,256]]){
    let fast=0,fall=0,noops=0,reads=0,oracleReads=0;
    for(let k=0;k<trials;k++){
      const xy=Array.from({length:vertices*2},(_,i)=>k%11===0?0:k%7===0?i%2===0?i:0:random(31)-15);
      const before=xy.slice(),prior=bounds(xy),v=random(vertices),x=k%5===0?xy[v*2]:k%13===0?-0:random(61)-30,y=k%5===0?xy[v*2+1]:random(61)-30;
      let calls=0;
      const plan=planVertexMove(xy.length,prior,i=>{assert(i>=0&&i<xy.length,"out-of-range read");calls++;return xy[i]},v,x,y);
      const expected=xy.slice();expected[v*2]=x===0?0:x;expected[v*2+1]=y===0?0:y;
      const next=xy.slice();for(const [i,value] of plan.patches)next[i]=value;
      assert(JSON.stringify(next)===JSON.stringify(expected),"patch mismatch");
      assert(JSON.stringify(plan.bounds)===JSON.stringify(bounds(expected)),"bounds mismatch");
      assert(JSON.stringify(xy)===JSON.stringify(before),"old root modified");
      assert(calls===(plan.fallback?xy.length:2),"unexpected reads");
      assert(plan.patches.length<=2,"unexpected patch count");
      if(!plan.patches.length)noops++;
      if(plan.fallback)fall++;else fast++;
      reads+=calls;oracleReads+=xy.length;
    }
    report.push({vertices,trials,fast,fall,noops,reads,oracleReads});
  }
  let invalid=0;
  for(const args of [[3,0,0,0],[4,-1,0,0],[4,2,0,0],[4,0,Infinity,0],[4,0,0,NaN],[4,.5,0,0]]){
    let rejected=false;try{planVertexMove(args[0],{},()=>{throw Error("invalid input read")},args[1],args[2],args[3])}catch(e){rejected=e instanceof RangeError}assert(rejected,"invalid command not rejected before reading");invalid++;
  }
  return {report,invalid,verified:true};
}

export {runProof};
// Preserve the original standalone command while allowing reuse by the fixture audit.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(JSON.stringify(runProof(),null,2));

