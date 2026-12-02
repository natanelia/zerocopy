import test from 'node:test';
import assert from 'node:assert/strict';
import {Arena} from '../../dist/shared.js';
import {compileSchema} from './schema-runtime.mjs';
import {compileSnapshotBoundary} from './schema-snapshot-boundary.mjs';

const definition={id:'string',active:'boolean',enabled:'boolean?',note:'string?',samples:'number[]?'};
const createArenas=()=>({index:new Arena(),list:new Arena()});
const compiler=packedFlags=>compileSchema(definition,undefined,{packedOccupancy:true,packedFlags,createArenas});
const row=i=>({id:'r'+i,active:i%2===0,enabled:i%3===0?null:i%2===0,note:i%4===0?null:'é'+i,samples:i%5===0?null:[i,i+1]});
const rows=Array.from({length:17},(_,i)=>row(i));
const ids=Array.from({length:40},(_,i)=>'r'+i);
function compare(a,b,plain,packed){
  assert.equal(a.size(plain),b.size(packed));
  for(const id of ids)assert.deepEqual(b.get(packed,id),a.get(plain,id),id);
}
test('packed flags preserve sparse, bulk, reused slots, scalar updates, repack and retained attachments',async()=>{
  const a=compiler(false),b=compiler(true);
  for(const build of ['build','buildPacked']){
    let plain=a[build](rows),packed=b[build](rows);
    const old=packed,oldPlain=plain;
    let reader=await b.attach(structuredClone(b.wire(old)));
    compare(a,b,plain,reader);
    await assert.rejects(a.attach(b.wire(old)),/schema mismatch/);
    await assert.rejects(b.attach(a.wire(plain)),/schema mismatch/);
    for(const [batch,reuse] of [
      [{remove:[],upsert:[[rows[0].id,{...rows[0],active:false,enabled:true,note:'new',samples:[]}],[rows[1].id,{...rows[1],active:true,enabled:null,note:null,samples:null}]]},false],
      [{remove:[],upsert:Array.from({length:13},(_,i)=>[row(i+17).id,row(i+17)])},false],
      [{remove:['r2','r3'],upsert:[[row(31).id,row(31)],[row(32).id,row(32)]]},true],
      [{remove:['r9'],upsert:[]},false]
    ]){
      plain=a.edit(plain,batch,true,undefined,true,reuse);
      packed=b.edit(packed,batch,true,undefined,true,reuse);
      compare(a,b,plain,packed);
      reader=await b.attach(structuredClone(b.wire(packed)),reader);
      compare(a,b,plain,reader);
      compare(a,b,oldPlain,old);
    }
    const patches=[['r0',{active:true,enabled:false,note:null}],['r1',{active:false,enabled:true,note:'again'}]];
    plain=a.patchScalars(plain,patches);packed=b.patchScalars(packed,patches);
    compare(a,b,plain,packed);
    plain=a.repack(plain,true);packed=b.repack(packed,true);
    compare(a,b,plain,packed);
    compare(a,b,plain,await b.attach(structuredClone(b.wire(packed,{copy:true}))));
    compare(a,b,oldPlain,await b.attach(structuredClone(b.wire(old))));
  }
});
test('dense ingress matches ordinary build and nullable boolean distinguishes false from null',async()=>{
  const a=compiler(false),b=compiler(true),n=rows.length;
  const source={id:{values:rows.map(r=>r.id)},active:{values:rows.map(r=>r.active)}};
  for(const name of ['enabled','note'])source[name]={values:rows.map(r=>r[name]??(name==='enabled'?false:'')),present:rows.map(r=>r[name]!==null)};
  let at=0;const values=[],counts=[],data=[];
  for(const r of rows){values.push(at);counts.push(r.samples?.length??0);if(r.samples){data.push(...r.samples);at+=r.samples.length;}}
  source.samples={values,counts,data:Float64Array.from(data),present:rows.map(r=>r.samples!==null)};
  compare(a,b,a.buildPacked(rows),b.buildDenseColumns(n,source));
  const boundary=compileSnapshotBoundary(definition,{packedFlags:true,createArenas});
  const empty=boundary.build([]),first=boundary.edit(empty,{remove:[],upsert:rows.map(r=>[r.id,r])});
  const attached=await boundary.attach(boundary.wire(first));
  for(const r of rows)assert.deepEqual(boundary.get(attached,r.id),r);
  assert.throws(()=>boundary.patchScalars(attached,[['r0',{active:true}]]),/read-only/);
  const latest=boundary.patchScalars(first,[['r0',{enabled:false}],['r1',{enabled:null}]]);
  assert.equal(boundary.get(latest,'r0').enabled,false);
  assert.equal(boundary.get(latest,'r1').enabled,null);
  assert.equal(boundary.get(first,'r0').enabled,null);
});