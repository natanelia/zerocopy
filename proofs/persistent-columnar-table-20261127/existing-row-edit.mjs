// Existing-row edit screen: no runtime changes, no compaction, no worker claims.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {writeFileSync} from 'node:fs';
import {SharedMap,configureMemory,resetMap,resetSharedList,getWorkerData} from '../../dist/shared.js';
import {compileSchema} from './schema-runtime.mjs';
import {mixedLane,key,bounds} from './lane-fixture.mjs';

const definition={id:'number',kind:'number',active:'boolean',left:'number',bottom:'number',right:'number',top:'number',xy:'number[]',roadName:'string?',speedLimit:'number?',reviewed:'boolean',connections:'number[]?'};
const validate=(n,kind)=>{
  if(![12500,100000].includes(n)||!['metadata','vertex'].includes(kind))throw Error('invalid screen arguments');
};
function change(row,kind,rev,j){
  if(kind==='metadata')return {...row,reviewed:!row.reviewed};
  const xy=row.xy.slice();
  xy[(j%(xy.length/2))*2]+=rev%2?0.25:-0.25;
  return {...row,xy,...bounds(xy)};
}
function trial(n,kind,mode){
  validate(n,kind);
  if(!['schema','json','schema-control','schema-profile'].includes(mode))throw Error('invalid mode');
  configureMemory({maximumBytes:512*1024*1024});resetMap();resetSharedList();
  const initial=Array.from({length:n},(_,i)=>mixedLane(i));
  const table=compileSchema(definition,key,{packedOccupancy:true});
  const json=mode==='json',profiled=mode==='schema-profile';
  const get=(s,id)=>json?s.get(key(id)):table.get(s,id,undefined,true);
  const usage=s=> (json?getWorkerData({map:s},{copy:false}).arenas:table.arenaUsage(s)).reduce((sum,a)=>sum+a.used,0);
  let owner=json?new SharedMap('object').setMany(initial.map(r=>[key(r.id),r])):table.buildPacked(initial);
  const expected=new Map(initial.map(r=>[r.id,r])),held=[{owner,expected:new Map(expected)}],rows=[];
  const initialUsed=usage(owner);
  for(let rev=1;rev<=24;rev++){
    const count=[1,32,512][(rev-1)%3],ids=Array.from({length:count},(_,j)=>((Math.imul(rev,8191)>>>0)+Math.floor(j*n/count))%n);
    assert.equal(new Set(ids).size,count);
    const start=performance.now();
    const upsert=ids.map((id,j)=>[id,change(get(owner,id),kind,rev,j)]);
    const prepared=performance.now();
    const profile=profiled?{}:undefined;
    owner=json?owner.setMany(upsert.map(([id,row])=>[key(id),row])):table.edit(owner,{remove:[],upsert},true,profile,true);
    const end=performance.now();
    for(let j=0;j<ids.length;j++){
      const id=ids[j],next=change(expected.get(id),kind,rev,j);
      expected.set(id,next);assert.deepEqual(get(owner,id),next);
    }
    rows.push({rev,count,readAndPrepareMs:prepared-start,writeMs:end-prepared,totalMs:end-start,used:usage(owner),...(profile?{profile}:{})});
    if(rev===12)held.push({owner,expected:new Map(expected)});
  }
  held.push({owner,expected:new Map(expected)});
  for(const h of held){
    assert.equal(json?h.owner.size:table.size(h.owner),n);
    for(const [id,row] of h.expected)assert.deepEqual(get(h.owner,id),row);
  }
  return {n,kind,mode,initialUsed,finalUsed:usage(owner),rows,verified:true,verifiedSnapshots:held.length};
}
const self=fileURLToPath(import.meta.url);
if(process.argv[2]==='trial'){
  console.log(JSON.stringify(trial(Number(process.argv[3]),process.argv[4],process.argv[5])));
}else{
  const n=Number(process.argv[2]),kind=process.argv[3],output=process.argv[4]??'results.json';
  validate(n,kind);
  const modes=['schema','json','schema-control'],orders=[modes,[...modes].reverse(),['json','schema-control','schema'],['schema','schema-control','json']];
  const report={n,kind,node:process.version,trials:[]};
  function run(mode,round){
    const result=spawnSync(process.execPath,[self,'trial',String(n),kind,mode],{encoding:'utf8',maxBuffer:16*1024*1024,timeout:180000});
    if(result.error||result.status!==0)throw Error(String(result.error??result.stderr??result.status));
    const item=JSON.parse(result.stdout.trim());
    assert.equal(item.verified,true);assert.equal(item.verifiedSnapshots,3);
    report.trials.push({...item,round});
    writeFileSync(output,JSON.stringify(report,null,2));
    console.log(JSON.stringify({...item,round}));
  }
  for(const mode of modes)run(mode,-1);
  for(let round=0;round<orders.length;round++)for(const mode of orders[round])run(mode,round);
  run('schema-profile',-2);
}
