// Compare a reusable schema with the prior hand-written lane implementation.
import * as base from './dynamic-runtime.mjs';
import {resetMap,resetSharedList} from '../../dist/shared.js';
import {compileSchema} from './schema-runtime.mjs';
import * as groupedBoundsRuntime from './grouped-bounds-runtime.mjs';
import {key,matches,validate,mixedMode,mixedMatches,validateMixed} from './lane-fixture.mjs';
const table=compileSchema({id:'number',kind:'number',active:'boolean',left:'number',bottom:'number',right:'number',top:'number',xy:'number[]'},key);
const mixedTable=compileSchema({id:'number',kind:'number',active:'boolean',left:'number',bottom:'number',right:'number',top:'number',xy:'number[]',roadName:'string?',speedLimit:'number?',reviewed:'boolean',connections:'number[]?'},key,{allowFloat64Arrays:true});
const typed=m=>m.startsWith('schema-');
const packedOcc=m=>m.includes('-occupancy32-');
const groupedBounds=m=>m.includes('-grouped-bounds-');
const packedMixedTable=compileSchema({id:'number',kind:'number',active:'boolean',left:'number',bottom:'number',right:'number',top:'number',xy:'number[]',roadName:'string?',speedLimit:'number?',reviewed:'boolean',connections:'number[]?'},key,{allowFloat64Arrays:true,packedOccupancy:true});
const tableFor=m=>packedOcc(m)?packedMixedTable:mixedMode(m)?mixedTable:table;
// Independent map/list arena pairs. Numeric fixture ids choose a stable
// shard, never a physical slot. Global reset is only for this isolated writer
// when allocating a fresh shard; existing roots retain their own arena.
const shardCount=m=>m.includes('-eight-')?8:4,sharded=m=>m.includes('-shard-'),stagger=m=>m.includes('-shard-stagger-'),quiet=m=>m.includes('-quiet-');
const shardOf=(m,id)=>{if(!Number.isSafeInteger(id)||id<0)throw TypeError('invalid shard identity');return (m.includes('-half-')?Math.floor(id/2):id)%shardCount(m);};
const cadence=m=>48/shardCount(m);
const shardMode=m=>'schema-mixed-packed-column-bulk-range'+(packedOcc(m)?'-occupancy32':'')+'-repack48';
// Proof-only trusted publisher identity: unchanged immutable shard objects
// keep their token, changed/repacked roots receive a new token. No public wire
// contract and no claim of authenticating arbitrary external descriptors.
const shardStamps=new WeakMap();
let publisherId,nextStamp=0;
function stampFor(shard){
  let stamp=shardStamps.get(shard);
  if(stamp===undefined){
    publisherId??=globalThis.crypto.randomUUID();
    stamp=publisherId+':'+(++nextStamp);
    shardStamps.set(shard,stamp);
  }
  return stamp;
}
// Direct validated ingestion for the same packed mixed layout only.
export function buildRoadColumns(n,columns){return packedMixedTable.buildDenseColumns(n,columns);}
export function build(m,rows){
  if(groupedBounds(m))return groupedBoundsRuntime.build(rows);
  if(!sharded(m))return typed(m)?(m.includes('packed')?tableFor(m).buildPacked(rows,{fieldwise:m.includes('-fieldwise-')}):tableFor(m).build(rows)):base.build(m,rows);
  const groups=Array.from({length:shardCount(m)},()=>[]);
  for(const row of rows)groups[shardOf(m,row.id)].push(row);
  return {repacked:0,shards:groups.map(group=>{resetMap();resetSharedList();return build(shardMode(m),group);})};
}
export function edit(m,o,b,profile){
  if(groupedBounds(m))return groupedBoundsRuntime.edit(o,b,m.includes('-bulk'),profile,m.includes('-column-bulk'),false);
  if(!sharded(m))return typed(m)?tableFor(m).edit(o,b,m.includes('-bulk'),profile,m.includes('-column-bulk'),m.includes('-slotreuse-')):base.edit(m,o,b);
  const groups=Array.from({length:shardCount(m)},()=>({remove:[],upsert:[]}));
  for(const id of b.remove)groups[shardOf(m,id)].remove.push(id);
  for(const entry of b.upsert)groups[shardOf(m,entry[0])].upsert.push(entry);
  return {...o,shards:o.shards.map((s,i)=>groups[i].remove.length||groups[i].upsert.length?edit(m.includes('-slotreuse-')?shardMode(m).replace('-repack48','-slotreuse-repack48'):shardMode(m),s,groups[i]):s)};
}
export const get=(m,s,id,profile)=>groupedBounds(m)?groupedBoundsRuntime.get(s,id,profile):sharded(m)?get(shardMode(m),s.shards[shardOf(m,id)],id,profile):typed(m)?tableFor(m).get(s,id,profile,m.includes('-direct-row')):base.get(m,s,id);
export const size=(m,s)=>groupedBounds(m)?groupedBoundsRuntime.size(s):sharded(m)?s.shards.reduce((n,x)=>n+size(shardMode(m),x),0):typed(m)?tableFor(m).size(s):base.size(m,s);
// Matched fixed cadence is an experimental control, not a production policy.
// A two-revision advance window, with a hard deadline even under load.
// No future fixture knowledge and no work hidden from measured latency.
export function shouldRepack(m,rev,o,work){
  if(quiet(m)){
    const due=(o.repacked+1)*cadence(m);
    return rev>=due||(rev>=due-2&&work?.removed===0&&work.changed<=25&&!work.scan);
  }
  return stagger(m)?rev>0&&rev%cadence(m)===0:m.endsWith('-repack48')?rev>0&&rev%48===0:typed(m)?false:base.shouldRepack(m,rev,o);
}
export function repack(m,o,rev,work){
  if(groupedBounds(m))return groupedBoundsRuntime.repack(o);
  if(!sharded(m))return typed(m)?tableFor(m).repack(o,m.includes('-range-')):base.repack(m,o);
  if(!shouldRepack(m,rev,o,work))throw Error('unexpected shard repack');
  const selected=o.repacked%shardCount(m);
  return {repacked:o.repacked+1,shards:o.shards.map((s,i)=>!stagger(m)||selected===i?repack(shardMode(m),s):s)};
}
// Explicit local shard selection for the two-owner proof; the coordinator
// alone decides the global compaction schedule.
export function repackSelected(m,o,selected){
  if(!m.includes('-half-')||!Number.isInteger(selected)||selected<0||selected>=shardCount(m))throw Error('invalid owner shard');
  return {...o,shards:o.shards.map((s,i)=>i===selected?repack(shardMode(m),s):s)};
}
export function profileRepack(m,o,profile){if(groupedBounds(m))return groupedBoundsRuntime.repack(o);if(!typed(m)||sharded(m))throw Error('expected single schema owner');return tableFor(m).repack(o,m.includes('-range-'),profile);}
export const arenaUsage=(o,m)=>groupedBounds(m)?groupedBoundsRuntime.arenaUsage(o):sharded(m)?o.shards.flatMap(s=>arenaUsage(s,shardMode(m))):typed(m)?tableFor(m).arenaUsage(o):base.arenaUsage(o,m);
export function payload(m,o){
  if(groupedBounds(m))return groupedBoundsRuntime.payload(o);
  if(sharded(m)){
    const parts=o.shards.map(s=>payload(shardMode(m),s));
    const sum=key=>parts.reduce((n,x)=>n+x.memory[key],0);
    return {wire:{shards:parts.map(p=>p.wire),...(m.includes('-reuse-')?{stamps:o.shards.map(stampFor)}:{})},memory:{used:sum('used'),capacity:sum('capacity'),slots:sum('slots'),coordinateSlots:null,free:0}};
  }
  if(!typed(m))return base.payload(m,o);
  const table=tableFor(m),wire=table.wire(o),a=wire.data.arenas;
  return {wire,memory:{used:a.reduce((s,x)=>s+x.used,0),capacity:a.reduce((s,x)=>s+x.memory.buffer.byteLength,0),slots:table.slotCount(o),coordinateSlots:null,free:0}};
}
export async function attach(m,p,prev,profile){
  if(groupedBounds(m))return groupedBoundsRuntime.attach(p,prev,profile);
  if(!sharded(m))return typed(m)?tableFor(m).attach(p,prev,profile):base.attach(m,p,prev,profile);
  if(!Array.isArray(p.shards)||p.shards.length!==shardCount(m))throw Error('invalid shard wire');
  const reuse=m.includes('-reuse-'),stamps=reuse?p.stamps:undefined;
  if(reuse&&(!Array.isArray(stamps)||stamps.length!==shardCount(m)||stamps.some(s=>typeof s!=='string'||!s)||new Set(stamps).size!==stamps.length))throw Error('invalid shard stamps');
  const shards=[];let reusedShards=0;
  for(let i=0;i<shardCount(m);i++){
    if(reuse&&prev?.stamps?.[i]===stamps[i]&&prev.shards[i]){
      shards.push(prev.shards[i]);reusedShards++;
    }else shards.push(await attach(shardMode(m),p.shards[i],prev?.shards[i]));
  }
  return {shards,stamps,reusedShards};
}
export function scan(m,s,q){
  if(groupedBounds(m))return groupedBoundsRuntime.scan(s,q);
  if(sharded(m))return s.shards.flatMap(x=>scan(shardMode(m),x,q)).sort((a,b)=>a[0]-b[0]);
  const mixed=mixedMode(m);
  if(!typed(m)){
    if(!mixed)return base.scan(m,s,q);
    const out=[];
    if(m==='json-mixed-full'){
      for(const r of s.map.values())if(mixedMatches(r,q))out.push(validateMixed(r));
    }else{
      for(const v of s.map.valuesView()){
        if(v.get('active')!==true||v.get('kind')!==q.kind)continue;
        if(v.get('left')>q.right||v.get('right')<q.left||v.get('bottom')>q.top||v.get('top')<q.bottom)continue;
        if(q.reviewedOnly&&v.get('reviewed')!==true)continue;
        if(q.minimumSpeed){const speed=v.get('speedLimit');if(speed===null||speed<q.minimumSpeed)continue;}
        const r=v.toObject();if(mixedMatches(r,q))out.push(validateMixed(r));
      }
    }
    return out.sort((a,b)=>a[0]-b[0]);
  }
  const table=tableFor(m),out=[];
  const packed=packedOcc(m),slots=table.slotCount(s);
  for(let i=0,word=0;i<slots;i++){
    if(packed){if(i%32===0)word=table.occupancyWord(s,Math.floor(i/32));if(!(word&(1<<(i%32))))continue;}
    else if(!table.isLive(s,i))continue;
    if(!table.readAt(s,i,'active')||table.readAt(s,i,'kind')!==q.kind)continue;
    if(table.readAt(s,i,'left')>q.right||table.readAt(s,i,'right')<q.left||table.readAt(s,i,'bottom')>q.top||table.readAt(s,i,'top')<q.bottom)continue;
    if(mixed){
      if(q.reviewedOnly&&table.readAt(s,i,'reviewed')!==true)continue;
      if(q.minimumSpeed){const speed=table.readAt(s,i,'speedLimit');if(speed===null||speed<q.minimumSpeed)continue;}
    }
    const r=table.rowAt(s,i);if((mixed?mixedMatches:matches)(r,q))out.push((mixed?validateMixed:validate)(r));
  }
  return out.sort((a,b)=>a[0]-b[0]);
}

// Explicit broad-query proof, same validation tuples and sort order as scan().
// Avoid per-row geometry Array.from, generic row objects and repeated numeric
// tree traversals. Copy only into bounded, query-local typed scratch (not zero-copy).
const openValidationBlocks=packedMixedTable.compileNumericBlockReader(
  ['id','kind','left','bottom','right','top'],'xy',['active','reviewed','speedLimit','roadName','connections']);
const openCooperativeValidationBlocks=packedMixedTable.compileNumericBlockReader(
  ['id','kind','left','bottom','right','top'],'xy',['active','reviewed','speedLimit','roadName','connections'],{blockSize:256});
export function scanMixedBlocks(m,s,q,profile){
  if(groupedBounds(m))return groupedBoundsRuntime.scanMixedBlocks(s,q,profile);
  if(sharded(m)||!typed(m)||!packedOcc(m)||!mixedMode(m))throw Error('expected packed mixed schema');
  const table=packedMixedTable,n=table.slotCount(s),out=[],reader=openValidationBlocks(s,profile);
  let word=0,wordIndex=-1;
  for(let start=0;start<n;start+=reader.blockSize){
    const end=Math.min(n,start+reader.blockSize),v=reader.load(start,end);
    for(let j=0;j<end-start;j++){
      const i=start+j,w=Math.floor(i/32);
      if(w!==wordIndex){word=table.occupancyWord(s,w);wordIndex=w;}
      if(!(word&(1<<(i%32)))||v.kind[j]!==q.kind||
         !(v.left[j]<=q.right&&v.right[j]>=q.left&&v.bottom[j]<=q.top&&v.top[j]>=q.bottom)||
         !reader.scalar('active',j))continue;
      const reviewed=reader.scalar('reviewed',j);
      if(q.reviewedOnly&&reviewed!==true)continue;
      const speed=reader.scalar('speedLimit',j);
      if(q.minimumSpeed&&(speed===null||!(speed>=q.minimumSpeed)))continue;
      const xy=reader.arrayAt(j);
      // Consume the scratch view immediately. The independent oracle still
      // uses full materialized rows and validateMixed.
      let left=Infinity,bottom=Infinity,right=-Infinity,top=-Infinity,zero=0;
      for(let k=0;k<xy.length;k+=2){
        const x=xy[k],y=xy[k+1];
        left=Math.min(left,x);bottom=Math.min(bottom,y);right=Math.max(right,x);top=Math.max(top,y);
        if(k&&x===xy[k-2]&&y===xy[k-1])zero++;
      }
      const valid=Number.isFinite(left)&&Number.isFinite(bottom)&&Number.isFinite(right)&&Number.isFinite(top)&&
        xy.length>=4&&xy.length%2===0&&left===v.left[j]&&right===v.right[j]&&bottom===v.bottom[j]&&top===v.top[j];
      out.push([v.id[j],xy.length/2,zero,valid,left,bottom,right,top,reader.scalar('roadName',j),speed,reviewed,reader.scalar('connections',j)]);
    }
  }
  return out.sort((a,b)=>a[0]-b[0]);
}


// Proof-only copy of the production-shaped block scan with cancellation at
// 256-row boundaries. It keeps the same column reader, geometry checks,
// projection tuple and ordering as scanMixedBlocks; no partial rows escape.
export function scanMixedBlocksCooperative(m,s,q,shouldCancel,onFirstBlock){
  if(groupedBounds(m)||sharded(m)||!typed(m)||!packedOcc(m)||!mixedMode(m))throw Error('expected packed mixed schema');
  if(typeof shouldCancel!=='function')throw TypeError('cancellation check required');
  const table=packedMixedTable,n=table.slotCount(s),out=[],reader=openCooperativeValidationBlocks(s);
  let word=0,wordIndex=-1,visited=0;
  for(let start=0;start<n;start+=reader.blockSize){
    if(start>0&&shouldCancel())return {cancelled:true,visited,rows:[]};
    const end=Math.min(n,start+reader.blockSize),v=reader.load(start,end);
    for(let j=0;j<end-start;j++){
      const i=start+j,w=Math.floor(i/32);
      if(w!==wordIndex){word=table.occupancyWord(s,w);wordIndex=w;}
      if(!(word&(1<<(i%32)))||v.kind[j]!==q.kind||
         !(v.left[j]<=q.right&&v.right[j]>=q.left&&v.bottom[j]<=q.top&&v.top[j]>=q.bottom)||
         !reader.scalar('active',j))continue;
      const reviewed=reader.scalar('reviewed',j);
      if(q.reviewedOnly&&reviewed!==true)continue;
      const speed=reader.scalar('speedLimit',j);
      if(q.minimumSpeed&&(speed===null||!(speed>=q.minimumSpeed)))continue;
      const xy=reader.arrayAt(j);
      let left=Infinity,bottom=Infinity,right=-Infinity,top=-Infinity,zero=0;
      for(let k=0;k<xy.length;k+=2){
        const x=xy[k],y=xy[k+1];
        left=Math.min(left,x);bottom=Math.min(bottom,y);right=Math.max(right,x);top=Math.max(top,y);
        if(k&&x===xy[k-2]&&y===xy[k-1])zero++;
      }
      const valid=Number.isFinite(left)&&Number.isFinite(bottom)&&Number.isFinite(right)&&Number.isFinite(top)&&
        xy.length>=4&&xy.length%2===0&&left===v.left[j]&&right===v.right[j]&&bottom===v.bottom[j]&&top===v.top[j];
      out.push([v.id[j],xy.length/2,zero,valid,left,bottom,right,top,
        reader.scalar('roadName',j),speed,reviewed,reader.scalar('connections',j)]);
    }
    visited=end;
    if(start===0)onFirstBlock?.(visited);
  }
  return {cancelled:false,visited,rows:out.sort((a,b)=>a[0]-b[0])};
}

// Proof-only existing-row scalar operations, for the matched single-owner browser replay.
export function getScalar(m,s,id,field){if(groupedBounds(m))return groupedBoundsRuntime.getScalar(s,id,field);if(!typed(m)||sharded(m))throw Error('expected single schema owner');return tableFor(m).getScalar(s,id,field);}
export function patchScalars(m,s,entries){if(groupedBounds(m))return groupedBoundsRuntime.patchScalars(s,entries);if(!typed(m)||sharded(m))throw Error('expected single schema owner');return tableFor(m).patchScalars(s,entries);}

 
// Proof-only metadata inspector: identical five scalar fields and miss
// semantics for full materialization and both selective storage paths.
export const pointFields=Object.freeze(['id','roadName','speedLimit','reviewed','kind']);
const selectMetadata=packedMixedTable.compileScalarProjection(pointFields);
export function pointMetadata(m,s,id,projection){
  if(groupedBounds(m))return groupedBoundsRuntime.pointMetadata(s,id,projection);
  if(projection==='full'){
    const row=get(m,s,id);if(row===undefined)return undefined;
    const out={};for(const f of pointFields)out[f]=row[f];return out;
  }
  if(projection!=='selective')throw Error('invalid point projection');
  if(!typed(m)){
    if(m!=='json-mixed-direct')throw Error('expected JSON control');
    const view=s.map.getView(key(id));if(view===undefined)return undefined;
    const out={};for(const f of pointFields)out[f]=view.get(f);return out;
  }
  if(sharded(m)||!packedOcc(m)||!mixedMode(m))throw Error('expected packed mixed schema');
  return selectMetadata(s,id);
}

// Cold index construction reads only bounding-box projections, not geometry.
export function* spatialRows(m,s){
  if(groupedBounds(m)){yield* groupedBoundsRuntime.spatialRows(s);return;}
  const names=['id','left','bottom','right','top','active','kind'];
  if(!typed(m)){
    for(const v of s.map.valuesView()){const r={};for(const f of names)r[f]=v.get(f);yield r;}return;
  }
  const table=tableFor(m),slots=table.slotCount(s);
  for(let i=0,word=0;i<slots;i++){
    if(i%32===0)word=table.occupancyWord(s,Math.floor(i/32));
    if(!(word&(1<<(i%32))))continue;
    const r={};for(const f of names)r[f]=table.readAt(s,i,f);yield r;
  }
}
