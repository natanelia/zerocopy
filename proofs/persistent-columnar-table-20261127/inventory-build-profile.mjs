// Proof-only phase attribution; not an end-to-end performance claim.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Arena,SharedMap} from '../../dist/shared.js';
import {compileSnapshotBoundary} from './schema-snapshot-boundary.mjs';
const definition={id:'string',quantity:'number',price:'number',active:'boolean',zone:'number',note:'string?',samples:'number[]?'};
const fields=Object.keys(definition),projection=['quantity','price','active','zone','note'];
const allocate=()=>({index:new Arena(),list:new Arena()});
const key=i=>(i%19===0?'貨物/📦/':'sku/')+((Math.imul(i+1,2654435761)>>>0).toString(36))+'/'+i;
const labels=['','école','倉庫/北','fragile','📦','A\0B'];
function row(i){
  return {id:key(i),quantity:(i*71)%1009,price:((i*113)%100003)/100,active:i%7!==0,zone:i%47,
    note:i%13===0?null:labels[i%labels.length]+(i%3===0?'':String(i%128)),
    samples:i%11===0?null:Array.from({length:i%67===0?128:i%17},(_,j)=>((i*19+j*13)%10001)/10)};
}

const [size,arm]=process.argv.slice(2);
const n=Number(size);assert([10000,100000].includes(n));
if(arm){
  assert(['json','packed','packed-control'].includes(arm));
  const rows=Array.from({length:n},(_,i)=>row(i)),phases={};
  const t=arm==='json'?null:compileSnapshotBoundary(definition,{createArenas:allocate,packedFlags:true,onBuildPhase:arm==='packed'?(name,ms)=>{assert(!Object.hasOwn(phases,name));phases[name]=ms;}:undefined});
  const start=performance.now();
  const snapshot=t?t.build(rows):new SharedMap('object',0,undefined,new Arena()).setMany(rows.map(r=>[r.id,r]));
  const totalMs=performance.now()-start;
  const rss=process.memoryUsage().rss;
  assert.equal(t?t.size(snapshot):snapshot.size,n);
  for(const expected of rows)assert.deepEqual(t?t.get(snapshot,expected.id):snapshot.get(expected.id),expected);
  console.log(JSON.stringify({n,arm,totalMs,phases,rss,verified:n,runtime:process.versions.bun??process.versions.node}));
}else{
  const arms=['json','packed','packed-control'];
  for(let round=0;round<6;round++)for(let j=0;j<3;j++){
    const arm=arms[(round+j*(round%2?2:1))%3];
    const r=spawnSync(process.execPath,[fileURLToPath(import.meta.url),size,arm],{encoding:'utf8',timeout:120000,maxBuffer:1024*1024});
    if(r.error)throw r.error;if(r.status!==0)throw Error(r.stderr);
    const result=JSON.parse(r.stdout.trim());assert.equal(result.verified,n);assert.equal(result.arm,arm);
    console.log(JSON.stringify({...result,round}));
  }
}
