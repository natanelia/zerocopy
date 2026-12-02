// Proof only: construct the same immutable grid descriptor without a row Map,
// string cell keys or per-cell Sets. Dense IDs and trusted immutable seed are
// unchanged proof constraints, not a public format. Two passes count and fill.
import {spatialFields} from './editor-viewport-index.mjs';
const stride=spatialFields.length;
const shared=(Type,n)=>new Type(new SharedArrayBuffer(n*Type.BYTES_PER_ELEMENT));
const LIMIT=2**32;
function hash(x,y){
  // Include the high words so valid large signed coordinates do not all collide.
  let h=Math.imul(x|0,0x9e3779b1)^Math.imul(y|0,0x85ebca6b)^
    Math.imul(Math.floor(x/LIMIT),0xc2b2ae35)^Math.imul(Math.floor(y/LIMIT),0x27d4eb2f);
  h=Math.imul(h^(h>>>16),0x85ebca6b);
  return (h^(h>>>13))>>>0;
}
export function packTypedSharedGrid(seed,cell,profile){
  let stage=profile?performance.now():0;
  const mark=name=>{if(profile){const now=performance.now();profile[name]=now-stage;stage=now;}};
  if(!(seed instanceof Float64Array)||!(seed.buffer instanceof SharedArrayBuffer)||
    seed.length%stride||seed.length/stride>=LIMIT||!Number.isFinite(cell)||cell<=0)
    throw Error('invalid dense grid shape');
  const count=seed.length/stride;
  let capacity=1024, xs=new Float64Array(capacity),ys=new Float64Array(capacity);
  // During counting: zero is empty. After sorting: occupied slots store rank+1.
  let slots=new Uint32Array(capacity),occupied=0,total=0,activeCount=0,overflowCount=0;
  const kindCounts=[0,0,0,0];let supportedKinds=true;
  function find(x,y){
    const mask=capacity-1;let k=hash(x,y)&mask;
    while(slots[k]&&(xs[k]!==x||ys[k]!==y))k=(k+1)&mask;
    return k;
  }
  function grow(){
    if(capacity>=2**30)throw Error('grid cell capacity');
    const oldX=xs,oldY=ys,oldSlots=slots;
    capacity*=2;xs=new Float64Array(capacity);ys=new Float64Array(capacity);slots=new Uint32Array(capacity);
    for(let i=0;i<oldSlots.length;i++)if(oldSlots[i]){
      const k=find(oldX[i],oldY[i]);xs[k]=oldX[i];ys[k]=oldY[i];slots[k]=oldSlots[i];
    }
  }
  function countCell(x,y){
    if(total+1>=LIMIT)throw Error('grid membership overflow');
    let k=find(x,y);
    if(!slots[k]){
      if(occupied*4>=capacity*3){grow();k=find(x,y);}
      // Legacy string keys canonicalize signed zero.
      xs[k]=x===0?0:x;ys[k]=y===0?0:y;occupied++;
    }
    slots[k]++;total++;
  }
  function visit(validate,onCell,onOverflow){
    for(let id=0,i=0;id<count;id++,i+=stride){
      const left=seed[i+1],bottom=seed[i+2],right=seed[i+3],top=seed[i+4],active=seed[i+5],kind=seed[i+6];
      if(validate){
        if(seed[i]!==id)throw Error('dense seed identity required');
        if(!Number.isSafeInteger(kind)||(active!==0&&active!==1)||
          !Number.isFinite(left)||!Number.isFinite(bottom)||!Number.isFinite(right)||!Number.isFinite(top))
          throw Error('invalid seed row');
      }
      if(active!==1)continue;
      if(validate){
        activeCount++;
        if(Number.isSafeInteger(kind)&&kind>=0&&kind<kindCounts.length)kindCounts[kind]++;
        else supportedKinds=false;
      }
      const x0=Math.floor(left/cell),x1=Math.floor(right/cell),y0=Math.floor(bottom/cell),y1=Math.floor(top/cell);
      if(!Number.isSafeInteger(x0)||!Number.isSafeInteger(x1)||!Number.isSafeInteger(y0)||!Number.isSafeInteger(y1)||
        x1<x0||y1<y0||(x1-x0+1)*(y1-y0+1)>4096){onOverflow(id);continue;}
      for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++)onCell(x,y,id);
    }
  }
  visit(true,countCell,()=>{overflowCount++;});
  mark('countMs');
  const order=new Uint32Array(occupied);let at=0;
  for(let k=0;k<capacity;k++)if(slots[k])order[at++]=k;
  order.sort((a,b)=>xs[a]-xs[b]||ys[a]-ys[b]);
  mark('sortMs');
  const keys=shared(Float64Array,occupied*2),offsets=shared(Uint32Array,occupied+1);
  const members=shared(Uint32Array,total),overflow=shared(Uint32Array,overflowCount);
  let end=0;
  for(let i=0;i<occupied;i++){
    const k=order[i];keys[2*i]=xs[k];keys[2*i+1]=ys[k];
    offsets[i]=end;end+=slots[k];slots[k]=i+1;
  }
  offsets[occupied]=end;
  const cursors=Uint32Array.from(offsets.subarray(0,occupied));let overflowAt=0;
  mark('allocatePrefixMs');
  visit(false,(x,y,id)=>{
    const rank=slots[find(x,y)]-1;
    if(rank<0||cursors[rank]>=offsets[rank+1])throw Error('inconsistent immutable seed');
    members[cursors[rank]++]=id;
  },id=>{overflow[overflowAt++]=id;});
  for(let i=0;i<occupied;i++)if(cursors[i]!==offsets[i+1])throw Error('grid fill mismatch');
  if(overflowAt!==overflowCount)throw Error('grid overflow fill mismatch');
  mark('fillMs');
  if(profile){profile.temporaryBytes=xs.byteLength+ys.byteLength+slots.byteLength+order.byteLength+cursors.byteLength;
    profile.hashCapacity=capacity;profile.cells=occupied;profile.memberships=total;}
  return {seed,cell,keys,offsets,members,overflow,activeCount,
    kindCounts:supportedKinds?kindCounts:null};
}
