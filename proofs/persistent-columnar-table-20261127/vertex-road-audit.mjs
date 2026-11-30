// Real road coordinate audit; simulated edit sequences, not a runtime benchmark.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {planVertexMove,runProof} from './vertex-move-plan.mjs';

const [input,output]=process.argv.slice(2);
assert(input&&output,'usage: node vertex-road-audit.mjs fixture.json results.json');
const rows=JSON.parse(readFileSync(input,'utf8')),n=rows.length;
assert([10000,100000].includes(n));
const bounds=xy=>{
  let left=Infinity,bottom=Infinity,right=-Infinity,top=-Infinity;
  for(let i=0;i<xy.length;i+=2){
    left=Math.min(left,xy[i]);right=Math.max(right,xy[i]);
    bottom=Math.min(bottom,xy[i+1]);top=Math.max(top,xy[i+1]);
  }
  return {left:left||0,bottom:bottom||0,right:right||0,top:top||0};
};
for(const [i,r] of rows.entries()){
  assert.equal(r.id,i);
  assert(Array.isArray(r.xy)&&r.xy.length>=4&&r.xy.length%2===0&&r.xy.every(Number.isFinite));
  assert.deepEqual(bounds(r.xy),{left:r.left||0,bottom:r.bottom||0,right:r.right||0,top:r.top||0});
}
const summaries={},trace=[];
const add=(label,reads,full,fallback,noop)=>{
  const s=summaries[label]??={moves:0,reads:0,fullReads:0,fallbacks:0,noops:0};
  s.moves++;s.reads+=reads;s.fullReads+=full;s.fallbacks+=Number(fallback);s.noops+=Number(noop);
};
function move(label,id,xy,vertex,dx,dy,record){
  const before=xy.slice(),prior=bounds(xy),i=vertex*2;
  const x=xy[i]+dx,y=xy[i+1]+dy;
  let reads=0;
  const plan=planVertexMove(xy.length,prior,j=>{assert(j>=0&&j<xy.length);reads++;return xy[j];},vertex,x,y);
  const next=xy.slice(),expected=xy.slice();
  expected[i]=x||0;expected[i+1]=y||0;
  for(const [j,v] of plan.patches)next[j]=v;
  assert.deepEqual(next,expected);assert.deepEqual(plan.bounds,bounds(expected));assert.deepEqual(xy,before);
  assert.equal(reads,plan.fallback?xy.length:2);
  const size=xy.length/2,bin=size<=2?'2':size<=6?'3-6':size<=35?'7-35':'36+';
  add(label,reads,xy.length,plan.fallback,!plan.patches.length);
  add(label+'/'+bin,reads,xy.length,plan.fallback,!plan.patches.length);
  if(record)trace.push({label,id,vertex,vertices:size,dx,dy,reads,fullReads:xy.length,fallback:plan.fallback,noop:!plan.patches.length});
  return next;
}
// Browser editor replay: three restored drags and 16 groups of 32 permanent moves.
// Source: road-grid-scale-browser.mjs at the pinned parent proof.
if(n===100000){
  for(let cycle=0;cycle<3;cycle++){
    const id=Math.floor((n-64)*cycle/3/64)*64+5;
    move('browser-drag',id,rows[id].xy,0,2,0,true);
  }
  const state=new Map();
  for(let cycle=0;cycle<16;cycle++)for(let j=0;j<32;j++){
    const id=(Math.floor(j*n/32)+101+cycle*37)%n;
    state.set(id,move('browser-churn',id,state.get(id)??rows[id].xy,0,17+cycle,0,true));
  }
}
// Node road-churn replay: two moves per 8-command cycle; midpoint insert/remove,
// scalar edits and delete/undo leave the geometry unchanged between the moves.
const long=rows.slice().sort((a,b)=>b.xy.length-a.xy.length||a.id-b.id).slice(0,32).map(r=>r.id);
const state=new Map();
for(let cycle=0;cycle<256;cycle++){
  const id=cycle%8===0?long[Math.floor(cycle/8)%long.length]:(Math.imul(cycle+1,8191)>>>0)%n;
  const old=state.get(id)??rows[id].xy;
  const moved=move('node-churn',id,old,1,.25,0,true);
  state.set(id,move('node-churn',id,moved,1,-.25,0,true));
}
// Sensitivity, not a production trace: exactly one +2m x move from each of
// first/middle/last vertices, independent original geometry each time.
for(const r of rows){
  const len=r.xy.length/2;
  for(const [label,vertex] of [['first',0],['middle',Math.floor(len/2)],['last',len-1]])
    move('sensitivity-'+label,r.id,r.xy,vertex,2,0,false);
}
const synthetic=runProof();
const result={fixture:input,rows:n,synthetic,summaries,trace,verified:true,metric:'coordinate read counts only; no timing or memory measurements'};
writeFileSync(output,JSON.stringify(result,null,2));
console.log(JSON.stringify({rows:n,summaries,traceMoves:trace.length,verified:true}));
