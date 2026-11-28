// Proof only: never migrate writable arena handles across threads.
// One owner processes strictly ordered edits and publishes read-only roots.
import {configureMemory} from '../../dist/shared.js';
import {build,edit,payload,repack,shouldRepack,arenaUsage,repackSelected} from './schema-lane-runtime.mjs';
import {unpackRows,unpackBatch} from './writer-transport.mjs';
import {growthMaintenance} from './parallel-writer.mjs';
let owner,mode,last=-1,lastMaintenance=-1,packedUsed;
const adaptive=()=>mode.includes('-adaptive-');
const shardUsage=()=>owner.shards.map(s=>arenaUsage(s,'schema-mixed-packed-column-bulk-range-repack48').reduce((sum,a)=>sum+a.used,0));
self.onmessage=({data:m})=>{
  try{
    if(m.maintenance){
      if(m.rev!==last||last<1||m.mode!==mode||!mode.includes('-half-')||!mode.includes('-deferred-')||lastMaintenance===last)throw Error('invalid maintenance revision');
      const before=arenaUsage(owner,mode),a=performance.now();
      owner=repackSelected(mode,owner,m.repackShard);
      const compactionMs=performance.now()-a,t=performance.now(),p=payload(mode,owner),payloadMs=performance.now()-t;
      lastMaintenance=last;
      self.postMessage({rev:last,p,usage:arenaUsage(owner,mode),before,editMs:0,compactionMs,payloadMs,unpackMs:0});
      return;
    }
    if(m.rev!==last+1)throw Error('writer revision out of order');
    let editMs=0,compactionMs=0,unpackMs=0,before=null,repackedShard=null;
    if(m.rev===0){
      mode=m.mode;
      if(m.maximumBytes!==undefined)configureMemory({maximumBytes:m.maximumBytes});
      const t=performance.now(),initial=m.packedInitial?unpackRows(m.packedInitial,mode.includes('-views-')):m.initial;unpackMs=performance.now()-t;
      owner=build(mode,initial);
      if(adaptive())packedUsed=shardUsage();
    }else{
      if(m.mode!==mode)throw Error('writer mode mismatch');
      const u=performance.now(),b=m.packedBatch?unpackBatch(m.packedBatch,mode.includes('-views-')):m.b;unpackMs=performance.now()-u;
      const t=performance.now();owner=edit(mode,owner,b);editMs=performance.now()-t;
      const selected=adaptive()?growthMaintenance(packedUsed,shardUsage()):m.repackShard;
      if(mode.includes('-half-')?selected!=null:shouldRepack(mode,m.rev,owner,m.work)){
        const a=performance.now();before=arenaUsage(owner,mode);
        owner=mode.includes('-half-')?repackSelected(mode,owner,selected):repack(mode,owner,m.rev,m.work);
        repackedShard=selected??null;
        if(adaptive())packedUsed[selected]=shardUsage()[selected];
        compactionMs=performance.now()-a;
      }
    }
    const t=performance.now(),p=payload(mode,owner),payloadMs=performance.now()-t;
    const usage=arenaUsage(owner,mode);
    last=m.rev;
    self.postMessage({rev:last,p,usage,before,editMs,compactionMs,payloadMs,unpackMs,repackedShard});
  }catch(e){self.postMessage({error:String(e?.stack??e)});}
};
