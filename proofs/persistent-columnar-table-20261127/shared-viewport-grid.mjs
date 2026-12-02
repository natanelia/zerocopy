// Experimental immutable grid base, shared by readers; edits stay in small
// reader-local overlays. Dense initial IDs are a proof-fixture constraint.
// The owner alone constructs the base, before publishing it with revision 0.
import {ViewportIndex,hydrateSpatialSeed,spatialFields} from './editor-viewport-index.mjs';
const stride=spatialFields.length;
const shared=(Type,n)=>new Type(new SharedArrayBuffer(n*Type.BYTES_PER_ELEMENT));
const isShared=(v,Type)=>v instanceof Type&&v.buffer instanceof SharedArrayBuffer;
export function packSharedGrid(seed,cell,profile){
  let stage=profile?performance.now():0;
  const mark=name=>{if(profile){const now=performance.now();profile[name]=now-stage;stage=now;}};
  const count=seed.length/stride;
  if(!Number.isInteger(count)||count>=2**32||!Number.isFinite(cell)||cell<=0)throw Error('invalid dense grid shape');
  const local=new ViewportIndex(cell);
  hydrateSpatialSeed(local,seed,count);
  const kindCounts=[0,0,0,0];let supportedKinds=true;
  for(let i=0;i<count;i++){
    const at=i*stride;
    if(seed[at]!==i)throw Error('dense seed identity required');
    if(seed[at+5]===1){
      const kind=seed[at+6];
      if(Number.isSafeInteger(kind)&&kind>=0&&kind<kindCounts.length)kindCounts[kind]++;
      else supportedKinds=false;
    }
  }
  mark('hydrateMs');
  const entries=[...local.cells].map(([key,ids])=>({xy:key.split(':').map(Number),ids}));
  entries.sort((a,b)=>a.xy[0]-b.xy[0]||a.xy[1]-b.xy[1]);
  mark('enumerateSortMs');
  const total=entries.reduce((n,e)=>n+e.ids.size,0);
  if(total>=2**32)throw Error('grid membership overflow');
  const keys=shared(Float64Array,entries.length*2),offsets=shared(Uint32Array,entries.length+1);
  const members=shared(Uint32Array,total),overflow=shared(Uint32Array,local.overflow.size);
  let k=0;
  for(let i=0;i<entries.length;i++){
    keys.set(entries[i].xy,i*2);offsets[i]=k;
    for(const id of entries[i].ids)members[k++]=id;
  }
  offsets[entries.length]=k;overflow.set([...local.overflow]);
  mark('packMs');
  return {seed,cell,keys,offsets,members,overflow,activeCount:local.rows.size,
    kindCounts:supportedKinds?kindCounts:null};
}
export function sharedGridBytes(g){
  return g.seed.byteLength+g.keys.byteLength+g.offsets.byteLength+g.members.byteLength+g.overflow.byteLength;
}
export class SharedBaseViewportIndex extends ViewportIndex {
  constructor(base,count,cell,cacheLimit=4096){
    super(cell,cacheLimit);
    if(!base||base.cell!==cell||!isShared(base.seed,Float64Array)||base.seed.length!==count*stride||
       !isShared(base.keys,Float64Array)||base.keys.length%2||
       !isShared(base.offsets,Uint32Array)||base.offsets.length!==base.keys.length/2+1||
       !isShared(base.members,Uint32Array)||base.offsets[0]!==0||base.offsets.at(-1)!==base.members.length||
       !isShared(base.overflow,Uint32Array)||!Number.isInteger(base.activeCount)||base.activeCount<0||base.activeCount>count)
      throw Error('invalid shared grid descriptor');
    // Trusted owner-built payload, not a general untrusted-input decoder.
    this.base=base;this.count=count;this.shadow=new Set();this.shadowActive=0;
  }
  baseActive(id){return Number.isInteger(id)&&id>=0&&id<this.count&&this.base.seed[id*stride+5]===1;}
  rowFor(id){
    if(this.shadow.has(id))return super.rowFor(id);
    if(!this.baseActive(id))return undefined;
    const s=this.base.seed,i=id*stride;
    return {id,left:s[i+1],bottom:s[i+2],right:s[i+3],top:s[i+4],active:true,kind:s[i+6]};
  }
  get rowCount(){return this.base.activeCount-this.shadowActive+this.rows.size;}
  // Number of occupied cell entries, not a deduplicated union.
  get cellCount(){return this.base.keys.length/2+this.cells.size;}
  remove(id){
    if(!this.shadow.has(id)){if(this.baseActive(id))this.shadowActive++;this.shadow.add(id);}
    super.remove(id);
  }
  // Inherited upsert invalidates the cached row and calls our remove first.
  cellSlot(x,y){
    const keys=this.base.keys;let lo=0,hi=keys.length/2;
    while(lo<hi){const m=(lo+hi)>>>1,dx=keys[m*2]-x,dy=keys[m*2+1]-y;
      if(dx<0||(dx===0&&dy<0))lo=m+1;else hi=m;}
    return lo<keys.length/2&&keys[lo*2]===x&&keys[lo*2+1]===y?lo:-1;
  }
  candidates(q){
    const {seed,offsets,members,overflow}=this.base,keys=this.keys(q);
    const ids=new Set();
    const consider=id=>{
      if(this.shadow.has(id)||!this.baseActive(id))return;
      const i=id*stride;
      if(seed[i+6]===q.kind&&seed[i+1]<=q.right&&seed[i+3]>=q.left&&seed[i+2]<=q.top&&seed[i+4]>=q.bottom)ids.add(id);
    };
    if(keys===null){for(let i=0;i<this.count;i++)consider(i);}
    else {
      for(const id of overflow)consider(id);
      for(const key of keys){const [x,y]=key.split(':').map(Number),slot=this.cellSlot(x,y);
        if(slot!==-1)for(let i=offsets[slot];i<offsets[slot+1];i++)consider(members[i]);}
    }
    for(const id of super.candidates(q))ids.add(id);
    return [...ids];
  }
}
