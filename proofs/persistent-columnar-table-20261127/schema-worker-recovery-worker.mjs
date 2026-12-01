import {parentPort,workerData} from 'node:worker_threads';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {compileSnapshotBoundary} from './schema-snapshot-boundary.mjs';

const {definition,ids,lane}=workerData;
const table=compileSnapshotBoundary(definition);
let current,history,step=-1,revision=-1;
function digest(root){
  const hash=createHash('sha256');
  for(const id of ids)hash.update(JSON.stringify(table.get(root,id)??null)+'\n');
  return {size:table.size(root),hash:hash.digest('hex')};
}
parentPort.on('message',async m=>{
  assert.equal(m.step,++step);
  if(m.wire){
    assert.equal(m.revision,revision+1);
    current=await table.attach(m.wire,current);
    revision=m.revision;
    if(m.historyWire)history=await table.attach(m.historyWire);
    else history??=current;
    if(m.failAfterAttach){
      // The exception can only occur after the actual WASM attachment and
      // complete digest, so a successful old-lane ACK is not sufficient.
      throw Error('injected after attach: '+digest(current).hash);
    }
  }
  assert.equal(m.revision,revision);
  parentPort.postMessage({step,revision,lane,current:digest(current),history:digest(history)});
});
