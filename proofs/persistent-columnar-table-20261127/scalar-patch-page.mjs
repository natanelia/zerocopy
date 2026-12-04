import {configureMemory} from '../../dist/shared.js';
import {build,edit,payload,get,getScalar,patchScalars} from './schema-lane-runtime.mjs';
import {mixedLane,mixedQuery,mixedMatches,validateMixed,bounds,equal,digest} from './lane-fixture.mjs';
function ask(w,m){return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>done(Error('reader timeout')),90000);
  function onmessage(e){done(e.data.error?Error(e.data.error):null,e.data);}
  function onerror(e){done(Error(e.message));}
  function done(err,value){clearTimeout(timer);w.removeEventListener('message',onmessage);w.removeEventListener('error',onerror);err?reject(err):resolve(value);}
  w.addEventListener('message',onmessage);w.addEventListener('error',onerror);w.postMessage(m);
});}
function change(row,metadata,j,rev){
  if(metadata)return {...row,reviewed:!row.reviewed};
  const xy=row.xy.slice();xy[(j%(xy.length/2))*2]+=rev%2?2:-1;
  return {...row,xy,...bounds(xy)};
}
export async function run(arm,n){
  if(!crossOriginIsolated||n!==100000||!['schema','patch','json','schema-control'].includes(arm))throw Error('invalid trial');
  configureMemory({maximumBytes:512*1024*1024});
  const mode=arm==='json'?'json-mixed-direct':'schema-mixed-packed-column-bulk-direct-row-occupancy32-proof';
  const initial=Array.from({length:n},(_,i)=>mixedLane(i)),expected=new Map(initial.map(r=>[r.id,r]));
  const ids=initial.map(r=>r.id),history=[],hashes=[],events=[];
  const start=performance.now();let owner=build(mode,initial);const buildMs=performance.now()-start;
  const workers=Array.from({length:4},()=>new Worker(new URL('./dynamic-worker.mjs',import.meta.url),{type:'module'}));
  let initialUsed,finalUsed,peakUsed=0,firstMs;
  try{
    for(let rev=0;rev<=24;rev++){
      const count=rev?[1,32,512][(rev-1)%3]:0,metadata=rev%4!==0;
      const changed=Array.from({length:count},(_,j)=>((Math.imul(rev,8191)>>>0)+Math.floor(j*n/count))%n);
      if(new Set(changed).size!==count)throw Error('duplicate edit');
      const hold=[0,12,24].includes(rev);
      const queries=workers.map((_,w)=>rev%3===0?mixedQuery(n,rev,w):null);
      const pointIds=workers.map((_,w)=>[...changed.slice(w*8,w*8+8),...Array.from({length:8},(_,j)=>(rev*997+w*103+j*7187)%n)]);
      const t=performance.now();
      const partial=rev&&metadata&&arm==='patch';
      const entries=changed.map((id,j)=>partial?[id,{reviewed:!getScalar(mode,owner,id,'reviewed')}]:[id,change(get(mode,owner,id),metadata,j,rev)]);
      const prepared=performance.now();
      if(rev)owner=partial?patchScalars(mode,owner,entries):edit(mode,owner,{remove:[],upsert:entries});
      const written=performance.now(),p=payload(mode,owner);
      const published=performance.now();
      const answers=await Promise.all(workers.map((w,j)=>ask(w,{mode,rev,wire:p.wire,query:queries[j],ids:pointIds[j],hold})));
      const answered=performance.now();
      if(rev===0){firstMs=answered-t;initialUsed=p.memory.used;}
      finalUsed=p.memory.used;peakUsed=Math.max(peakUsed,finalUsed);
      for(const [j,id] of changed.entries()){
        expected.set(id,change(expected.get(id),metadata,j,rev));
        equal(get(mode,owner,id),expected.get(id),'owner edit');
      }
      for(const [j,a] of answers.entries()){
        equal(a.rev,rev,'revision');equal(a.size,n,'size');
        equal(a.points,pointIds[j].map(id=>expected.get(id)),'points');
        equal(a.visible,queries[j]?[...expected.values()].filter(r=>mixedMatches(r,queries[j])).map(validateMixed).sort((a,b)=>a[0]-b[0]):null,'viewport');
      }
      if(hold){history.push({rev,ids,missing:[]});hashes.push([rev,await digest(n,id=>expected.get(id))]);}
      if(rev)events.push({rev,count,metadata,scan:!!queries[0],prepareMs:prepared-t,writeMs:written-prepared,payloadMs:published-written,replyMs:answered-published,totalMs:answered-t,used:finalUsed});
    }
    for(const a of await Promise.all(workers.map(w=>ask(w,{mode,verify:true,history}))))equal(a.digests,hashes,'retained roots');
    return {arm,n,buildMs,firstMs,initialUsed,finalUsed,peakUsed,events,verified:true,verifiedSnapshots:12};
  }finally{for(const w of workers)w.terminate();}
}
