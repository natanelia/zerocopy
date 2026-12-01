import {compileSnapshotBoundary} from './schema-snapshot-boundary.mjs';

let table, ids, lane, port, current, history, step=-1, revision=-1;
const gates=new Map();
const encoder=new TextEncoder();
async function digest(root){
  const rows=ids.map(id=>JSON.stringify(table.get(root,id)??null)+'\n').join('');
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(rows)));
  return {size:table.size(root),hash:Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('')};
}
function assert(ok,message){if(!ok)throw Error(message);}
self.onmessage=async ({data:m})=>{
  if(m.init){
    ({ids,lane,port}=m);
    table=compileSnapshotBoundary(m.definition);
    port.onmessage=({data})=>{
      const release=gates.get(data.step);
      if(!release)throw Error('unknown gate');
      if(data.fail)throw Error('injected browser reader failure');
      gates.delete(data.step);release();
    };
    return;
  }
  assert(m.step===++step,'step');
  if(m.wire){
    assert(m.revision===revision+1,'publication');
    current=await table.attach(m.wire,current);revision=m.revision;
    history=m.historyWire?await table.attach(m.historyWire):history??current;
  }
  assert(m.revision===revision,'revision');
  if(m.holdQuery){
    const gate=new Promise(resolve=>gates.set(m.step,resolve));
    port.postMessage({step:m.step,flag:!!m.cancelFlag,isolated:crossOriginIsolated});
    await gate;
  }
  if(m.cancelFlag&&Atomics.load(m.cancelFlag,0)===1){
    self.postMessage({step,revision,lane,cancelled:true,visible:null});
  }else{
    self.postMessage({step,revision,lane,current:await digest(current),history:await digest(history)});
  }
};
