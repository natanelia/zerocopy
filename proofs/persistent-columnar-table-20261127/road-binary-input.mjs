// Isolated proof wire format for the pinned public road input only.
// Dense surrogate ids, nullable UTF-8 names; missing source speed/links and
// initial review status are implicit. No public format or zero-copy claim.
import {bounds} from './lane-fixture.mjs';
const MAGIC=0x3152435a, HEADER=24, MAX_ROWS=1000000, MAX_BYTES=512*1024*1024;
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const littleEndian=new Uint8Array(new Uint32Array([1]).buffer)[0]===1;
const coordNames=['left','bottom','right','top'];
function layout(n,coords,bytes){
  if(!littleEndian||!Number.isSafeInteger(n)||n<1||n>MAX_ROWS||
     !Number.isSafeInteger(coords)||coords<n*4||coords%2||
     !Number.isSafeInteger(bytes)||bytes<0)throw Error('invalid road dimensions');
  let at=HEADER;const fields={};
  function add(name,C,length){fields[name]=[C,at,length];at+=C.BYTES_PER_ELEMENT*length;}
  for(const name of coordNames)add(name,Float64Array,n);
  add('xy',Float64Array,coords);add('xyOffsets',Uint32Array,n+1);
  add('nameOffsets',Uint32Array,n+1);add('kind',Uint8Array,n);
  add('active',Uint8Array,n);add('namePresent',Uint8Array,n);add('names',Uint8Array,bytes);
  if(!Number.isSafeInteger(at)||at>MAX_BYTES)throw Error('road wire capacity');
  return {fields,byteLength:at};
}
function views(buffer,l){return Object.fromEntries(Object.entries(l.fields).map(([k,[C,at,n]])=>[k,new C(buffer,at,n)]));}
function checkGeometry(xy,row){
  if(xy.length<4||xy.length%2||!xy.every(Number.isFinite))throw Error('invalid road coordinates');
  const b=bounds(xy);
  for(const k of coordNames)if(!Number.isFinite(row[k])||b[k]!==row[k])throw Error('road bounds mismatch');
}
export function encodeRoads(rows){
  const n=rows.length;let coords=0,bytes=0;const labels=new Array(n);
  for(let i=0;i<n;i++){
    const r=rows[i];
    if(r.id!==i||!Number.isInteger(r.kind)||r.kind<0||r.kind>3||typeof r.active!=='boolean'||
       r.speedLimit!==null||r.connections!==null||r.reviewed!==false||
       (r.roadName!==null&&typeof r.roadName!=='string')||Object.keys(r).length!==12)throw Error('unsupported road row');
    checkGeometry(r.xy,r);coords+=r.xy.length;
    const label=r.roadName===null?new Uint8Array():encoder.encode(r.roadName);
    if(r.roadName!==null&&decoder.decode(label)!==r.roadName)throw Error('non-roundtripping name');
    labels[i]=label;bytes+=label.length;
  }
  const l=layout(n,coords,bytes),buffer=new ArrayBuffer(l.byteLength),header=new DataView(buffer);
  [MAGIC,1,n,coords,bytes,0].forEach((v,i)=>header.setUint32(i*4,v,true));
  const v=views(buffer,l);let at=0,nt=0;
  for(let i=0;i<n;i++){
    const r=rows[i];for(const k of coordNames)v[k][i]=r[k]===0?0:r[k];
    v.kind[i]=r.kind;v.active[i]=Number(r.active);v.namePresent[i]=Number(r.roadName!==null);
    for(const x of r.xy)v.xy[at++]=x===0?0:x;v.xyOffsets[i+1]=at;
    v.names.set(labels[i],nt);nt+=labels[i].length;v.nameOffsets[i+1]=nt;
  }
  return buffer;
}
// Accept an ordinary, exclusively owned ArrayBuffer, not a mutable shared
// network input. Views are scratch for ingestion, not published storage.
export function decodeRoads(buffer,expectedN){
  if(!(buffer instanceof ArrayBuffer)||buffer.byteLength<HEADER)throw Error('invalid road wire');
  const h=new DataView(buffer),u=i=>h.getUint32(i*4,true);
  if(u(0)!==MAGIC||u(1)!==1||u(5)!==0||u(2)!==expectedN)throw Error('road header mismatch');
  const n=u(2),l=layout(n,u(3),u(4));if(l.byteLength!==buffer.byteLength)throw Error('road wire length');
  const v=views(buffer,l);
  if(v.xyOffsets[0]!==0||v.nameOffsets[0]!==0||v.xyOffsets[n]!==v.xy.length||v.nameOffsets[n]!==v.names.length)throw Error('road offset endpoints');
  const names=new Array(n),active=new Array(n),present=new Array(n),starts=new Float64Array(n),counts=new Float64Array(n),ids=new Float64Array(n);
  for(let i=0;i<n;i++){
    const a=v.xyOffsets[i],z=v.xyOffsets[i+1],s=v.nameOffsets[i],e=v.nameOffsets[i+1];
    if(z<a||z>v.xy.length||e<s||e>v.names.length||v.kind[i]>3||v.active[i]>1||v.namePresent[i]>1||(!v.namePresent[i]&&s!==e))throw Error('road offset or flag');
    const xy=v.xy.subarray(a,z);
    if(xy.length<4||xy.length%2)throw Error('invalid geometry length');
    let left=Infinity,bottom=Infinity,right=-Infinity,top=-Infinity;
    for(let j=0;j<xy.length;j+=2){
      const x=xy[j],y=xy[j+1];if(!Number.isFinite(x)||!Number.isFinite(y)||Object.is(x,-0)||Object.is(y,-0))throw Error('invalid coordinate');
      left=Math.min(left,x);bottom=Math.min(bottom,y);right=Math.max(right,x);top=Math.max(top,y);
    }
    if(left!==v.left[i]||bottom!==v.bottom[i]||right!==v.right[i]||top!==v.top[i])throw Error('road bounds mismatch');
    names[i]=v.namePresent[i]?decoder.decode(v.names.subarray(s,e)):'';
    active[i]=v.active[i]===1;present[i]=v.namePresent[i]===1;starts[i]=a;counts[i]=z-a;ids[i]=i;
  }
  const zeros=new Float64Array(n),falses=new Array(n).fill(false);
  const columns={id:{values:ids},kind:{values:Float64Array.from(v.kind)},active:{values:active},
    ...Object.fromEntries(coordNames.map(k=>[k,{values:v[k]}])),
    xy:{values:starts,counts,data:v.xy},roadName:{values:names,present},
    speedLimit:{values:zeros,present:falses},reviewed:{values:falses},
    connections:{values:zeros,counts:zeros,data:new Float64Array(0),present:falses}};
  // Only used to obtain a selected anchor; no initial array of JS rows.
  function rowAt(i){
    if(!Number.isInteger(i)||i<0||i>=n)throw RangeError('road row');
    return {id:i,kind:v.kind[i],active:active[i],left:v.left[i],bottom:v.bottom[i],right:v.right[i],top:v.top[i],
      xy:Array.from(v.xy.subarray(starts[i],starts[i]+counts[i])),roadName:present[i]?names[i]:null,speedLimit:null,reviewed:false,connections:null};
  }
  function spatialSeed(){
    const seed=new Float64Array(new SharedArrayBuffer(n*7*8));
    for(let i=0,j=0;i<n;i++){seed[j++]=i;seed[j++]=v.left[i];seed[j++]=v.bottom[i];seed[j++]=v.right[i];seed[j++]=v.top[i];seed[j++]=v.active[i];seed[j++]=v.kind[i];}
    return seed;
  }
  return {n,columns,rowAt,spatialSeed};
}
