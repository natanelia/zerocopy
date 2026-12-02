// Private proof of snapshot identity and input ownership, not a package export.
// Only the stable, owned representation crosses into the existing storage.
// No arbitrary key codec or dense-column ingress in this boundary.
import {compileSchema} from './schema-runtime.mjs';

function ownValue(object,key){
  const d=Object.getOwnPropertyDescriptor(object,key);
  if(!d||!Object.hasOwn(d,'value'))throw TypeError('expected own data property');
  return d.value;
}
function wellFormed(s){
  if(typeof s!=='string')throw TypeError('expected string');
  for(let i=0;i<s.length;i++){
    const c=s.charCodeAt(i);
    if(c>=0xd800&&c<=0xdbff){
      const next=s.charCodeAt(++i);
      if(!(next>=0xdc00&&next<=0xdfff))throw TypeError('ill-formed UTF-16');
    }else if(c>=0xdc00&&c<=0xdfff)throw TypeError('ill-formed UTF-16');
  }
  return s;
}
function finite(n){
  if(typeof n!=='number'||!Number.isFinite(n))throw TypeError('finite number required');
  return n===0?0:n;
}
// Capture indexed elements, never invoke caller iterators or array accessors.
// Input is ordinary JS arrays only; no shared/resizable typed-array ingress.
function indexed(array,copy){
  if(!Array.isArray(array))throw TypeError('expected array');
  const length=ownValue(array,'length');
  if(!Number.isSafeInteger(length)||length<0||length>0xffffffff)throw TypeError('invalid array length');
  const out=new Array(length);
  for(let i=0;i<length;i++)out[i]=copy(ownValue(array,i));
  return out;
}
function record(value){
  if(!value||typeof value!=='object'||Array.isArray(value))throw TypeError('expected record');
  return value;
}
export function compileSnapshotBoundary(definition,{createArenas,packedFlags=false,onBuildPhase,onEditPhase,denseBuild=false,splitValidation,singlePassRanges=false,capturedValidation=false,directCapture=false}={}){
  const schema=Object.fromEntries(Object.keys(record(definition)).map(k=>[k,ownValue(definition,k)]));
  // Membership is private, weak, and assigned only after all descriptor,
  // shape, finite-value and Unicode checks have produced an owned row.
  const captured=capturedValidation?new WeakSet():undefined;
  const storage=compileSchema(schema,undefined,{packedOccupancy:true,packedFlags,createArenas,onBuildPhase,singlePassRanges,
    isCapturedRow:captured?value=>captured.has(value):undefined});
  const fields=Object.entries(schema),snapshots=new WeakMap();
  const fieldType=new Map(fields);
  function identity(id){
    if(schema.id==='string')return wellFormed(id);
    if(!Number.isSafeInteger(id))throw TypeError('invalid numeric identity');
    return id===0?0:id;
  }
  function value(type,v){
    if(type.endsWith('?')){
      if(v===null)return null;
      type=type.slice(0,-1);
    }
    if(type==='string')return wellFormed(v);
    if(type==='number')return finite(v);
    if(type==='boolean'&&typeof v==='boolean')return v;
    if(type==='number[]')return indexed(v,finite);
    throw TypeError('invalid field type');
  }
  function row(input){
    record(input);
    if(Object.keys(input).length!==fields.length)throw TypeError('row shape');
    if(!directCapture)return Object.fromEntries(fields.map(([name,type])=>{
      const v=ownValue(input,name);
      return [name,name==='id'?identity(v):value(type,v)];
    }));
    // Proof-only alternative: retain the exact descriptor/value checks while
    // avoiding per-field entry arrays. The null prototype prevents inherited
    // setters; this object remains private to the storage boundary.
    const out=Object.create(null);
    for(const [name,type] of fields){
      const v=ownValue(input,name);
      out[name]=name==='id'?identity(v):value(type,v);
    }
    return out;
  }
  // Experimental owned column ingress. Capture each external property once
  // using the same descriptor, shape, Unicode and finite-value checks as row().
  // No external row, array or iterator survives capture. The storage layer
  // independently validates dense columns before allocating persistent roots.
  function captureDense(input){
    if(!Array.isArray(input))throw TypeError('expected array');
    const n=ownValue(input,'length');
    if(!Number.isSafeInteger(n)||n<0||n>0xffffffff)throw TypeError('invalid array length');
    const columns=fields.map(([name,type])=>{
      const nullable=type.endsWith('?'),kind=nullable?type.slice(0,-1):type;
      const array=kind==='number[]';
      const q={values:kind==='number'||array?new Float64Array(n):new Array(n)};
      if(nullable)q.present=new Array(n);
      if(array){q.counts=new Float64Array(n);q.data=[];}
      return {name,type,kind,nullable,array,q};
    });
    for(let i=0;i<n;i++){
      const inputRow=record(ownValue(input,i));
      if(Object.keys(inputRow).length!==fields.length)throw TypeError('row shape');
      for(const {name,type,kind,nullable,array,q} of columns){
        const raw=ownValue(inputRow,name),present=raw!==null;
        if(nullable)q.present[i]=present;
        if(array){
          q.values[i]=q.data.length;
          if(!present&&nullable){q.counts[i]=0;continue;}
          if(!Array.isArray(raw))throw TypeError('expected array');
          const length=ownValue(raw,'length');
          if(!Number.isSafeInteger(length)||length<0||length>0xffffffff)throw TypeError('invalid array length');
          if(q.data.length+length>0xffffffff)throw RangeError('array capacity');
          q.counts[i]=length;
          for(let j=0;j<length;j++)q.data.push(finite(ownValue(raw,j)));
        }else{
          const v=name==='id'?identity(raw):value(type,raw);
          q.values[i]=v===null?(kind==='number'?0:kind==='boolean'?false:''):v;
        }
      }
    }
    for(const {array,q} of columns)if(array)q.data=Float64Array.from(q.data);
    return {n,source:Object.fromEntries(columns.map(({name,q})=>[name,q]))};
  }
  function pair(entry,copy){
    if(!Array.isArray(entry)||ownValue(entry,'length')!==2)throw TypeError('expected pair');
    return [identity(ownValue(entry,0)),copy(ownValue(entry,1))];
  }
  function patch(input){
    record(input);
    return Object.fromEntries(Object.keys(input).map(name=>{
      const type=fieldType.get(name);
      if(!type||name==='id'||type.startsWith('number[]'))throw TypeError('non-patchable scalar field');
      return [name,value(type,ownValue(input,name))];
    }));
  }
  function wrap(root,writable){
    const handle=Object.freeze(Object.create(null));
    snapshots.set(handle,{root,writable});
    return handle;
  }
  function requireSnapshot(handle,write=false){
    const entry=snapshots.get(handle);
    if(!entry)throw TypeError('foreign schema snapshot');
    if(write&&!entry.writable)throw TypeError('read-only snapshot');
    return entry.root;
  }
  return Object.freeze({
    build(rows){
      const start=onBuildPhase?performance.now():0;
      if(denseBuild){
        const {n,source}=captureDense(rows);
        if(onBuildPhase)onBuildPhase('boundaryCapture',performance.now()-start);
        return wrap(storage.buildDenseColumns(n,source),true);
      }
      const owned=indexed(rows,row);
      if(onBuildPhase)onBuildPhase('boundaryCapture',performance.now()-start);
      return wrap(storage.buildPacked(owned),true);
    },
    get(handle,id){return storage.get(requireSnapshot(handle),identity(id),undefined,true);},
    size(handle){return storage.size(requireSnapshot(handle));},
    edit(handle,batch){
      const root=requireSnapshot(handle,true);
      const start=onEditPhase?performance.now():0;
      const remove=indexed(ownValue(record(batch),'remove'),identity);
      const upsert=indexed(ownValue(batch,'upsert'),e=>pair(e,input=>{
        const owned=row(input);
        captured?.add(owned);
        return owned;
      }));
      const profile=onEditPhase?{preserveBulk:true,splitValidation,captureMs:performance.now()-start}:undefined;
      const next=storage.edit(root,{remove,upsert},true,profile,true);
      const nextHandle=wrap(next,true);
      if(profile)onEditPhase(profile);
      return nextHandle;
    },
    patchScalars(handle,entries){
      const root=requireSnapshot(handle,true);
      return wrap(storage.patchScalars(root,indexed(entries,e=>pair(e,patch))),true);
    },
    project(names){
      const select=storage.compileScalarProjection(indexed(names,name=>name));
      return (handle,id)=>select(requireSnapshot(handle),identity(id));
    },
    // Private trusted proof callback only. Numeric scratch is borrowed for
    // this synchronous visit; no raw snapshot or arena is exported.
    numericBlocks(names,arrayName,scalarNames){
      const open=storage.compileNumericBlockReader(names,arrayName,scalarNames);
      return (handle,visit)=>{
        const root=requireSnapshot(handle);
        return visit({n:storage.slotCount(root),reader:open(root),occupancyWord:i=>storage.occupancyWord(root,i)});
      };
    },
    wire(handle,options){return storage.wire(requireSnapshot(handle,true),options);},
    async attach(wire,previous){
      const root=previous===undefined?undefined:requireSnapshot(previous);
      return wrap(await storage.attach(wire,root),false);
    },
  });
}
