// Proof-only disjoint writer ownership. Original shard i belongs to owner i%2,
// local shard floor(i/2). No writable arena or mutable handle crosses realms.
export const ownerOf=id=>{
  if(!Number.isSafeInteger(id)||id<0)throw Error('invalid owner key');
  return id%2;
};
export function splitInitial(rows){
  const result=[[],[]];for(const row of rows)result[ownerOf(row.id)].push(row);
  return result;
}
export function splitBatch(batch){
  const result=[0,1].map(()=>({remove:[],upsert:[],nextId:batch.nextId}));
  for(const id of batch.remove)result[ownerOf(id)].remove.push(id);
  for(const entry of batch.upsert)result[ownerOf(entry[0])].upsert.push(entry);
  return result;
}
export function ownerMode(mode){
  if(!mode.includes('-eight-')||!mode.includes('-parallel-'))throw Error('invalid parallel mode');
  return mode.replace('-eight-','-half-').replace('-parallel-','-');
}
export function combinePublications(rev,parts){
  if(parts.length!==2||parts.some(x=>x.rev!==rev||x.p.wire.shards.length!==4))throw Error('owner revision or shard count mismatch');
  const shards=Array.from({length:8},(_,i)=>parts[i%2].p.wire.shards[Math.floor(i/2)]);
  const usage=parts.flatMap(x=>x.usage);
  if(new Set(usage.map(x=>x.id)).size!==usage.length)throw Error('owner arena identity collision');
  const before=parts.flatMap(x=>x.before??[]);
  const memory={used:parts.reduce((s,x)=>s+x.p.memory.used,0),capacity:parts.reduce((s,x)=>s+x.p.memory.capacity,0),slots:parts.reduce((s,x)=>s+x.p.memory.slots,0),coordinateSlots:null,free:0};
  // Independent phase maxima overlap; never subtract their sum from wall time.
  const max=k=>Math.max(...parts.map(x=>x[k]??0));
  return {rev,p:{wire:{shards},memory},usage,before:before.length?before:null,editMs:max('editMs'),compactionMs:max('compactionMs'),payloadMs:max('payloadMs'),unpackMs:max('unpackMs'),repackedShards:parts.flatMap((x,i)=>x.repackedShard==null?[]:[x.repackedShard*2+i]),ownerTimes:parts.map(({editMs,compactionMs,payloadMs,unpackMs})=>({editMs,compactionMs,payloadMs,unpackMs}))};
}

// Proof policy: pair one shard per independent owner; prefer a bulk command
// within two revisions of the deadline, but do not starve maintenance.
// The average budget remains one shard per six revisions.
export function pairedMaintenance(rev,completed,work){
  if(!Number.isInteger(rev)||rev<0||!Number.isInteger(completed)||completed<0||completed%2!==0)throw Error('invalid maintenance state');
  const due=(completed+2)*6;
  return rev>=due||(rev>=due-2&&work?.removed>0)?[completed%8,(completed+1)%8]:[];
}

// Proof only: used bytes are allocation high-water marks, not live bytes.
// Fixed-cardinality screen; select one shard per owner, highest pressure first.
export function growthMaintenance(packed,used,ratio=1.5){
  if(!Array.isArray(packed)||!Array.isArray(used)||packed.length!==used.length||
      !Number.isFinite(ratio)||ratio<=1)throw Error('invalid growth state');
  let selected=null,worst=ratio;
  for(let i=0;i<used.length;i++){
    if(!Number.isSafeInteger(packed[i])||packed[i]<=0||
       !Number.isSafeInteger(used[i])||used[i]<packed[i])throw Error('invalid shard usage');
    const growth=used[i]/packed[i];
    if(growth>=ratio&&(selected===null||growth>worst)){selected=i;worst=growth;}
  }
  return selected;
}
