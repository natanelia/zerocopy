// Proof-only paired cold construction screen; not an end-to-end worker claim.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Arena,SharedMap} from '../../dist/shared.js';
import {compileSnapshotBoundary} from './schema-snapshot-boundary.mjs';
const definition={id:'string',quantity:'number',price:'number',active:'boolean',zone:'number',note:'string?',samples:'number[]?'};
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
  assert(['json','baseline','baseline-aa','dense'].includes(arm));
  const rows=Array.from({length:n},(_,i)=>row(i));
  const compiler=arm.startsWith('baseline')?(await import('./schema-boundary-pinned.mjs')).compileSnapshotBoundary:compileSnapshotBoundary;
  const t=arm==='json'?null:compiler(definition,{createArenas:allocate,packedFlags:true,denseBuild:arm==='dense'});
  const start=performance.now();
  const snapshot=t?t.build(rows):new SharedMap('object',0,undefined,new Arena()).setMany(rows.map(r=>[r.id,r]));
  const totalMs=performance.now()-start;
  const rss=process.memoryUsage().rss;
  assert.equal(t?t.size(snapshot):snapshot.size,n);
  for(const expected of rows)assert.deepEqual(t?t.get(snapshot,expected.id):snapshot.get(expected.id),expected);
  const arenaBytes=t?t.wire(snapshot,{copy:false}).data.arenas.reduce((sum,a)=>sum+a.used,0):undefined;
  console.log(JSON.stringify({n,arm,totalMs,rss,arenaBytes,verified:n,runtime:process.versions.bun??process.versions.node}));
}else{
  const arms=['baseline','dense','baseline-aa','json'];
  const orders=[[0,1,3,2],[1,2,0,3],[2,3,1,0],[3,0,2,1]];
  for(let round=0;round<8;round++)for(const j of orders[round%4]){
    const arm=arms[j];
    const r=spawnSync(process.execPath,[fileURLToPath(import.meta.url),size,arm],{encoding:'utf8',timeout:120000,maxBuffer:1024*1024});
    if(r.error)throw r.error;if(r.status!==0)throw Error(r.stderr);
    const result=JSON.parse(r.stdout.trim());assert.equal(result.verified,n);assert.equal(result.arm,arm);
    console.log(JSON.stringify({...result,round}));
  }
}
