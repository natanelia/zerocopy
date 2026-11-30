// Owner construction screen, not an end-to-end browser claim. Fresh processes,
// same pre-decoded binary seed, balanced baseline/candidate/A-A, exact descriptor
// digest outside timers. GC is explicit before the timed cold and warm builds.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {cpus} from 'node:os';
import {encodeRoads,decodeRoads} from './road-binary-input.mjs';
import {packSharedGrid,sharedGridBytes} from './shared-viewport-grid.mjs';
import {packTypedSharedGrid} from './shared-grid-typed-builder.mjs';
const [, ,arg,modeArg,nArg]=process.argv;
const arms=['legacy','typed','legacy-control'];
function seedFor(n){
  const path=n===100000?'road-input/roads-100000.json':'road-input/roads-10000.json';
  const rows=JSON.parse(readFileSync(path,'utf8')).slice(0,n);
  assert.equal(rows.length,n);
  return decodeRoads(encodeRoads(rows),n).spatialSeed();
}
function digest(g){
  const h=createHash('sha256');
  h.update(JSON.stringify([g.cell,g.activeCount,g.seed.length]));
  for(const k of ['seed','keys','offsets','members','overflow']){
    const v=g[k];h.update(JSON.stringify([k,v.length,v.byteLength]));h.update(new Uint8Array(v.buffer,v.byteOffset,v.byteLength));
  }
  return h.digest('hex');
}
const memory=()=>({...process.memoryUsage(),maxRSSKiB:process.resourceUsage().maxRSS});
if(arg==='--child'){
  const n=Number(nArg),mode=modeArg,seed=seedFor(n),fn=mode.includes('typed')?packTypedSharedGrid:packSharedGrid;
  assert(global.gc);
  const phase=label=>{
    global.gc();const before=memory(),profile=mode.endsWith('-profile')?{}:undefined,t=performance.now();
    const grid=fn(seed,256,profile),ms=performance.now()-t,after=memory();
    return {label,ms,before,after,hash:digest(grid),bytes:sharedGridBytes(grid),cells:grid.keys.length/2,memberships:grid.members.length,active:grid.activeCount,profile};
  };
  const cold=phase('cold'),warm=phase('warm');
  assert.equal(cold.hash,warm.hash);
  console.log(JSON.stringify({mode,n,cold,warm}));
}else{
  const output=arg??'grid-builder-results.json',script=fileURLToPath(import.meta.url);
  const permutations=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
  const report={node:process.version,cpu:cpus()[0]?.model,platform:process.platform,rounds:6,
    baselineHead:'b540e6fab0a18a9fb6d85a9812f54f8a9a53ed83',description:'pre-decoded real-road seed; same immutable grid descriptor; first and repeated owner builds; GC outside timers; process high-water includes input prep',rows:[],profiles:[]};
  function child(mode,n){
    return JSON.parse(execFileSync(process.execPath,['--expose-gc',script,'--child',mode,String(n)],{encoding:'utf8',timeout:120000,maxBuffer:1024*1024}));
  }
  for(const n of [1000,10000,100000]){
    let expected;
    for(let round=0;round<permutations.length;round++)for(const i of permutations[round]){
      const row={...child(arms[i],n),round};
      expected??=row.cold.hash;assert.equal(row.cold.hash,expected,'exact descriptor');
      report.rows.push(row);console.log(JSON.stringify(row));writeFileSync(output,JSON.stringify(report,null,2));
    }
    for(const mode of ['legacy-profile','typed-profile']){
      const row=child(mode,n);assert.equal(row.cold.hash,expected);report.profiles.push(row);
      console.log(JSON.stringify(row));writeFileSync(output,JSON.stringify(report,null,2));
    }
  }
}
