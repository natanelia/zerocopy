import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {compileSchema} from './schema-runtime.mjs';
import {compileSnapshotBoundary} from './schema-snapshot-boundary.mjs';
const definition={id:'string',speed:'number',weight:'number',xy:'number[]',name:'string?'};
const reordered={id:'string',weight:'number',speed:'number',xy:'number[]',name:'string?'};
const row={id:'道路/🛣️',speed:30,weight:900,xy:[1,2,3,4],name:null};
const changed={...row,speed:50,xy:[5,6],name:'é'};

test('reproduce wrong-field projection in unguarded real storage',async()=>{
  const a=compileSchema(definition),b=compileSchema(reordered);
  const old=a.buildPacked([row]),other=b.buildPacked([row]);
  const select=a.compileScalarProjection(['speed']);
  assert.deepEqual(select(old,row.id),{speed:30});
  assert.deepEqual(select(other,row.id),{speed:900});
  const attached=await b.attach(structuredClone(b.wire(other)));
  assert.deepEqual(select(attached,row.id),{speed:900});
  const scan=a.compileNumericBlockReader(['speed'],'xy',[]);
  assert.equal(scan(old).load(0,1).speed[0],30);
  assert.equal(scan(other).load(0,1).speed[0],900);
  await assert.rejects(a.attach(b.wire(other)),/schema mismatch/);
});

test('opaque handles reject foreign roots and forgery, preserve old/forked/attached roots',async()=>{
  const a=compileSnapshotBoundary(definition),b=compileSnapshotBoundary(reordered);
  const same=compileSnapshotBoundary(definition);
  const old=a.build([row]),other=b.build([row]),empty=b.build([]),identical=same.build([row]);
  const select=a.project(['speed','name','weight']);
  assert(Object.isFrozen(old));assert.deepEqual(Reflect.ownKeys(old),[]);
  for(const foreign of [other,empty,identical,{},null,structuredClone(old)]){
    assert.throws(()=>a.get(foreign,'missing'),/foreign schema/);
    assert.throws(()=>a.size(foreign),/foreign schema/);
    assert.throws(()=>select(foreign,'missing'),/foreign schema/);
    assert.throws(()=>a.edit(foreign,{remove:[],upsert:[]}),/foreign schema/);
    assert.throws(()=>a.patchScalars(foreign,[]),/foreign schema/);
    assert.throws(()=>a.wire(foreign),/foreign schema/);
  }
  for(const fields of [[],new Array(1),['speed',,'name'],['xy'],['speed','speed'],['missing']])
    assert.throws(()=>a.project(fields),TypeError);
  const reader=await a.attach(structuredClone(a.wire(old)));
  const sameReader=await same.attach(structuredClone(a.wire(old)));
  await assert.rejects(a.attach(b.wire(other)),/schema mismatch/);
  await assert.rejects(a.attach(a.wire(old),other),/foreign schema/);
  assert.throws(()=>a.edit(reader,{remove:[],upsert:[]}),/read-only/);
  assert.throws(()=>a.patchScalars(reader,[]),/read-only/);
  assert.throws(()=>a.wire(reader),/read-only/);
  const next=a.edit(old,{remove:[],upsert:[[row.id,changed]]});
  const fork=a.patchScalars(old,[[row.id,{speed:80}]]);
  const nextReader=await a.attach(structuredClone(a.wire(next)),reader);
  for(const [snapshot,expected] of [[old,row],[reader,row],[next,changed],[nextReader,changed],[fork,{...row,speed:80}]]){
    assert.deepEqual(a.get(snapshot,row.id),expected);
    assert.deepEqual(select(snapshot,row.id),{speed:expected.speed,name:expected.name,weight:expected.weight});
    assert.deepEqual(Object.keys(select(snapshot,row.id)),['speed','name','weight']);
    assert.equal(select(snapshot,'missing'),undefined);
  }
  assert.deepEqual(same.get(sameReader,row.id),row);
  const result=a.get(nextReader,row.id);result.xy[0]=-100;result.name='changed';
  assert.deepEqual(a.get(nextReader,row.id),changed);
  assert.deepEqual(a.get(old,row.id),row);
});

test('actual worker retains old snapshot across publication and rejects mutation',async()=>{
  const table=compileSnapshotBoundary(definition),old=table.build([row]);
  const next=table.edit(old,{remove:[],upsert:[[row.id,changed]]});
  const worker=new Worker(new URL('./schema-snapshot-boundary-worker.mjs',import.meta.url),{
    workerData:{definition,reordered,id:row.id,old:table.wire(old),next:table.wire(next)},
  });
  try{
    const result=await new Promise((resolve,reject)=>{
      worker.once('message',resolve);worker.once('error',reject);
      worker.once('exit',code=>{if(code!==0)reject(Error('worker exit '+code));});
    });
    assert.deepEqual(result,{before:row,retained:row,after:changed,projected:{speed:50},foreignRejected:true,mutationRejected:true});
  }finally{await worker.terminate();}
});
