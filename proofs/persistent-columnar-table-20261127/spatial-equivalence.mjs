import assert from 'node:assert/strict';
import {spatialFields} from './editor-viewport-index.mjs';

// Proof-only membership refresh that preserves the full-row query cache contract.
// The index stores only spatial fields, while its cache stores complete rows and
// validated query values. Equivalent membership must therefore still invalidate
// a cached full row after any changed record.
export function refreshSpatialMembershipEquivalent(index,ids,read){
  assert(index&&index.cache instanceof Map&&typeof index.rowFor==='function','expected viewport index');
  const start=performance.now(),seen=new Set();
  const rows=ids.map(id=>{
    assert(Number.isSafeInteger(id)&&id>=0,'invalid changed id');
    assert(!seen.has(id),'duplicate changed id');
    seen.add(id);
    const row=read(id);
    if(row!==undefined){
      assert.equal(row.id,id);
      assert.equal(typeof row.active,'boolean');
      assert(Number.isSafeInteger(row.kind),'invalid spatial kind');
      for(const field of ['left','bottom','right','top'])assert(Number.isFinite(row[field]),'invalid spatial bounds');
    }
    return row;
  });
  const loaded=performance.now();
  let equivalent=0,upserted=0,removed=0,invalidatedCached=0;
  for(let i=0;i<ids.length;i++){
    const id=ids[i],row=rows[i],previous=index.rowFor(id);
    const sameMembership=row!==undefined&&row.active===(previous!==undefined)&&
      (row.active!==true||spatialFields.every(field=>previous[field]===row[field]));
    const hadCache=index.cache.has(id);
    if(sameMembership){
      // A non-spatial field (or geometry inside unchanged bounds) may have
      // changed. Keep the cell membership but force the next query to reload
      // and validate the current immutable row.
      index.cache.delete(id);
      equivalent++;
    }else if(row===undefined||row.active!==true){
      index.remove(id);
      removed++;
    }else{
      index.upsert(row);
      upserted++;
    }
    if(hadCache)invalidatedCached++;
  }
  return {loadMs:loaded-start,applyMs:performance.now()-loaded,equivalent,upserted,removed,invalidatedCached};
}
