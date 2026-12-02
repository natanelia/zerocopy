// Allocation attribution, not a performance benchmark or proposed layout.
// Same logical rows, prior edits, and target batch in each physical ordering.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Arena,SharedMap,getWorkerData,initWorker} from '../../dist/shared.js';
import {compileSchema} from './schema-runtime.mjs';

const definition={id:'string',quantity:'number',price:'number',active:'boolean',zone:'number',note:'string?',samples:'number[]?'};
const fields=Object.keys(definition);
const key=i=>(i%19===0?'貨物/📦/':'sku/')+((Math.imul(i+1,2654435761)>>>0).toString(36))+'/'+i;
const labels=['','école','倉庫/北','fragile','📦','A\0B'];
function row(i){
  return {id:key(i),quantity:(i*71)%1009,price:((i*113)%100003)/100,active:i%7!==0,zone:i%47,
    note:i%13===0?null:labels[i%labels.length]+(i%3===0?'':String(i%128)),
    samples:i%11===0?null:Array.from({length:i%67===0?128:i%17},(_,j)=>((i*19+j*13)%10001)/10)};
}
const [size,countArg,layout]=process.argv.slice(2);
const n=Number(size), count=Number(countArg);
assert([10000,100000].includes(n));
assert([32,n/100].includes(count));
assert(['original','clustered'].includes(layout));
const rows=Array.from({length:n},(_,i)=>row(i));
const oracle=new Map(rows.map(r=>[r.id,r]));
const targetIds=Array.from({length:count},(_,j)=>key((3*197+j*97)%n));
const targets=new Set(targetIds);
assert.equal(targets.size,count);
const ordered=layout==='original'?rows:[...rows.filter(r=>targets.has(r.id)),...rows.filter(r=>!targets.has(r.id))];
assert.equal(ordered.length,n);
const slotById=new Map(ordered.map((r,i)=>[r.id,i]));
assert.equal(slotById.size,n);
const digest=get=>{
  const h=createHash('sha256');
  for(let i=0;i<n;i++){const r=get(key(i));h.update(JSON.stringify(fields.map(f=>r[f]))+'\n');}
  return h.digest('hex');
};
const allocations=[];
let recording=false;
const table=compileSchema(definition,undefined,{packedOccupancy:true,packedFlags:true,
  createArenas:()=>({index:new Arena(),list:new Arena()}),
  onAllocation(e){if(recording)allocations.push(e);}
});
let schema=table.buildPacked(ordered);
let json=new SharedMap('object',0,undefined,new Arena()).setMany(rows.map(r=>[r.id,r]));
const schemaUsed=s=>table.wire(s).data.arenas.reduce((sum,a)=>sum+a.used,0);
const jsonUsed=s=>getWorkerData({map:s},{copy:false}).arenas.reduce((sum,a)=>sum+a.used,0);
const initial={schema:schemaUsed(schema),json:jsonUsed(json)};
function change(ids,step,arrays=false){
  return ids.map((id,j)=>{
    const old=oracle.get(id);assert(old);
    return [id,{...old,quantity:old.quantity+step,active:!old.active,
      note:step%2?'更新/'+step:old.note,
      samples:arrays?[step,j,j+1,0]:old.samples}];
  });
}
for(const [count,step] of [[1,1],[32,2]]){
  const batch=change(Array.from({length:count},(_,j)=>key((step*197+j*97)%n)),step);
  schema=table.edit(schema,{remove:[],upsert:batch},true,undefined,true);
  json=json.setMany(batch);
  for(const [k,r] of batch)oracle.set(k,r);
}
const before={schema:schemaUsed(schema),json:jsonUsed(json)};
const oldDigest=digest(k=>oracle.get(k));
const oldReader=await table.attach(structuredClone(table.wire(schema)));
const batch=change(targetIds,3,true);
let appended=0,sameLengthChanged=0;
for(const [id,next] of batch){
  const old=oracle.get(id),a=old.samples??[],b=next.samples??[];
  if(a.length!==b.length)appended+=b.length;
  else for(let j=0;j<a.length;j++)if(!Object.is(a[j],b[j]))sameLengthChanged++;
  oracle.set(id,next);
}
const profile={preserveBulk:true};
recording=true;
const next=table.edit(schema,{remove:[],upsert:batch},true,profile,true);
recording=false;
assert.equal(profile.path,'sparse-plan');
const nextJson=json.setMany(batch);
const after={schema:schemaUsed(next),json:jsonUsed(nextJson)};
const delta={schema:after.schema-before.schema,json:after.json-before.json};
assert.equal(allocations.reduce((s,a)=>s+a.bytes,0),delta.schema);
const newDigest=digest(k=>oracle.get(k));
const shared=await table.attach(structuredClone(table.wire(next)),oldReader);
const copied=await table.attach(structuredClone(table.wire(next,{copy:true})));
for(const [s,d] of [[schema,oldDigest],[oldReader,oldDigest],[next,newDigest],[shared,newDigest],[copied,newDigest]])
  assert.equal(digest(k=>table.get(s,k,undefined,true)),d);
assert.equal(digest(k=>json.get(k)),oldDigest);
assert.equal(digest(k=>nextJson.get(k)),newDigest);
// Count logical 32-slot buckets, not actual native node traversals. Strings
// can use a different layout. Record actual allocation bytes independently.
function buckets(indices){
  return {values:indices.length,groups32:new Set(indices.map(i=>Math.floor(i/32))).size,
    groups1024:new Set(indices.map(i=>Math.floor(i/1024))).size,
    groups32768:new Set(indices.map(i=>Math.floor(i/32768))).size};
}
const slots=targetIds.map(id=>slotById.get(id));
const physical=['f1','f2','f4','f5','f6','f6n'];
const roots={};
for(const r of physical){
  roots[r]=buckets(slots.filter(i=>!Object.is(schema.columns[r].get(i),next.columns[r].get(i))));
}
const words=[...new Set(slots.map(i=>Math.floor(i/10)))];
roots.flags=buckets(words.filter(i=>!Object.is(schema.columns.flags.get(i),next.columns.flags.get(i))));
console.log(JSON.stringify({n,count,layout,initial,before,after,delta,roots,slots:buckets(slots),
  allocations,appendedNumericValues:appended,sameLengthChanged,oldDigest,newDigest,fullRootChecks:7,verified:true}));
