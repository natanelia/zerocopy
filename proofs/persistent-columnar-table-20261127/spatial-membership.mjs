// Proof-only reader-side membership refresh. Full rows are still read for results.
import assert from 'node:assert/strict';
import {spatialFields} from './editor-viewport-index.mjs';

export function jsonSpatialRow(view){
  if(view===undefined)return undefined;
  const row={};
  for(const field of spatialFields)row[field]=view.get(field);
  return row;
}

// Stage identically in both controls so projection and insertion can be timed
// separately. Validate requested identity before touching the index.
export function refreshSpatialMembership(index,ids,read){
  const start=performance.now();
  const rows=ids.map(id=>{
    const row=read(id);
    if(row!==undefined)assert.equal(row.id,id);
    return row;
  });
  const loaded=performance.now();
  for(let i=0;i<ids.length;i++){
    const row=rows[i];
    if(row===undefined)index.remove(ids[i]);
    else index.upsert(row);
  }
  return {loadMs:loaded-start,applyMs:performance.now()-loaded};
}
