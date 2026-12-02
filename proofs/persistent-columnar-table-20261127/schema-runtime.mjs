// Proof only. Schema-defined persistent columns on the existing SharedList/Map.
// Explicit null, finite number (JSON-compatible signed zero), boolean, string,
// and variable-length numeric arrays. No JSON row encoding or new arena format.
import {SharedMap,SharedList,getWorkerData,initWorker,resetMap,resetSharedList} from '../../dist/shared.js';

export function compileSchema(definition, keyOf = id => String(id), {allowFloat64Arrays=false, onAllocation, packedOccupancy=false, packedFlags=false, createArenas, onBuildPhase, singlePassRanges=false, isCapturedRow} = {}) {
  const fields=Object.entries(definition).map(([name,type],i)=>{
    if(!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)||['__proto__','constructor','prototype'].includes(name))throw TypeError('invalid field');
    const nullable=type.endsWith('?'),kind=nullable?type.slice(0,-1):type;
    if(!['number','boolean','string','number[]'].includes(kind))throw TypeError('invalid type');
    return {name,kind,nullable,root:'f'+i};
  });
  const idField=fields.find(f=>f.name==='id');
  if(!idField||idField.nullable||!['number','string'].includes(idField.kind))throw TypeError('id required');
  const signature=JSON.stringify(fields.map(f=>[f.name,f.kind,f.nullable]))+(packedOccupancy?'|occupancy32':'')+(packedFlags?'|flags30-v1':'');
  const byName=new Map(fields.map(f=>[f.name,f]));
  const kinds={occupied:packedOccupancy?'number':'boolean'};
  for(const f of fields){
    if(f.nullable)kinds[f.root+'p']='boolean';
    if(f.kind==='number[]'){kinds[f.root]='number';kinds[f.root+'n']='number';kinds[f.root+'a']='number';}
    else kinds[f.root]=f.kind;
  }
  const roots=Object.keys(kinds);
  const flagRoots=packedFlags?roots.filter(r=>r!=='occupied'&&kinds[r]==='boolean'):[];
  if(packedFlags&&(!packedOccupancy||flagRoots.length>30))throw TypeError('packed flags require packed occupancy and at most 30 flags');
  const flagIndex=new Map(flagRoots.map((r,i)=>[r,i]));
  const rowsPerWord=flagRoots.length?Math.floor(30/flagRoots.length):1;
  const physicalRoots=flagRoots.length?[...roots.filter(r=>!flagIndex.has(r)),'flags']:roots;
  const kindOf=r=>r==='flags'?'number':kinds[r];
  // Logical flag views never cross the wire. All writes are grouped into
  // one physical word patch per transaction, across the individual flags.
  function withFlags(columns,n){
    if(!flagRoots.length)return columns;
    const bits=columns.flags;
    for(const [r,k] of flagIndex)columns[r]={size:n,get(i){
      if(!Number.isSafeInteger(i)||i<0||i>=n)return undefined;
      return ((bits.get(Math.floor(i/rowsPerWord))>>>((i%rowsPerWord)*flagRoots.length+k))&1)!==0;
    }};
    return columns;
  }
  function packedWords(values,n){
    const words=new Float64Array(Math.ceil(n/rowsPerWord));
    for(const [r,k] of flagIndex)for(let i=0;i<n;i++){
      if(values[r][i])words[Math.floor(i/rowsPerWord)]|=1<<((i%rowsPerWord)*flagRoots.length+k);
    }
    return words;
  }
  function buildColumns(g,values,n){
    const columns=Object.fromEntries(physicalRoots.map(r=>[r,g.list(r).pushMany(r==='flags'?packedWords(values,n):values[r])]));
    return withFlags(columns,n);
  }
  function updateFlags(c,columns,oldN,newN,plans){
    if(!flagRoots.length)return columns;
    const oldWords=Math.ceil(oldN/rowsPerWord),newWords=Math.ceil(newN/rowsPerWord);
    const patches=new Map(),extra=new Float64Array(newWords-oldWords);
    let bits=c.flags;
    function write(i,k,value){
      const w=Math.floor(i/rowsPerWord),bit=1<<((i%rowsPerWord)*flagRoots.length+k);
      if(w>=oldWords){const j=w-oldWords;extra[j]=value?extra[j]|bit:extra[j]&~bit;return;}
      const before=patches.has(w)?patches.get(w):bits.get(w);
      const after=value?before|bit:before&~bit;
      if(before!==after)patches.set(w,after);
    }
    for(const [r,k] of flagIndex){
      const plan=plans(r);
      for(const [i,value] of plan.patch)write(i,k,value);
      if(plan.append.length!==newN-oldN)throw Error('flag append length mismatch');
      for(let j=0;j<plan.append.length;j++)write(oldN+j,k,plan.append[j]);
    }
    if(patches.size)bits=measured('flags','patch',bits,()=>bits.setMany([...patches]));
    if(extra.length)bits=measured('flags','append',bits,()=>bits.pushMany(extra));
    columns.flags=bits;
    return withFlags(columns,newN);
  }
  const number=v=>{if(typeof v!=='number'||!Number.isFinite(v))throw TypeError('finite number required');return v===0?0:v;};
  function checkRow(id,row){
    if(!row||typeof row!=='object'||row.id!==id)throw TypeError('row shape or identity');
    // Only the private boundary can identify its own fully validated copies.
    // Raw schema callers and all unrecognized rows still take the full check.
    if(!isCapturedRow?.(row)){
      if(Object.keys(row).length!==fields.length)throw TypeError('row shape or identity');
      for(const f of fields){
        if(!Object.hasOwn(row,f.name))throw TypeError('missing field');
        const v=row[f.name];
        if(v===null&&f.nullable)continue;
        if(f.kind==='number')number(v);
        else if(f.kind==='number[]'){if(!Array.isArray(v)&&!(allowFloat64Arrays&&v instanceof Float64Array))throw TypeError('numeric array required');for(let j=0;j<v.length;j++)number(v[j]);}
        else if(typeof v!==f.kind)throw TypeError('invalid field type');
      }
    }
    if(typeof id==='number'&&!Number.isSafeInteger(id))throw TypeError('invalid numeric identity');
    const key=keyOf(id);if(typeof key!=='string')throw TypeError('invalid key');return key;
  }
  // Private ownership proof: independent map/list arenas per build or repack.
  // Existing experiment defaults remain unchanged unless explicitly selected.
  function newGeneration(repacking=false){
    if(createArenas===undefined){
      if(repacking){resetMap();resetSharedList();}
      return {map:()=>new SharedMap('number'),list:r=>new SharedList(kindOf(r))};
    }
    const {index,list}=createArenas();
    if(!index||!list||index===list||index.readOnly||list.readOnly)throw TypeError('expected independent writable arenas');
    return {map:()=>new SharedMap('number',0,undefined,index),list:r=>new SharedList(kindOf(r),0,0,0,list)};
  }
  const empty=()=>{
    const g=newGeneration();
    return {index:g.map(),columns:withFlags(Object.fromEntries(physicalRoots.map(r=>[r,g.list(r)])),0)};
  };
  const slotCount=s=>packedOccupancy?s.columns[idField.root].size:s.columns.occupied.size;
  const mask=n=>n===32?0xffffffff:(2**n-1)>>>0;
  const occupancyWord=(s,w)=>s.columns.occupied.get(w)>>>0;
  const isLive=(s,i)=>packedOccupancy?i>=0&&i<slotCount(s)&&((occupancyWord(s,Math.floor(i/32))>>>(i%32))&1)===1:s.columns.occupied.get(i)===true;
  function denseWords(n){
    const words=new Float64Array(Math.ceil(n/32));words.fill(0xffffffff);
    if(n%32)words[words.length-1]=mask(n%32);
    return words;
  }
  // Group old-word changes and append complete new words, preserving old roots.
  function updateOccupancy(list,oldN,removed,added){
    const patches=new Map(),newN=oldN+added,oldWords=Math.ceil(oldN/32),newWords=Math.ceil(newN/32);
    const current=w=>patches.has(w)?patches.get(w):list.get(w)>>>0;
    for(const i of removed){
      const w=Math.floor(i/32);patches.set(w,(current(w)&~(1<<(i%32)))>>>0);
    }
    if(added&&oldN%32){
      const w=oldWords-1,end=Math.min(32,newN-w*32);
      patches.set(w,(current(w)|(mask(end)&~mask(oldN%32)))>>>0);
    }
    if(patches.size)list=measured('occupied','patch',list,()=>list.setMany(Array.from(patches)));
    if(newWords>oldWords){
      const extra=denseWords(newN-oldWords*32);
      list=measured('occupied','append',list,()=>list.pushMany(extra));
    }
    return list;
  }
  function lookup(s,id){
    const i=s.index.get(keyOf(id));if(i===undefined)return undefined;
    if(!isLive(s,i)||s.columns[idField.root].get(i)!==id)throw Error('slot identity mismatch');return i;
  }
  function readAt(s,i,name){
    const f=byName.get(name);if(!f)throw TypeError('unknown field');
    return readField(s.columns,i,f);
  }
  function readField(c,i,f){
    const r=f.root;
    if(f.nullable&&!c[r+'p'].get(i))return null;
    if(f.kind!=='number[]')return c[r].get(i);
    const start=c[r].get(i),count=c[r+'n'].get(i);
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(count)||start<0||count<0||start+count>c[r+'a'].size)throw Error('invalid array range');
    const out=new Float64Array(count);
    if(count)c[r+'a'].copyToFloat64Array(out,{start,end:start+count});
    return Array.from(out);
  }
  const rowAt=(s,i)=>Object.fromEntries(fields.map(f=>[f.name,readAt(s,i,f.name)]));
  // Proof-only direct row materialization: descriptors are already resolved by
  // the schema. Avoid per-row entry arrays and repeated name lookups; retain
  // the identical field decoder, including array bounds and fresh arrays.
  function directRowAt(s,i){
    const row={},c=s.columns;
    for(const f of fields)row[f.name]=readField(c,i,f);
    return row;
  }
  const get=(s,id,profile,directRow=false)=>{
    const materialize=directRow?directRowAt:rowAt;
    if(!profile){const i=lookup(s,id);return i===undefined?undefined:materialize(s,i);}
    const start=performance.now(),i=lookup(s,id),found=performance.now();
    const value=i===undefined?undefined:materialize(s,i),end=performance.now();
    profile.lookupMs+=found-start;profile.materializeMs+=end-found;profile.count++;if(i!==undefined)profile.hits++;
    return value;
  };
  // Proof-only compiled scalar projection. Resolve field descriptors once and
  // perform one checked key lookup per row; never materialize omitted geometry.
  // This is an explicit narrower read contract, not a replacement for get().
  function compileScalarProjection(names){
    if(!Array.isArray(names)||!names.length||new Set(names).size!==names.length)throw TypeError('invalid projection');
    const selected=names.map(name=>{
      const f=byName.get(name);
      if(!f||f.kind==='number[]')throw TypeError('projection requires scalar fields');
      return f;
    });
    return (s,id)=>{
      const i=lookup(s,id);if(i===undefined)return undefined;
      const out={};for(const f of selected)out[f.name]=readField(s.columns,i,f);
      return out;
    };
  }
  // Experimental private scan reader. Resolve descriptors once; copy numeric
  // columns in bounded blocks and coalesce consecutive geometry reads into a
  // private window. Scratch views are valid only until the next load/arrayAt
  // call; consume synchronously, never publish, retain or mutate them.
  function compileNumericBlockReader(names,arrayName,scalarNames,{blockSize=1024,windowSize=8192,geometryMode='window',exactThreshold=0.125}={}){
    if(!Number.isSafeInteger(blockSize)||blockSize<1||blockSize>65536||
       !Number.isSafeInteger(windowSize)||windowSize<1||windowSize>65536||
       !['window','exact','adaptive'].includes(geometryMode)||
       !Number.isFinite(exactThreshold)||exactThreshold<=0||exactThreshold>1||
       !Array.isArray(names)||!names.length||new Set(names).size!==names.length||
       !Array.isArray(scalarNames)||new Set(scalarNames).size!==scalarNames.length)throw TypeError('invalid block reader');
    const numeric=names.map(name=>{
      const f=byName.get(name);if(!f||f.kind!=='number'||f.nullable)throw TypeError('required numeric field');
      return f;
    });
    const array=byName.get(arrayName);
    if(!array||array.kind!=='number[]'||array.nullable)throw TypeError('required array field');
    const scalars=new Map(scalarNames.map(name=>{
      const f=byName.get(name);if(!f)throw TypeError('unknown scan field');return [name,f];
    }));
    return (s,profile)=>{
      const c=s.columns,n=slotCount(s),r=array.root,source=c[r+'a'];
      const values=Object.fromEntries(numeric.map(f=>[f.name,new Float64Array(blockSize)]));
      const starts=new Float64Array(blockSize),counts=new Float64Array(blockSize);
      const window=new Float64Array(windowSize);let winStart=0,winEnd=0,base=-1,length=0;
      let exactGeometry=geometryMode==='exact';
      const copy=(column,target,start,end)=>{if(end>start)column.copyToFloat64Array(target,{start,end});};
      if(profile){
        Object.assign(profile,{blockCopies:0,geometryCopies:0,geometryValuesCopied:0,geometryValuesUsed:0,
          exactGeometryCopies:0,windowGeometryCopies:0,windowValuesCopied:0,oversizedGeometryCopies:0,
          adaptiveExactBlocks:0,adaptiveWindowBlocks:0,candidateRows:0,scratchBytes:(numeric.length+2)*blockSize*8+window.byteLength,
          geometryMode,exactThreshold});
      }
      function load(start,end){
        if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>n||end-start>blockSize)throw RangeError('invalid scan block');
        base=start;length=end-start;
        exactGeometry=geometryMode==='exact';
        if(exactGeometry)winStart=winEnd=0;
        for(const f of numeric)copy(c[f.root],values[f.name],start,end);
        copy(c[r],starts,start,end);copy(c[r+'n'],counts,start,end);
        if(profile)profile.blockCopies+=numeric.length+2;
        return values;
      }
      function prepareGeometry(hitCount){
        if(!Number.isSafeInteger(hitCount)||hitCount<0||hitCount>length)throw RangeError('invalid geometry hit count');
        if(geometryMode!=='adaptive')return;
        exactGeometry=hitCount/Math.max(1,length)<exactThreshold;
        if(exactGeometry){
          winStart=winEnd=0;
          if(profile)profile.adaptiveExactBlocks++;
        }else if(profile)profile.adaptiveWindowBlocks++;
      }
      function slot(j){if(!Number.isSafeInteger(j)||j<0||j>=length)throw RangeError('scan slot');return base+j;}
      function scalar(name,j){const f=scalars.get(name);if(!f)throw TypeError('unknown scan field');return readField(c,slot(j),f);}
      function arrayAt(j){
        slot(j);const start=starts[j],count=counts[j],end=start+count;
        if(!Number.isSafeInteger(start)||!Number.isSafeInteger(count)||start<0||count<0||end>source.size)throw Error('invalid array range');
        if(!count)return window.subarray(0,0);
        if(profile)profile.geometryValuesUsed+=count;
        if(exactGeometry){
          if(count>window.length){
            const out=new Float64Array(count);copy(source,out,start,end);
            if(profile){
              profile.geometryCopies++;profile.geometryValuesCopied+=count;profile.exactGeometryCopies++;
              profile.oversizedGeometryCopies++;profile.scratchBytes=Math.max(profile.scratchBytes,(numeric.length+2)*blockSize*8+window.byteLength+out.byteLength);
            }
            return out;
          }
          copy(source,window,start,end);
          if(profile){profile.geometryCopies++;profile.geometryValuesCopied+=count;profile.exactGeometryCopies++;}
          return window.subarray(0,count);
        }
        if(count>window.length){
          const out=new Float64Array(count);copy(source,out,start,end);
          if(profile){
            profile.geometryCopies++;profile.geometryValuesCopied+=count;profile.exactGeometryCopies++;
            profile.oversizedGeometryCopies++;profile.scratchBytes=Math.max(profile.scratchBytes,(numeric.length+2)*blockSize*8+window.byteLength+out.byteLength);
          }
          return out;
        }
        if(start<winStart||end>winEnd){
          winStart=start;winEnd=Math.min(source.size,start+window.length);
          copy(source,window,winStart,winEnd);
          if(profile){profile.geometryCopies++;profile.geometryValuesCopied+=winEnd-winStart;profile.windowGeometryCopies++;profile.windowValuesCopied+=winEnd-winStart;}
        }
        return window.subarray(start-winStart,end-winStart);
      }
      return {load,scalar,arrayAt,prepareGeometry,blockSize,geometryMode};
    };
  }
  // Allocation diagnosis only; never use these timings as benchmark evidence.
  // Each primitive column or index is owned by one arena in this proof.
  const measured=(root,op,old,apply)=>{
    if(!onAllocation)return apply();
    const before=getWorkerData({root:old},{copy:false}).arenas;
    const next=apply();
    const after=getWorkerData({root:next},{copy:false}).arenas;
    if(before.length!==1||after.length!==1||before[0].id!==after[0].id||after[0].used<before[0].used)throw Error('allocation attribution requires one unchanged arena');
    onAllocation({root,op,bytes:after[0].used-before[0].used});
    return next;
  };
  function edit(s,{remove,upsert},packedPayloads=false,profile,columnBulk=false,reuseDeletedSlots=false){
    let tick=profile?performance.now():0;
    const mark=name=>{if(profile){const now=performance.now();profile[name]=now-tick;tick=now;}};
    // Validate all user inputs and key collisions before allocating.
    const seen=new Set(),deletions=[],updates=[];
    for(const id of remove){const k=keyOf(id),i=lookup(s,id);if(i===undefined||seen.has(k))throw Error('invalid deletion');seen.add(k);deletions.push([k,i]);}
    if(profile?.splitValidation){
      // Diagnostic only: separate identical checks from slot lookup. No trust
      // bypass or changed persistent write plan. The caller pays prewarming.
      mark('deletionLookupMs');
      const validated=[];
      for(const [id,row] of upsert){
        const k=checkRow(id,row);
        if(seen.has(k))throw Error('duplicate operation');
        seen.add(k);validated.push([id,k,row]);
      }
      mark('ownedRowValidationMs');
      if(profile.splitValidation==='warm')for(const [id] of validated)lookup(s,id);
      mark('prewarmMs');
      for(const [id,k,row] of validated)updates.push([k,lookup(s,id),row]);
      mark('upsertLookupMs');
    }else{
      for(const [id,row] of upsert){const k=checkRow(id,row);if(seen.has(k))throw Error('duplicate operation');seen.add(k);updates.push([k,lookup(s,id),row]);}
    }
    // Proof only: reuse slots deleted in this transaction, never from a mutable
    // global free list. Old roots retain their original values via persistent lists.
    const reused=new Set();
    if(reuseDeletedSlots&&deletions.length){
      let at=0;
      for(const update of updates){
        if(at===deletions.length)break;
        if(update[1]!==undefined)continue;
        const slot=deletions[at++][1];
        update[1]=slot;reused.add(slot);
      }
    }
    mark('validateLookupMs');
    // A batch containing only new rows can append whole columns directly.
    // Validation, identity lookup and duplicate detection above remain identical.
    // Existing-row edits still use the ordinary sparse/mixed planner.
    if(columnBulk&&packedPayloads&&(!profile||profile.preserveBulk)&&updates.length&&updates.every(([,old])=>old===undefined)){
      const rows=updates.map(x=>x[2]),lengths={};
      for(const f of fields)if(f.kind==='number[]'){
        let length=0;
        for(const row of rows){
          length+=row[f.name]?.length??0;
          if(!Number.isSafeInteger(length))throw RangeError('array capacity');
        }
        lengths[f.root]=length;
      }
      mark('sizePayloadMs');
      const c=s.columns,values=packFreshRows(rows,lengths,c),columns={...c};
      mark('planMs');
      if(profile){profile.path='bulk-append';profile.columns={};}
      const occupiedStart=profile?performance.now():0;
      if(packedOccupancy)columns.occupied=updateOccupancy(c.occupied,slotCount(s),deletions.map(([,i])=>i),updates.length);
      else if(deletions.length)columns.occupied=measured('occupied','patch',columns.occupied,()=>columns.occupied.setMany(deletions.map(([,i])=>[i,false])));
      if(profile)profile.columns.occupied={ms:performance.now()-occupiedStart,patch:deletions.length,append:updates.length};
      for(const r of roots)if(!flagIndex.has(r)&&(!packedOccupancy||r!=='occupied')&&values[r].length){
        const start=profile?performance.now():0;
        columns[r]=measured(r,'append',columns[r],()=>columns[r].pushMany(values[r]));
        if(profile)profile.columns[r]={ms:performance.now()-start,patch:0,append:values[r].length};
      }
      updateFlags(c,columns,slotCount(s),slotCount(s)+updates.length,r=>({patch:[],append:values[r]}));
      mark('applyColumnsMs');
      const next=slotCount(s),additions=updates.map(([k],i)=>[k,next+i]);
      let index=s.index;
      if(deletions.length)index=measured('index','delete',index,()=>index.deleteMany(deletions.map(x=>x[0])));
      index=measured('index','insert',index,()=>index.setMany(additions));
      mark('indexMs');
      return {index,columns};
    }
    if(profile)profile.path='sparse-plan';
    const c=s.columns,plans=Object.fromEntries(roots.map(r=>[r,{append:[],patch:[]}]));
    // Proof-only bulk append variant: count variable payloads once, allocate
    // exact typed storage and avoid growing a JS number array plus converting it.
    const payloads=new Map();
    if(packedPayloads)for(const f of fields)if(f.kind==='number[]'){
      const r=f.root;
      if(singlePassRanges){payloads.set(r+'a',{segments:[],at:0});continue;}
      let count=0;
      for(const [,old,row] of updates){
        const length=row[f.name]?.length??0;
        if(old===undefined||c[r+'n'].get(old)!==length){
          count+=length;if(!Number.isSafeInteger(count))throw RangeError('array capacity');
        }
      }
      payloads.set(r+'a',{values:new Float64Array(count),at:0});
    }
    mark('sizePayloadMs');
    let next=slotCount(s);const additions=[];
    const write=(r,i,v,fresh)=>{
      if(packedOccupancy&&r==='occupied')return;
      if(fresh)plans[r].append.push(v);
      else if(!Object.is(c[r].get(i),v))plans[r].patch.push([i,v]);
    };
    for(const [,i] of deletions)if(!reused.has(i))write('occupied',i,false,false);
    for(const [k,old,row] of updates){
      const fresh=old===undefined,i=fresh?next++:old;
      if(fresh){additions.push([k,i]);write('occupied',i,true,true);}
      else if(reused.has(i))additions.push([k,i]);
      for(const f of fields){
        const r=f.root,v=row[f.name],present=v!==null;
        if(f.nullable)write(r+'p',i,present,fresh);
        if(f.kind==='number[]'){
          const a=present?v:[],prevCount=fresh?-1:c[r+'n'].get(i),prevStart=fresh?0:c[r].get(i);
          if(!fresh&&prevCount===a.length){
            for(let j=0;j<a.length;j++)write(r+'a',prevStart+j,number(a[j]),false);
          }else{
            const packed=payloads.get(r+'a');
            const start=c[r+'a'].size+(packed?packed.at:plans[r+'a'].append.length);
            write(r,i,start,fresh);
            // The sparse range decision already established that the count changed.
            if(singlePassRanges&&packed){
              if(fresh)plans[r+'n'].append.push(a.length);
              else plans[r+'n'].patch.push([i,a.length]);
            }else write(r+'n',i,a.length,fresh);
            if(packed?.segments){
              const end=packed.at+a.length;
              if(!Number.isSafeInteger(end))throw RangeError('array capacity');
              if(a.length)packed.segments.push(a);
              packed.at=end;
            }else if(packed){
              // Values were checked before allocation; assigning into typed
              // storage still canonicalizes signed zero as the original path.
              for(let j=0;j<a.length;j++)packed.values[packed.at++]=number(a[j]);
            }else for(let j=0;j<a.length;j++)plans[r+'a'].append.push(number(a[j]));
          }
        }else{
          const value=present?(f.kind==='number'?number(v):v):f.kind==='number'?0:f.kind==='boolean'?false:'';
          write(r,i,value,fresh);
        }
      }
    }
    // Allocate and fill exact owned payloads before any persistent mutation.
    // Only changed-length/new ranges are staged; unchanged lengths never enter this list.
    if(singlePassRanges)for(const packed of payloads.values()){
      const values=new Float64Array(packed.at);let at=0;
      for(const a of packed.segments)for(let j=0;j<a.length;j++)values[at++]=number(a[j]);
      if(at!==values.length)throw Error('packed append length mismatch');
      packed.values=values;delete packed.segments;
    }
    mark('planMs');
    const columns={...c};
    if(profile)profile.columns={};
    for(const r of roots){
      const start=profile?performance.now():0;
      if(flagIndex.has(r))continue;
      const p=plans[r],packed=payloads.get(r);let col=c[r];
      if(packedOccupancy&&r==='occupied'){
        col=updateOccupancy(col,slotCount(s),deletions.filter(([,i])=>!reused.has(i)).map(([,i])=>i),next-slotCount(s));
        columns[r]=col;
        if(profile)profile.columns[r]={ms:performance.now()-start,patch:deletions.length-reused.size,append:next-slotCount(s)};
        continue;
      }
      if(p.patch.length)col=measured(r,'patch',col,()=>col.setMany(p.patch));
      if(packed){
        if(packed.at!==packed.values.length)throw Error('packed append length mismatch');
        if(packed.at)col=measured(r,'append',col,()=>col.pushMany(packed.values));
      }else if(p.append.length)col=measured(r,'append',col,()=>col.pushMany(r.endsWith('a')&&kinds[r]==='number'?Float64Array.from(p.append):p.append));
      columns[r]=col;
      if(profile)profile.columns[r]={ms:performance.now()-start,patch:p.patch.length,append:packed?packed.at:p.append.length};
    }
    updateFlags(c,columns,slotCount(s),next,r=>plans[r]);
    mark('applyColumnsMs');
    let index=s.index;if(deletions.length)index=measured('index','delete',index,()=>index.deleteMany(deletions.map(x=>x[0])));if(additions.length)index=measured('index','insert',index,()=>index.setMany(additions));
    mark('indexMs');
    return {index,columns};
  }
  // Proof-only scalar patch: validate the whole batch before allocating.
  // No ID changes, array replacement, or insertion; unchanged roots are reused.
  function getScalar(s,id,name){
    const f=byName.get(name);
    if(!f||f.kind==='number[]')throw TypeError('scalar field required');
    const i=lookup(s,id);
    return i===undefined?undefined:readField(s.columns,i,f);
  }
  function patchScalars(s,entries){
    const seen=new Set(),plans=new Map(),c=s.columns;
    const plan=(r,i,v)=>{
      if(Object.is(c[r].get(i),v))return;
      let a=plans.get(r);if(!a)plans.set(r,a=[]);a.push([i,v]);
    };
    for(const [id,patch] of entries){
      const i=lookup(s,id);
      if(i===undefined||seen.has(i))throw Error('missing or duplicate row');
      seen.add(i);
      if(!patch||typeof patch!=='object'||Array.isArray(patch))throw TypeError('invalid patch');
      for(const [name,v] of Object.entries(patch)){
        const f=byName.get(name);
        if(!f||f===idField||f.kind==='number[]')throw TypeError('non-patchable scalar field');
        const present=v!==null;
        if(!present&&!f.nullable)throw TypeError('null not allowed');
        if(present){
          if(f.kind==='number')number(v);
          else if(typeof v!==f.kind)throw TypeError('invalid field type');
        }
        if(f.nullable)plan(f.root+'p',i,present);
        plan(f.root,i,present?(f.kind==='number'?number(v):v):f.kind==='number'?0:f.kind==='boolean'?false:'');
      }
    }
    if(!plans.size)return s;
    const columns={...c};
    for(const [r,a] of plans)if(!flagIndex.has(r))columns[r]=measured(r,'patch',c[r],()=>c[r].setMany(a));
    updateFlags(c,columns,slotCount(s),slotCount(s),r=>({patch:plans.get(r)??[],append:[]}));
    return {index:s.index,columns};
  }
  const build=rows=>edit(empty(),{remove:[],upsert:rows.map(r=>[r.id,r])});
  // Cold ingestion: validate before persistent allocation, pre-size numeric
  // payloads, then construct columns directly rather than through edit plans.
  // Keep the old build as an exact same-layout control.
  // Proof-only dense column ingestion. Validate the entire named input before
  // allocating persistent storage; the caller owns ordinary scratch buffers.
  // Same persistent roots and index as buildPacked, no new public wire format.
  function buildDenseColumns(n,source){
    if(!Number.isSafeInteger(n)||n<0||Object.keys(source).length!==fields.length)throw TypeError('dense shape');
    const entries=new Array(n),seen=new Set();
    const numeric=v=>{if(typeof v!=='number'||!Number.isFinite(v)||Object.is(v,-0))throw TypeError('canonical finite number required');};
    for(const f of fields){
      const q=source[f.name];if(!Object.hasOwn(source,f.name)||!q||q.values?.length!==n||
        (f.nullable?q.present?.length!==n:q.present!==undefined))throw TypeError('dense column shape');
      if(f.kind==='number[]'&&(!(q.data instanceof Float64Array)||q.counts?.length!==n))throw TypeError('dense array shape');
      let at=0;
      for(let i=0;i<n;i++){
        const v=q.values[i],has=f.nullable?q.present[i]:true;
        if(typeof has!=='boolean')throw TypeError('dense presence');
        if(f.kind==='number[]'){
          const count=q.counts[i];
          if(v!==at||!Number.isSafeInteger(count)||count<0||(!has&&count!==0)||at+count>q.data.length)throw TypeError('dense offsets');
          at+=count;
        }else{
          if(f.kind==='number')numeric(v);else if(typeof v!==f.kind)throw TypeError('dense value type');
          if(!has&&v!==(f.kind==='number'?0:f.kind==='boolean'?false:''))throw TypeError('dense null placeholder');
        }
        if(f===idField){
          if(typeof v==='number'&&!Number.isSafeInteger(v))throw TypeError('dense id');
          const k=keyOf(v);if(typeof k!=='string'||seen.has(k))throw TypeError('dense duplicate key');
          seen.add(k);entries[i]=[k,i];
        }
      }
      if(f.kind==='number[]'){if(at!==q.data.length)throw TypeError('dense payload length');for(const v of q.data)numeric(v);}
    }
    const g=newGeneration(),columns={occupied:g.list('occupied').pushMany(packedOccupancy?denseWords(n):new Array(n).fill(true))};
    const flagValues={};
    const push=(r,a)=>{if(flagIndex.has(r))flagValues[r]=a;else columns[r]=g.list(r).pushMany(a);};
    for(const f of fields){
      const q=source[f.name],r=f.root;
      if(f.nullable)push(r+'p',q.present);
      push(r,q.values);
      if(f.kind==='number[]'){push(r+'n',q.counts);push(r+'a',q.data);}
    }
    if(flagRoots.length){columns.flags=g.list('flags').pushMany(packedWords(flagValues,n));withFlags(columns,n);}
    return {index:g.map().setMany(entries),columns};
  }
  function buildPacked(rows,{fieldwise=false}={}){
    let phaseStart=onBuildPhase?performance.now():0;
    const phase=name=>{if(onBuildPhase){const end=performance.now();onBuildPhase(name,end-phaseStart);phaseStart=performance.now();}};
    const n=rows.length,seen=new Set(),entries=new Array(n),lengths={};
    for(const f of fields)if(f.kind==='number[]')lengths[f.root]=0;
    for(let i=0;i<n;i++){
      const row=rows[i],k=checkRow(row.id,row);
      if(seen.has(k))throw Error('duplicate operation');seen.add(k);entries[i]=[k,i];
      for(const f of fields)if(f.kind==='number[]'&&row[f.name]!==null){
        const length=lengths[f.root]+row[f.name].length;
        if(!Number.isSafeInteger(length))throw RangeError('array capacity');
        lengths[f.root]=length;
      }
    }
    phase('storageValidation');
    const g=newGeneration();let columns;
    phase('generation');
    if(fieldwise&&!flagRoots.length){
      columns={occupied:g.list('occupied').pushMany(packedOccupancy?denseWords(n):new Array(n).fill(true))};
      for(const f of fields)packOneField(columns,rows,lengths,f,g);
    }else{
      const values=packFreshRows(rows,lengths);
      phase('columnStaging');
      columns=buildColumns(g,values,n);
    }
    phase('columnPersistence');
    const index=g.map().setMany(entries);
    phase('keyIndex');
    return {index,columns};
  }
  // Proof-only cold builder: the same column order, one push per root and
  // identical wire layout. Field scratch becomes unreachable after each call;
  // this bounds live references, not GC timing or resident memory.
  function packOneField(columns,rows,lengths,f,g){
    const n=rows.length,r=f.root;
    const present=f.nullable?new Array(n):null;
    const values=f.kind==='number'||f.kind==='number[]'?new Float64Array(n):new Array(n);
    const counts=f.kind==='number[]'?new Float64Array(n):null;
    const data=counts?new Float64Array(lengths[r]):null;
    let at=0;
    for(let i=0;i<n;i++){
      const v=rows[i][f.name],has=v!==null;
      if(present)present[i]=has;
      if(counts){
        const a=has?v:[];
        values[i]=at;counts[i]=a.length;
        for(let j=0;j<a.length;j++)data[at++]=number(a[j]);
      }else values[i]=has?(f.kind==='number'?number(v):v):f.kind==='number'?0:f.kind==='boolean'?false:'';
    }
    const push=(root,source)=>{columns[root]=g.list(root).pushMany(source);};
    if(present)push(r+'p',present);
    push(r,values);
    if(counts){push(r+'n',counts);push(r+'a',data);}
  }
  function packFreshRows(rows,lengths,existing){
    const n=rows.length;
    const values=Object.fromEntries(roots.map(r=>[r,packedOccupancy&&r==='occupied'?denseWords(n):kinds[r]==='number'?new Float64Array(r.endsWith('a')?lengths[r.slice(0,-1)]:n):new Array(n)]));
    if(!packedOccupancy)values.occupied.fill(true);
    for(const f of fields){
      const r=f.root;let at=0;
      const base=f.kind==='number[]'?(existing?.[r+'a'].size??0):0;
      for(let i=0;i<n;i++){
        const v=rows[i][f.name],present=v!==null;
        if(f.nullable)values[r+'p'][i]=present;
        if(f.kind==='number[]'){
          const a=present?v:[];values[r][i]=base+at;values[r+'n'][i]=a.length;
          for(let j=0;j<a.length;j++)values[r+'a'][at++]=number(a[j]);
        }else values[r][i]=present?(f.kind==='number'?number(v):v):f.kind==='number'?0:f.kind==='boolean'?false:'';
      }
    }
    return values;
  }
  // Dedicated single-writer proof only. Gather live slots into fresh columns
  // without materializing row objects or per-row numeric payload arrays.
  // Module defaults are reset only after gathering; old handles remain valid.
  function repack(s,bulkRanges=false,profile){
    let tick=profile?performance.now():0;
    const mark=name=>{if(profile){const now=performance.now();profile[name]=now-tick;tick=now;}};
    const c=s.columns,slots=Array.from(s.index.values()).sort((a,b)=>a-b),n=slots.length;
    const arrays=fields.filter(f=>f.kind==='number[]'),lengths={};
    for(const f of arrays)lengths[f.root]=0;
    // Bounded temporary gather: at most one full numeric source column at a
    // time, plus the dense destination. Reuse gathered range metadata below.
    const gatherNumeric=col=>{
      const src=new Float64Array(col.size),out=new Float64Array(n);
      if(src.length)col.copyToFloat64Array(src,{start:0,end:src.length});
      for(let j=0;j<n;j++)out[j]=src[slots[j]];
      return out;
    };
    const gathered={};
    if(bulkRanges){
      if(idField.kind==='number')gathered[idField.root]=gatherNumeric(c[idField.root]);
      for(const f of arrays){
        gathered[f.root]=gatherNumeric(c[f.root]);
        gathered[f.root+'n']=gatherNumeric(c[f.root+'n']);
      }
    }
    const scalar=(r,i,j)=>gathered[r]?gathered[r][j]:c[r].get(i);
    const entries=new Array(n);
    for(let j=0;j<n;j++){
      const i=slots[j];
      if(!Number.isSafeInteger(i)||i<0||i>=slotCount(s)||!isLive(s,i))throw Error('invalid live slot');
      const id=scalar(idField.root,i,j),key=keyOf(id);
      if(s.index.get(key)!==i)throw Error('invalid live identity');
      entries[j]=[key,j];
      for(const f of arrays){
        const r=f.root,start=scalar(r,i,j),count=scalar(r+'n',i,j);
        if(!Number.isSafeInteger(start)||!Number.isSafeInteger(count)||start<0||count<0||start+count>c[r+'a'].size)throw Error('invalid array range');
        if(f.nullable&&!c[r+'p'].get(i)&&count!==0)throw Error('invalid null array range');
        lengths[r]+=count;
        if(!Number.isSafeInteger(lengths[r]))throw RangeError('array capacity');
      }
    }
    mark('enumerateValidateMs');
    const values=Object.fromEntries(roots.map(r=>[r,packedOccupancy&&r==='occupied'?denseWords(n):kinds[r]==='number'?new Float64Array(r.endsWith('a')?lengths[r.slice(0,-1)]:n):new Array(n)]));
    if(!packedOccupancy)values.occupied.fill(true);
    mark('allocateScratchMs');
    for(const f of fields){
      const fieldStart=profile?performance.now():0;
      const r=f.root;let at=0;
      // Copy adjacent source payloads as one range, but preserve destination
      // slot order even when sparse updates appended payloads out of order.
      let pendingStart=0,pendingEnd=0,pendingOffset=0;
      const flush=()=>{
        if(pendingEnd>pendingStart)c[r+'a'].copyToFloat64Array(values[r+'a'],{start:pendingStart,end:pendingEnd,offset:pendingOffset});
        pendingStart=pendingEnd=0;
      };
      if(bulkRanges&&f.kind==='number')values[r]=gathered[r]??gatherNumeric(c[r]);
      for(let j=0;j<n;j++){
        const i=slots[j];
        if(f.nullable)values[r+'p'][j]=c[r+'p'].get(i);
        if(f.kind==='number[]'){
          const start=scalar(r,i,j),count=scalar(r+'n',i,j);
          values[r][j]=at;values[r+'n'][j]=count;
          if(count){
            if(!bulkRanges)c[r+'a'].copyToFloat64Array(values[r+'a'],{start,end:start+count,offset:at});
            else if(pendingEnd>pendingStart&&pendingEnd===start)pendingEnd=start+count;
            else{flush();pendingStart=start;pendingEnd=start+count;pendingOffset=at;}
          }
          at+=count;
        }else if(!bulkRanges||f.kind!=='number')values[r][j]=c[r].get(i);
      }
      if(bulkRanges&&f.kind==='number[]')flush();
      if(profile)(profile.gatherFields??={})[f.name]=performance.now()-fieldStart;
    }
    mark('gatherMs');
    const g=newGeneration(true);
    mark('resetMs');
    const columns=withFlags(Object.fromEntries(physicalRoots.map(r=>{const begin=profile?performance.now():0;const col=g.list(r).pushMany(r==='flags'?packedWords(values,n):values[r]);if(profile)(profile.packColumns??={})[r]=performance.now()-begin;return [r,col];})),n);
    mark('packColumnsMs');
    const index=g.map().setMany(entries);
    mark('buildIndexMs');
    return {index,columns};
  }
  function wire(s,{copy=false}={}){return {signature,data:getWorkerData({index:s.index,...Object.fromEntries(physicalRoots.map(r=>[r,s.columns[r]]))},{copy})};}
  async function attach(p,previous,profile){
    if(p.signature!==signature)throw TypeError('schema mismatch');
    const start=profile?performance.now():0;
    const attached=await initWorker(p.data,{previous:previous?.attached});
    const opened=profile?performance.now():0;
    if(!(attached.index instanceof SharedMap)||attached.index.valueType!=='number'||Object.keys(attached).length!==physicalRoots.length+1)throw TypeError('schema root shape');
    const columns=Object.fromEntries(physicalRoots.map(r=>[r,attached[r]])),n=columns[idField.root]?.size;
    const mapped=profile?performance.now():0;
    for(const r of physicalRoots){if(!(columns[r] instanceof SharedList)||columns[r].type!==kindOf(r)||(!r.endsWith('a')&&columns[r].size!==(r==='flags'?Math.ceil(n/rowsPerWord):packedOccupancy&&r==='occupied'?Math.ceil(n/32):n)))throw Error('column shape mismatch');}
    if(flagRoots.length&&n%rowsPerWord&&(columns.flags.get(columns.flags.size-1)>>>((n%rowsPerWord)*flagRoots.length)))throw Error('flag padding');
    withFlags(columns,n);
    if(attached.index.size>n)throw TypeError('schema index cardinality');
    if(packedOccupancy&&n%32&&((columns.occupied.get(columns.occupied.size-1)>>>0)&~mask(n%32)))throw Error('occupancy padding');
    if(profile){profile.initWorkerMs=opened-start;profile.dictionaryMs=mapped-opened;profile.shapeMs=performance.now()-mapped;}
    return {attached,index:attached.index,columns};
  }
  return {build,buildPacked,buildDenseColumns,repack,edit,get,getScalar,patchScalars,compileScalarProjection,compileNumericBlockReader,rowAt,readAt,slotCount,isLive,occupancyWord,wire,attach,size:s=>s.index.size,
    arenaUsage:s=>wire(s).data.arenas.map(a=>({id:a.id,used:a.used,capacity:a.memory.buffer.byteLength}))};
}
