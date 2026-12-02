// Proof-only worker-local spatial index; identical algorithm for both storage arms.
// Membership is inclusive; current revision only. Historical snapshots are read
// directly, never through this mutable index. Cache is bounded by visible work.
const fields=['id','left','bottom','right','top','active','kind'];
export {fields as spatialFields};
// Proof-only seed from the same trusted normalized import rows. A shared
// buffer avoids four copies; no writer mutates it after publication.
export function packSpatialSeed(rows){
  const values=new Float64Array(new SharedArrayBuffer(rows.length*fields.length*8));
  let i=0;
  for(const r of rows){
    values[i++]=r.id;values[i++]=r.left;values[i++]=r.bottom;
    values[i++]=r.right;values[i++]=r.top;values[i++]=r.active?1:0;values[i++]=r.kind;
  }
  return values;
}
export function hydrateSpatialSeed(index,values,count){
  if(!(values instanceof Float64Array)||!(values.buffer instanceof SharedArrayBuffer)||values.length!==count*fields.length)throw Error('invalid spatial seed');
  for(let i=0;i<values.length;i+=fields.length){
    const id=values[i],left=values[i+1],bottom=values[i+2],right=values[i+3],top=values[i+4],active=values[i+5],kind=values[i+6];
    if(!Number.isSafeInteger(id)||!Number.isSafeInteger(kind)||(active!==0&&active!==1)||![left,bottom,right,top].every(Number.isFinite))throw Error('invalid seed row');
    index.upsert({id,left,bottom,right,top,active:active===1,kind});
  }
}
export class ViewportIndex {
  constructor(cell=64,cacheLimit=4096){this.cell=cell;this.cacheLimit=cacheLimit;this.cells=new Map();this.rows=new Map();this.overflow=new Set();this.cache=new Map();this.cacheInvalidations=0;}
  keys(r){
    const x0=Math.floor(r.left/this.cell),x1=Math.floor(r.right/this.cell);
    const y0=Math.floor(r.bottom/this.cell),y1=Math.floor(r.top/this.cell);
    if(![x0,x1,y0,y1].every(Number.isSafeInteger)||x1<x0||y1<y0|| (x1-x0+1)*(y1-y0+1)>4096)return null;
    const keys=[];for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++)keys.push(x+':'+y);
    return keys;
  }
  remove(id){
    if(this.cache.delete(id))this.cacheInvalidations++;
    const old=this.rows.get(id);if(!old)return;
    this.rows.delete(id);
    if(old.keys===null){this.overflow.delete(id);return;}
    for(const k of old.keys){const s=this.cells.get(k);s.delete(id);if(!s.size)this.cells.delete(k);}
  }
  upsert(r){
    this.remove(r.id);if(!r.active)return;
    const keys=this.keys(r);this.rows.set(r.id,{row:r,keys});
    if(keys===null){this.overflow.add(r.id);return;}
    for(const k of keys){let s=this.cells.get(k);if(!s)this.cells.set(k,s=new Set());s.add(r.id);}
  }
  candidates(q){
    const keys=this.keys(q),ids=keys===null?this.rows.keys():new Set(this.overflow);
    if(keys!==null)for(const k of keys)for(const id of this.cells.get(k)??[])ids.add(id);
    const out=[];
    for(const id of ids){const r=this.rows.get(id).row;
      if(r.kind===q.kind&&r.left<=q.right&&r.right>=q.left&&r.bottom<=q.top&&r.top>=q.bottom)out.push(id);}
    return out;
  }
  rowFor(id){return this.rows.get(id)?.row;}
  get rowCount(){return this.rows.size;}
  get cellCount(){return this.cells.size;}
  query(q,load,matches,validate,options){
    const profile=options?.profile,policy=options?.cacheMisses;
    const started=profile?performance.now():0,candidates=this.candidates(q),candidateEnd=profile?performance.now():0;
    const entriesBefore=this.cache.size,freeBefore=Math.max(0,this.cacheLimit-entriesBefore);
    const cacheMisses=policy!==false;
    // Conservative admission: every possible miss must fit in currently free
    // slots. This avoids a second candidate traversal and never evicts useful
    // entries just to serve a broad query.
    const admitMisses=policy==='if-fits'
      ? this.cacheLimit>0&&candidates.length<=freeBefore
      : cacheMisses;
    const out=[];let loaded=0,hits=0,admissions=0,evictions=0,bypassed=0;
    for(const id of candidates){
      let item=this.cache.get(id);
      if(item===undefined){
        const row=load(id);if(!row)throw Error('index points to missing row');
        item={row,value:validate(row)};loaded++;
        if(admitMisses&&this.cacheLimit>0){
          if(this.cache.size>=this.cacheLimit){
            const oldest=this.cache.keys().next().value;
            if(oldest!==undefined&&this.cache.delete(oldest))evictions++;
          }
          this.cache.set(id,item);admissions++;
        }else if(this.cacheLimit>0)bypassed++;
      }else hits++;
      if(matches(item.row,q))out.push(item.value);
    }
    const materialized=profile?performance.now():0;
    out.sort((a,b)=>a[0]-b[0]);
    if(profile){
      profile.candidateMs=candidateEnd-started;
      profile.materializeMs=materialized-candidateEnd;
      profile.sortMs=performance.now()-materialized;
      profile.candidates=candidates.length;
      profile.loaded=loaded;
      profile.hits=hits;
      profile.cachePolicy=policy==='if-fits'?'if-fits':policy===false?'none':'always';
      profile.cacheEntriesBefore=entriesBefore;
      profile.cacheFreeBefore=freeBefore;
      profile.cacheAdmission=admitMisses;
      profile.cacheAdmissions=admissions;
      profile.cacheEvictions=evictions;
      profile.cacheBypassed=bypassed;
      profile.cacheEntriesAfter=this.cache.size;
      profile.cacheInvalidations=this.cacheInvalidations;
    }
    return {visible:out,loaded,hits};
  }
}
