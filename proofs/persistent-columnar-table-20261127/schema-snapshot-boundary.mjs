// Private proof of snapshot identity, not a package export or production API.
import {compileSchema} from './schema-runtime.mjs';

export function compileSnapshotBoundary(definition){
  const storage=compileSchema(definition,undefined,{packedOccupancy:true});
  const snapshots=new WeakMap();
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
    build(rows){return wrap(storage.buildPacked(rows),true);},
    get(handle,id){return storage.get(requireSnapshot(handle),id,undefined,true);},
    size(handle){return storage.size(requireSnapshot(handle));},
    edit(handle,batch){return wrap(storage.edit(requireSnapshot(handle,true),batch,true,undefined,true),true);},
    patchScalars(handle,entries){return wrap(storage.patchScalars(requireSnapshot(handle,true),entries),true);},
    project(names){
      if(!Array.isArray(names))throw TypeError('invalid projection');
      // Materialize sparse array holes so invalid names fail at compilation.
      const select=storage.compileScalarProjection(Array.from(names));
      return (handle,id)=>select(requireSnapshot(handle),id);
    },
    wire(handle){return storage.wire(requireSnapshot(handle,true));},
    async attach(wire,previous){
      const root=previous===undefined?undefined:requireSnapshot(previous);
      return wrap(await storage.attach(wire,root),false);
    },
  });
}
