// Proof-only grouped four-bound storage for the real-road replay.
// The public row shape remains unchanged. Four co-mutated numeric bounds share
// one interleaved SharedList; all other columns retain the existing schema path.
import {Arena,SharedList,SharedMap,getWorkerData,initWorker} from '../../dist/shared.js';
import {compileSchema} from './schema-runtime.mjs';
import {key,mixedMatches,validateMixed} from './lane-fixture.mjs';

const publicFields=['id','kind','active','left','bottom','right','top','xy','roadName','speedLimit','reviewed','connections'];
const pointFields=Object.freeze(['id','roadName','speedLimit','reviewed','kind']);
const baseDefinition={id:'number',kind:'number',active:'boolean',xy:'number[]',roadName:'string?',speedLimit:'number?',reviewed:'boolean',connections:'number[]?'};
const signature=JSON.stringify([
  ['id','number',false],['kind','number',false],['active','boolean',false],['xy','number[]',false],
  ['roadName','string',true],['speedLimit','number',true],['reviewed','boolean',false],['connections','number[]',true]
])+'|occupancy32|bounds4-interleaved-v1';
let lastArenas;
const table=compileSchema(baseDefinition,key,{
  allowFloat64Arrays:true,
  packedOccupancy:true,
  createArenas:()=>{lastArenas={index:new Arena(),list:new Arena()};return lastArenas;}
});
const projection=table.compileScalarProjection(pointFields);
const openReader=table.compileNumericBlockReader(
  ['id','kind'],'xy',['active','reviewed','speedLimit','roadName','connections']
);
const finite=v=>{
  if(typeof v!=='number'||!Number.isFinite(v))throw TypeError('finite bound required');
  return v===0?0:v;
};
function capture(row){
  if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).length!==publicFields.length)throw TypeError('row shape');
  const values={};
  for(const name of publicFields){
    if(!Object.hasOwn(row,name))throw TypeError('missing field');
    values[name]=row[name];
  }
  return {
    id:values.id,
    base:{id:values.id,kind:values.kind,active:values.active,xy:values.xy,roadName:values.roadName,
      speedLimit:values.speedLimit,reviewed:values.reviewed,connections:values.connections},
    bounds:[finite(values.left),finite(values.bottom),finite(values.right),finite(values.top)]
  };
}
function flattenBounds(rows){
  const values=new Float64Array(rows.length*4);
  for(let i=0;i<rows.length;i++)values.set(rows[i].bounds,i*4);
  return values;
}
function getAt(s,slot){
  const at=slot*4,c=s.bounds;
  return {
    id:table.readAt(s,slot,'id'),
    kind:table.readAt(s,slot,'kind'),
    active:table.readAt(s,slot,'active'),
    left:c.get(at),
    bottom:c.get(at+1),
    right:c.get(at+2),
    top:c.get(at+3),
    xy:table.readAt(s,slot,'xy'),
    roadName:table.readAt(s,slot,'roadName'),
    speedLimit:table.readAt(s,slot,'speedLimit'),
    reviewed:table.readAt(s,slot,'reviewed'),
    connections:table.readAt(s,slot,'connections')
  };
}
export function build(rows){
  if(!Array.isArray(rows))throw TypeError('rows required');
  const captured=rows.map(capture);
  const base=table.buildPacked(captured.map(x=>x.base),{fieldwise:true});
  if(!lastArenas?.list)throw Error('missing list arena');
  const bounds=new SharedList('number',0,0,0,lastArenas.list).pushMany(flattenBounds(captured));
  if(bounds.size!==table.slotCount(base)*4)throw Error('bounds build length');
  return {...base,bounds};
}
export function edit(s,batch,packedPayloads=true,profile,columnBulk=true,reuseDeletedSlots=false){
  if(reuseDeletedSlots)throw Error('grouped bounds proof does not enable slot reuse');
  if(!Array.isArray(batch?.remove)||!Array.isArray(batch?.upsert))throw TypeError('invalid edit batch');
  const captured=batch.upsert.map(([id,row])=>({id,...capture(row)}));
  const base=table.edit(s,{remove:batch.remove,upsert:captured.map(x=>[x.id,x.base])},
    packedPayloads,profile,columnBulk,false);
  const patches=[],appended=[];
  for(const item of captured){
    const slot=s.index.get(key(item.id));
    if(slot===undefined){appended.push(...item.bounds);continue;}
    if(!table.isLive(s,slot)||table.readAt(s,slot,'id')!==item.id)throw Error('bounds slot identity mismatch');
    const offset=slot*4;
    for(let field=0;field<4;field++){
      if(!Object.is(s.bounds.get(offset+field),item.bounds[field]))patches.push([offset+field,item.bounds[field]]);
    }
  }
  let bounds=s.bounds;
  if(patches.length)bounds=bounds.setMany(patches);
  if(appended.length)bounds=bounds.pushMany(Float64Array.from(appended));
  if(bounds.size!==table.slotCount(base)*4)throw Error('bounds edit length');
  return {...base,bounds};
}
export function get(s,id){
  const slot=s.index.get(key(id));
  if(slot===undefined)return undefined;
  if(!table.isLive(s,slot)||table.readAt(s,slot,'id')!==id)throw Error('slot identity mismatch');
  return getAt(s,slot);
}
export const size=s=>table.size(s);
export function wire(s,{copy=false}={}){
  return {signature,data:getWorkerData({index:s.index,...s.columns,bounds:s.bounds},{copy})};
}
export function payload(s){
  const value=wire(s),arenas=value.data.arenas;
  return {wire:value,memory:{
    used:arenas.reduce((sum,a)=>sum+a.used,0),
    capacity:arenas.reduce((sum,a)=>sum+a.memory.buffer.byteLength,0),
    slots:table.slotCount(s),coordinateSlots:null,free:0
  }};
}
export async function attach(p,previous,profile){
  if(p?.signature!==signature)throw TypeError('schema mismatch');
  const start=performance.now();
  const attached=await initWorker(p.data,{previous:previous?.attached});
  const opened=performance.now();
  const {index,bounds,...columns}=attached;
  if(!(index instanceof SharedMap)||index.valueType!=='number'||
     !(bounds instanceof SharedList)||bounds.type!=='number'||Object.keys(attached).length!==18)throw TypeError('grouped root shape');
  const n=columns.f0?.size;
  if(!Number.isSafeInteger(n)||bounds.size!==n*4||index.size>n||
     !(columns.occupied instanceof SharedList)||columns.occupied.type!=='number'||
     columns.occupied.size!==Math.ceil(n/32))throw TypeError('grouped bounds shape');
  const expected={
    occupied:['number',Math.ceil(n/32)],f0:['number',n],f1:['number',n],f2:['boolean',n],
    f3:['number',n],f3n:['number',n],f3a:['number',null],
    f4p:['boolean',n],f4:['string',n],f5p:['boolean',n],f5:['number',n],
    f6:['boolean',n],f7p:['boolean',n],f7:['number',n],f7n:['number',n],f7a:['number',null]
  };
  for(const [name,[type,length]] of Object.entries(expected)){
    const root=columns[name];
    if(!(root instanceof SharedList)||root.type!==type||(length!==null&&root.size!==length))throw TypeError('grouped column shape: '+name);
  }
  if(n%32&&columns.occupied.size){
    const mask=(2**(n%32)-1)>>>0,last=columns.occupied.get(columns.occupied.size-1)>>>0;
    if(last&~mask)throw Error('occupancy padding');
  }
  if(profile){profile.initWorkerMs=opened-start;profile.shapeMs=performance.now()-opened;}
  return {attached,index,columns,bounds};
}
export function scan(s,q){
  const out=[];
  for(let i=0;i<table.slotCount(s);i++){
    if(!table.isLive(s,i))continue;
    const row=getAt(s,i);
    if(mixedMatches(row,q))out.push(validateMixed(row));
  }
  return out.sort((a,b)=>a[0]-b[0]);
}
export function scanMixedBlocks(s,q,profile){
  const n=table.slotCount(s),out=[],readerProfile=profile??undefined;
  const reader=openReader(s,readerProfile),boundsScratch=new Float64Array(reader.blockSize*4);
  if(profile){profile.boundsCopies=0;profile.boundsValuesCopied=0;profile.scratchBytes=(profile.scratchBytes??0)+boundsScratch.byteLength;}
  let word=0,wordIndex=-1;
  for(let start=0;start<n;start+=reader.blockSize){
    const end=Math.min(n,start+reader.blockSize),v=reader.load(start,end);
    s.bounds.copyToFloat64Array(boundsScratch,{start:start*4,end:end*4});
    if(profile){profile.boundsCopies++;profile.boundsValuesCopied+=((end-start)*4);}
    for(let j=0;j<end-start;j++){
      const i=start+j,w=Math.floor(i/32);
      if(w!==wordIndex){word=table.occupancyWord(s,w);wordIndex=w;}
      if(!(word&(1<<(i%32))))continue;
      const offset=j*4,left=boundsScratch[offset],bottom=boundsScratch[offset+1];
      const right=boundsScratch[offset+2],top=boundsScratch[offset+3];
      if(v.kind[j]!==q.kind||!(left<=q.right&&right>=q.left&&bottom<=q.top&&top>=q.bottom)||
         !reader.scalar('active',j))continue;
      const reviewed=reader.scalar('reviewed',j);
      if(q.reviewedOnly&&reviewed!==true)continue;
      const speed=reader.scalar('speedLimit',j);
      if(q.minimumSpeed&&(speed===null||!(speed>=q.minimumSpeed)))continue;
      const xy=reader.arrayAt(j);
      let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity,zero=0;
      for(let k=0;k<xy.length;k+=2){
        const x=xy[k],y=xy[k+1];
        minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
        if(k&&x===xy[k-2]&&y===xy[k-1])zero++;
      }
      const valid=Number.isFinite(minX)&&Number.isFinite(minY)&&Number.isFinite(maxX)&&Number.isFinite(maxY)&&
        xy.length>=4&&xy.length%2===0&&minX===left&&maxX===right&&minY===bottom&&maxY===top;
      out.push([v.id[j],xy.length/2,zero,valid,left,bottom,right,top,
        reader.scalar('roadName',j),speed,reviewed,reader.scalar('connections',j)]);
    }
  }
  return out.sort((a,b)=>a[0]-b[0]);
}
export function pointMetadata(s,id,projection){
  if(projection==='full'){
    const row=get(s,id);if(row===undefined)return undefined;
    const out={};for(const name of pointFields)out[name]=row[name];return out;
  }
  if(projection!=='selective')throw Error('invalid point projection');
  return projectionFn(s,id);
}
const projectionFn=(s,id)=>projection(s,id);
export function getScalar(s,id,name){return table.getScalar(s,id,name);}
export function patchScalars(s,entries){
  const next=table.patchScalars(s,entries);
  return next===s?s:{...next,bounds:s.bounds};
}
export function* spatialRows(s){
  const n=table.slotCount(s),blockSize=1024,scratch=new Float64Array(blockSize*4);
  for(let start=0;start<n;start+=blockSize){
    const end=Math.min(n,start+blockSize);
    s.bounds.copyToFloat64Array(scratch,{start:start*4,end:end*4});
    for(let j=0;j<end-start;j++){
      const i=start+j;
      if(!table.isLive(s,i))continue;
      const offset=j*4;
      yield {
        id:table.readAt(s,i,'id'),left:scratch[offset],bottom:scratch[offset+1],
        right:scratch[offset+2],top:scratch[offset+3],
        active:table.readAt(s,i,'active'),kind:table.readAt(s,i,'kind')
      };
    }
  }
}
export function repack(s){
  const slots=Array.from(s.index.values()).sort((a,b)=>a-b);
  return build(slots.map(i=>getAt(s,i)));
}
export function arenaUsage(s){
  return wire(s).data.arenas.map(a=>({id:a.id,used:a.used,capacity:a.memory.buffer.byteLength}));
}
export {pointFields};
