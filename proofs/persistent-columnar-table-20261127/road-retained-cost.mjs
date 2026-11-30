// Proof-only cost model. No new storage or reclamation behavior.
// Same real road inputs and persistent schema as road-churn.mjs.
// Three named retained roots, exact full hashes, two actual readers.
// Segment estimates count raw Float64 payloads only; no allocator or RSS claim.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {Worker,isMainThread,parentPort} from 'node:worker_threads';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {configureMemory,compactMany,getWorkerData} from '../../dist/shared.js';
import {build,edit,get,payload,attach,patchScalars,profileRepack} from './schema-lane-runtime.mjs';
import {bounds,digest,equal,validateMixed} from './lane-fixture.mjs';
const m='schema-mixed-packed-column-bulk-range-direct-row-occupancy32-fieldwise-proof';
const revisions=[0,1024,2048], names=revisions.map(r=>'r'+r);
const structures=o=>({index:o.index,...o.columns});
const used=s=>getWorkerData(s,{copy:false}).arenas.reduce((a,b)=>a+b.used,0);
const hash=(s,n)=>digest(n,i=>get(m,s,i));
function layout(roots){
  const flat={};
  for(const [name,root] of roots)for(const [k,v] of Object.entries(structures(root)))flat[name+'_'+k]=v;
  return flat;
}
function unpack(flat,name,template){
  return {index:flat[name+'_index'],columns:Object.fromEntries(Object.keys(template.columns).map(k=>[k,flat[name+'_'+k]]))};
}
function intervalCount(ranges){
  ranges.sort((a,b)=>a[0]-b[0]);let total=0,end=0;
  for(const [s,e] of ranges){if(e>end){total+=e-Math.max(s,end);end=e;}}
  return total;
}
// Equal numeric offsets in different persistent roots need not contain equal
// values (same-length edits path-copy existing slots). Union here is only a
// count of logical addresses, not physical aliases or reachable allocator bytes.
function ranges(root){
  const c=root.columns,out=[];
  for(let i=0;i<c.f0.size;i++){
    if(!((c.occupied.get(i>>>5)>>>(i%32))&1))continue;
    const start=c.f7.get(i),count=c.f7n.get(i);
    assert(Number.isSafeInteger(start)&&Number.isSafeInteger(count)&&start>=0&&count>=0&&start+count<=c.f7a.size);
    if(count)out.push([start,start+count]);
  }
  return out;
}
// Hypothetical immutable whole-geometry segments. Each geometry change appends
// a new version (even if it restores an older value); scalar edits do not.
// No dedup, no block-level path copy, no actual allocation or reuse.
function segmentModel(target,n){
  const bytes=[],segmentOf=[],segmentBytes=[],current=new Uint32Array(n),held=[];
  let active=-1;
  const append=(id,len)=>{
    const b=len*8;
    if(active<0||segmentBytes[active]+b>target){active=segmentBytes.length;segmentBytes.push(0);}
    const v=bytes.length;bytes.push(b);segmentOf.push(active);segmentBytes[active]+=b;current[id]=v;
  };
  const stats=sets=>{
    const versions=new Set(),segments=new Set();
    for(const ids of sets)for(const v of ids){versions.add(v);segments.add(segmentOf[v]);}
    const live=[...versions].reduce((a,v)=>a+bytes[v],0);
    const pinned=[...segments].reduce((a,s)=>a+segmentBytes[s],0);
    const allocated=segmentBytes.reduce((a,b)=>a+b,0);
    return {liveVersionBytes:live,pinnedSegmentPayloadBytes:pinned,allocatedPayloadBytes:allocated,wholeSegmentReclaimablePayloadBytes:allocated-pinned,pinnedObsoletePayloadBytes:pinned-live,segments:segmentBytes.length,pinnedSegments:segments.size};
  };
  return {append,hold:()=>held.push(current.slice()),report:()=>({target,current:stats([current]),retained:stats(held)})};
}
if(!isMainThread){
  let held=[];
  parentPort.on('message',async msg=>{
    try{
      if(msg.kind==='hold'){
        held=[];for(const wire of msg.wires)held.push(await attach(m,wire));
        parentPort.postMessage({hashes:await Promise.all(held.map(s=>hash(s,msg.n)))});
      }else if(msg.kind==='handoff'){
        const next=[];for(const wire of msg.wires)next.push(await attach(m,wire));
        const oldHashes=await Promise.all(held.map(s=>hash(s,msg.n)));
        const newHashes=await Promise.all(next.map(s=>hash(s,msg.n)));
        held=next;parentPort.postMessage({oldHashes,newHashes});
      }else throw Error('unknown message');
    }catch(e){parentPort.postMessage({error:String(e),stack:e.stack});}
  });
}else if(process.argv[2]==='trial'){
  const pattern=process.argv[3],n=Number(process.argv[4]);
  assert(['restore','permanent'].includes(pattern));
  configureMemory({maximumBytes:512*1024*1024});
  const input=JSON.parse(readFileSync('road-input/roads-'+n+'.json','utf8'));
  assert.equal(input.length,n);
  const ref=input.slice(),models=[segmentModel(256*1024,n),segmentModel(1024*1024,n)];
  for(let i=0;i<n;i++){assert.equal(input[i].id,i);assert(validateMixed(input[i])[3]);for(const model of models)model.append(i,input[i].xy.length);}
  const long=input.slice().sort((a,b)=>b.xy.length-a.xy.length||a.id-b.id).slice(0,32).map(r=>r.id);
  const getId=cycle=>cycle%8===0?long[Math.floor(cycle/8)%long.length]:(Math.imul(cycle+1,8191)>>>0)%n;
  let owner=build(m,input),saved;
  const roots=[],hashes=[],ops=[];
  const retain=async name=>{
    roots.push([name,owner]);hashes.push(await digest(n,i=>ref[i]));for(const model of models)model.hold();
  };
  await retain(names[0]);
  for(let rev=1;rev<=2048;rev++){
    const cycle=Math.floor((rev-1)/4),k=(rev-1)%4,id=getId(cycle),old=ref[id];
    let row,scalar=false,op;
    if(k===0){saved=old;const xy=old.xy.slice();xy[2]+=0.25;row={...old,xy,...bounds(xy)};op='move';}
    else if(k===1){const xy=old.xy.slice();xy.splice(2,0,(xy[0]+xy[2])/2,(xy[1]+xy[3])/2);row={...old,xy,...bounds(xy)};op='insert';}
    else if(k===2&&pattern==='restore'){row=saved;op='restore';}
    else if(k===2&&cycle%2===0){const xy=old.xy.slice();xy.splice(2,2);row={...old,xy,...bounds(xy)};op='remove-inserted';}
    else{scalar=true;row={...old,reviewed:pattern==='restore'?saved.reviewed:!old.reviewed};op='scalar';}
    assert(validateMixed(row)[3]);
    const before=performance.now();
    owner=scalar?patchScalars(m,owner,[[id,{reviewed:row.reviewed}]]):edit(m,owner,{remove:[],upsert:[[id,row]]});
    const editMs=performance.now()-before;
    ref[id]=row;equal(get(m,owner,id),row,'edited row');
    if(!scalar)for(const model of models)model.append(id,row.xy.length);
    ops.push({rev,id,op,editMs,coordinates:row.xy.length});
    if(rev===1024||rev===2048)await retain('r'+rev);
  }
  for(let i=0;i<roots.length;i++)assert.equal(await hash(roots[i][1],n),hashes[i]);
  if(pattern==='restore')assert.equal(hashes[0],hashes[2]);else assert.notEqual(hashes[0],hashes[2]);
  const allRanges=roots.map(([name,s])=>({name,slots:s.columns.f7a.size,ranges:ranges(s)}));
  const perRoot=allRanges.map(({name,slots,ranges})=>{const live=intervalCount(ranges);return {name,logicalSlots:slots,liveLogicalSlots:live,obsoleteLogicalSlots:slots-live};});
  const unionLogicalSlots=intervalCount(allRanges.flatMap(x=>x.ranges));
  const flat=layout(roots),originalUsed=used(flat),currentUsed=used(structures(owner));
  const timed=fn=>{const start=performance.now(),value=fn();return {value,ms:performance.now()-start};};
  const cur=timed(()=>compactMany(structures(owner)));
  const curRoot={index:cur.value.index,columns:Object.fromEntries(Object.keys(owner.columns).map(k=>[k,cur.value[k]]))};
  assert.equal(await hash(curRoot,n),hashes.at(-1));
  const retained=timed(()=>compactMany(flat));
  const packed=names.map(name=>unpack(retained.value,name,owner));
  for(let i=0;i<packed.length;i++)assert.equal(await hash(packed[i],n),hashes[i]);
  const profile={},semantic=timed(()=>profileRepack(m,owner,profile));
  assert.equal(await hash(semantic.value,n),hashes.at(-1));
  const oldWires=roots.map(([,s])=>payload(m,s).wire),newWires=packed.map(s=>payload(m,s).wire);
  const ws=Array.from({length:2},()=>new Worker(new URL(import.meta.url)));
  const ask=(w,msg)=>new Promise((resolve,reject)=>{
    const cleanup=()=>{clearTimeout(timer);w.off('message',on);w.off('error',err);w.off('exit',exit);};
    const err=e=>{cleanup();reject(e);},exit=code=>err(Error('worker exit '+code)),on=a=>{cleanup();a.error?reject(Error(a.error+'\n'+a.stack)):resolve(a);};
    const timer=setTimeout(()=>err(Error('worker timeout')),180000);
    w.once('message',on);w.once('error',err);w.once('exit',exit);try{w.postMessage(msg);}catch(e){err(e);}
  });
  try{
    for(const a of await Promise.all(ws.map(w=>ask(w,{kind:'hold',wires:oldWires,n}))))equal(a.hashes,hashes,'reader old roots');
    for(const a of await Promise.all(ws.map(w=>ask(w,{kind:'handoff',wires:newWires,n}))))equal(a,{oldHashes:hashes,newHashes:hashes},'reader all-root handoff');
  }finally{await Promise.all(ws.map(w=>w.terminate()));}
  const handoffUsed=used({...flat,...Object.fromEntries(Object.entries(retained.value).map(([k,v])=>['packed_'+k,v]))});
  console.log(JSON.stringify({pattern,n,hashes,ops,perRoot,unionLogicalSlots,models:models.map(x=>x.report()),originalUsed,currentUsed,currentPrimitive:{ms:cur.ms,used:used(cur.value)},retainedPrimitive:{ms:retained.ms,used:used(retained.value),handoffUsed},semanticCurrent:{ms:semantic.ms,used:used(structures(semantic.value)),profile},verified:true}));
}else{
  const [, , output,pattern,count]=process.argv,report={pattern,n:Number(count),rows:[]};
  for(let round=-1;round<3;round++){
    const c=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'trial',pattern,count],{encoding:'utf8',maxBuffer:16*1024*1024,timeout:360000});
    if(c.status!==0){report.failure={round,status:c.status,signal:c.signal,error:String(c.error??''),stderr:c.stderr};writeFileSync(output,JSON.stringify(report,null,2));throw Error(JSON.stringify(report.failure));}
    const row=JSON.parse(c.stdout);assert(row.verified);row.round=round;report.rows.push(row);writeFileSync(output,JSON.stringify(report));const {ops,...summary}=row;console.log(JSON.stringify(summary));
  }
}
