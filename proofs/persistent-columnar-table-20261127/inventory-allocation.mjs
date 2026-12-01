// Diagnostic only: attribute the exact revision-3 mixed-inventory allocation
// excess, then split it into independent counterfactual edits. The generator
// and first two revisions are pinned to hardened-inventory.mjs (9f41117).
// No timing measurements: onAllocation inspects each root's arena before/after.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Arena,SharedMap,getWorkerData,initWorker} from '../../dist/shared.js';
import {compileSchema} from './schema-runtime.mjs';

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
const projected=r=>r===undefined?undefined:Object.fromEntries(projection.map(f=>[f,r[f]]));
function digest(n,get){
  const hash=createHash('sha256');
  for(let i=0;i<n;i++){const r=get(key(i));hash.update(JSON.stringify(r===undefined?null:fields.map(f=>r[f]))+'\n');}
  return hash.digest('hex');
}

const n=Number(process.argv[2]),scenario=process.argv[3];
assert([10000,100000].includes(n));
assert(['scalar','same-length','changed-length','combined'].includes(scenario));
const rows=Array.from({length:n},(_,i)=>row(i)),oracle=new Map(rows.map(r=>[r.id,r]));
let recording=false;const allocations=[];
const table=compileSchema(definition,undefined,{packedOccupancy:true,createArenas:allocate,
  onAllocation(event){if(recording)allocations.push(event);}});
let schema=table.buildPacked(rows),json=new SharedMap('object',0,undefined,new Arena()).setMany(rows.map(r=>[r.id,r]));
function change(count,step,variant){
  return Array.from({length:count},(_,j)=>{
    const k=key((step*197+j*97)%n),old=oracle.get(k);
    assert(old);
    const scalar={quantity:old.quantity+step,active:!old.active,note:step%2?'更新/'+step:old.note};
    const lengthPreserving=old.samples===null?null:old.samples.map((v,i)=>v+step+i);
    if(variant==='scalar')return [k,{...old,...scalar}];
    if(variant==='same-length')return [k,{...old,samples:lengthPreserving}];
    if(variant==='changed-length')return [k,{...old,samples:[step,j,j+1,0]}];
    return [k,{...old,...scalar,samples:[step,j,j+1,0]}];
  });
}
function applyPrior(batch){
  schema=table.edit(schema,{remove:[],upsert:batch},true,undefined,true);
  json=json.setMany(batch);
  for(const [k,r] of batch)oracle.set(k,r);
}
applyPrior(change(1,1,'scalar'));
applyPrior(change(32,2,'scalar'));
const schemaUsed=s=>table.wire(s).data.arenas.reduce((sum,a)=>sum+a.used,0);
const jsonUsed=s=>getWorkerData({map:s},{copy:false}).arenas.reduce((sum,a)=>sum+a.used,0);
const before={schema:schemaUsed(schema),json:jsonUsed(json)};
const expected=n===10000?{schema:2637320,json:2104628}:{schema:25293360,json:20907496};
assert.deepEqual(before,expected,'exact prior revision prefixes');
const oldDigest=digest(n,k=>oracle.get(k)),readSchema=(s,k)=>table.get(s,k,undefined,true);
const oldReader=await table.attach(structuredClone(table.wire(schema)));
const oldJsonReader=(await initWorker(structuredClone(getWorkerData({map:json},{copy:false})))).map;
const batch=change(n/100,3,scenario);
let changedLengths=0,appendedNumericValues=0,sameLengthChangedValues=0;
for(const [k,next] of batch){
  const old=oracle.get(k),a=old.samples??[],b=next.samples??[];
  if(a.length!==b.length){changedLengths++;appendedNumericValues+=b.length;}
  else for(let j=0;j<a.length;j++)if(!Object.is(a[j],b[j]))sameLengthChangedValues++;
  oracle.set(k,next);
}
const profile={preserveBulk:true};
recording=true;
const next=table.edit(schema,{remove:[],upsert:batch},true,profile,true);
recording=false;
const nextJson=json.setMany(batch);
const after={schema:schemaUsed(next),json:jsonUsed(nextJson)};
const delta={schema:after.schema-before.schema,json:after.json-before.json};
assert.equal(allocations.reduce((s,a)=>s+a.bytes,0),delta.schema,'every allocation attributed');
if(scenario==='combined')assert.deepEqual(delta,n===10000?{schema:147320,json:23180}:{schema:1453336,json:245004},'exact original revision-3 deltas');
const newDigest=digest(n,k=>oracle.get(k));
const newReader=await table.attach(structuredClone(table.wire(next)),oldReader);
const newJsonReader=(await initWorker(structuredClone(getWorkerData({map:nextJson},{copy:false})),{previous:{map:oldJsonReader}})).map;
for(const [snap,expectedDigest] of [[schema,oldDigest],[oldReader,oldDigest],[next,newDigest],[newReader,newDigest]])assert.equal(digest(n,k=>readSchema(snap,k)),expectedDigest);
for(const [snap,expectedDigest] of [[json,oldDigest],[oldJsonReader,oldDigest],[nextJson,newDigest],[newJsonReader,newDigest]])assert.equal(digest(n,k=>snap.get(k)),expectedDigest);
const names=Object.keys(definition),byRoot={occupied:'occupied',index:'index'};
for(const [i,name] of names.entries()){
  const r='f'+i;byRoot[r]=name;byRoot[r+'p']=name+'.present';byRoot[r+'n']=name+'.count';byRoot[r+'a']=name+'.values';
}
const perField=allocations.map(({root,op,bytes})=>({root:byRoot[root]??root,op,bytes}));
const plans=Object.fromEntries(Object.entries(profile.columns).map(([root,{patch,append}])=>[byRoot[root]??root,{patch,append}]));
console.log(JSON.stringify({n,scenario,rowsChanged:batch.length,before,after,delta,changedLengths,appendedNumericValues,appendedNumericValueBytes:8*appendedNumericValues,sameLengthChangedValues,perField,plans,verified:true,fullRootChecks:8}));
