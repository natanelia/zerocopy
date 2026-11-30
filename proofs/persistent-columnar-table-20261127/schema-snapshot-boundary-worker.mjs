import {parentPort,workerData} from 'node:worker_threads';
import {compileSnapshotBoundary} from './schema-snapshot-boundary.mjs';
const {definition,reordered,id,old,next}=workerData;
const table=compileSnapshotBoundary(definition),foreign=compileSnapshotBoundary(reordered);
const previous=await table.attach(old),before=table.get(previous,id);
const current=await table.attach(next,previous);
function rejects(action,pattern){
  try{action();return false;}catch(e){return pattern.test(String(e.message));}
}
parentPort.postMessage({before,retained:table.get(previous,id),after:table.get(current,id),
  projected:table.project(['speed'])(current,id),
  foreignRejected:rejects(()=>foreign.project(['speed'])(current,id),/foreign schema/),
  mutationRejected:rejects(()=>table.patchScalars(current,[]),/read-only/)});
