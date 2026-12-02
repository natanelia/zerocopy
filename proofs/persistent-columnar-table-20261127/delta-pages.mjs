// Proof-only bounded immutable numeric delta pages; not a schema or format change.
import assert from 'node:assert/strict';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {createHash} from 'node:crypto';
import {Arena,SharedList,getWorkerData,initWorker} from '../../dist/shared.js';

const width=4,stride=width+2,maxPages=4;
const clock=()=>performance.now();
const column=f=>'c'+f;
const pageKey=i=>'p'+i;
const pages=s=>Array.from({length:maxPages},(_,i)=>s[pageKey(i)]).filter(Boolean);
const newList=arena=>new SharedList('number',0,0,0,arena);
const initial=(i,f)=>f===2?i%2:(i*97+f*113)%100003;
const bytes=s=>getWorkerData(s,{copy:false}).arenas.reduce((sum,a)=>sum+a.used,0);

function build(n,arena){
  return Object.fromEntries(Array.from({length:width},(_,f)=>[
    column(f),newList(arena).pushMany(Float64Array.from({length:n},(_,i)=>initial(i,f)))
  ]));
}
function encode(changes){
  const sorted=changes.slice().sort((a,b)=>a.row-b.row);
  const out=new Float64Array(sorted.length*stride);
  let previous=-1;
  for(let i=0;i<sorted.length;i++){
    const {row,mask,values}=sorted[i];
    assert(Number.isInteger(row)&&row>previous);
    assert(Number.isInteger(mask)&&mask>0&&mask<1<<width);
    previous=row;
    const at=i*stride;out[at]=row;out[at+1]=mask;
    for(let f=0;f<width;f++)if(mask&(1<<f)){
      assert(Number.isFinite(values[f]));out[at+2+f]=values[f];
    }
  }
  return out;
}
function pageData(p){
  const data=new Float64Array(p.size);
  p.copyToFloat64Array(data);
  return data;
}
function fold(s,changes){
  const plans=Array.from({length:width},()=>new Map());
  // Old pages first; newest value wins independently for each field.
  for(const p of pages(s)){
    const data=pageData(p);
    for(let at=0;at<data.length;at+=stride)
      for(let f=0;f<width;f++)if(data[at+1]&(1<<f))plans[f].set(data[at],data[at+2+f]);
  }
  for(const {row,mask,values} of changes)
    for(let f=0;f<width;f++)if(mask&(1<<f))plans[f].set(row,values[f]);
  return Object.fromEntries(plans.map((plan,f)=>[
    column(f),plan.size?s[column(f)].setMany([...plan].sort((a,b)=>a[0]-b[0])):s[column(f)]
  ]));
}
function edit(s,changes,arena,delta,n){
  // Prevalidate all rows before an arena write. This proof only accepts unique
  // rows and finite fixed-width values; it does not emulate the full schema API.
  const encoded=encode(changes);
  assert(changes.every(x=>x.row<n));
  const ps=pages(s);
  const pending=ps.reduce((sum,p)=>sum+p.size/stride,0);
  const limit=Math.min(2048,Math.max(32,Math.floor(n/50)));
  if(delta&&ps.length<maxPages&&pending+changes.length<=limit){
    return {roots:{...s,[pageKey(ps.length)]:newList(arena).pushMany(encoded)},kind:'append'};
  }
  return {roots:fold(s,changes),kind:ps.length?'fold':'direct'};
}
function point(s,row,f,ps){
  // Search from newest to oldest; a row may patch only other fields.
  for(let i=ps.length-1;i>=0;i--){
    const p=ps[i];let lo=0,hi=p.size/stride;
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      if(p.get(mid*stride)<row)lo=mid+1;else hi=mid;
    }
    const at=lo*stride;
    if(at<p.size&&p.get(at)===row&&(p.get(at+1)&(1<<f)))return p.get(at+2+f);
  }
  return s[column(f)].get(row);
}
function scan(s,n,f,ps){
  const out=new Float64Array(n);
  s[column(f)].copyToFloat64Array(out);
  for(const p of ps){
    const data=pageData(p);
    for(let at=0;at<data.length;at+=stride)
      if(data[at+1]&(1<<f))out[data[at]]=data[at+2+f];
  }
  return out;
}
function digest(s,n){
  const hash=createHash('sha256'),ps=pages(s);
  for(let f=0;f<width;f++)hash.update(new Uint8Array(scan(s,n,f,ps).buffer));
  return hash.digest('hex');
}
function expectedDigest(cols){
  const hash=createHash('sha256');
  for(const col of cols)hash.update(new Uint8Array(col.buffer));
  return hash.digest('hex');
}
const ids=(n,step,w)=>Array.from({length:step===0?128:512},(_,j)=>(j*97+step*197+w*733)%n);
function query(s,n,step,w){
  const ps=pages(s),f=w===0?0:1,t=clock();
  const col=scan(s,n,f,ps);
  let sum=0;for(const v of col)sum+=v;
  const scanMs=clock()-t,pointStart=clock();
  const points=ids(n,step,w).flatMap(row=>Array.from({length:width},(_,k)=>point(s,row,k,ps)));
  return {sum,points,scanMs,pointMs:clock()-pointStart};
}
function oracle(cols,n,step,w){
  let sum=0;for(const v of cols[w===0?0:1])sum+=v;
  return {sum,points:ids(n,step,w).flatMap(row=>cols.map(col=>col[row]))};
}
if(!isMainThread){
  const {n,w}=workerData;let current,first,seq=-1;
  parentPort.on('message',async m=>{
    try{
      if(m.verify){
        parentPort.postMessage({first:digest(first,n),last:digest(current,n)});return;
      }
      assert.equal(m.step,seq+1);
      const t=clock();current=await initWorker(m.wire,{previous:current});
      const attachMs=clock()-t;if(!first)first=current;seq=m.step;
      parentPort.postMessage({step:seq,attachMs,...query(current,n,m.step,w)});
    }catch(e){parentPort.postMessage({error:String(e.stack??e)});}
  });
}else{
  const [size,arm,roundArg]=process.argv.slice(2),n=Number(size),round=Number(roundArg);
  assert([10000,100000].includes(n));assert(['split','aa','delta'].includes(arm));
  assert(Number.isInteger(round)&&round>=0);
  const arena=new Arena(),workers=[],retained=[],rss=[];
  const cols=Array.from({length:width},(_,f)=>Float64Array.from({length:n},(_,i)=>initial(i,f)));
  const snapshot=()=>cols.map(c=>c.slice());
  const remember=(roots)=>retained.push({roots,expected:expectedDigest(cols),cols:snapshot()});
  function request(worker,message){
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>bad(Error('worker timeout')),90000);
      const clean=()=>{clearTimeout(timer);worker.off('message',ok);worker.off('error',bad);worker.off('exit',exit);};
      const bad=e=>{clean();reject(e);},exit=c=>bad(Error('worker exited '+c));
      const ok=r=>{clean();r.error?reject(Error(r.error)):resolve(r);};
      worker.once('message',ok);worker.once('error',bad);worker.once('exit',exit);
      try{worker.postMessage(message);}catch(e){bad(e);}
    });
  }
  async function publish(s,step){
    const t=clock(),wire=getWorkerData(s,{copy:false}),packed=clock();
    const replies=await Promise.all(workers.map(w=>request(w,{step,wire})));
    const end=clock();
    for(let w=0;w<2;w++){
      const {sum,points}=replies[w];assert.equal(replies[w].step,step);
      assert.deepEqual({sum,points},oracle(cols,n,step,w));
    }
    rss.push(process.memoryUsage().rss);
    return {wireMs:packed-t,roundTripMs:end-packed,totalMs:end-t,
      readers:replies.map(({attachMs,scanMs,pointMs})=>({attachMs,scanMs,pointMs}))};
  }
  const trace=[
    [1,1,false],[32,5,false],[32,4,true],[32,5,false],[32,1,false],
    [n/100,5,false],[32,5,false],[32,4,false],[n/100,5,true],
    [n/10,15,false],[32,2,false],[32,5,false],[32,1,false],[32,5,false]
  ];
  try{
    const start=clock();let roots=build(n,arena);const built=clock();
    for(let w=0;w<2;w++)workers.push(new Worker(new URL(import.meta.url),{workerData:{n,w}}));
    const spawned=clock(),first=await publish(roots,0);
    const initialBytes=bytes(roots);remember(roots);
    const edits=[];
    for(let i=0;i<trace.length;i++){
      const [count,mask,clustered]=trace[i];
      // Repeat some rows in consecutive commands, so the newest field wins.
      const startRow=round*197+Math.floor(i/2)*733;
      const changes=Array.from({length:count},(_,j)=>{
        const row=(startRow+j*(clustered?1:97))%n;
        const values=cols.map((col,f)=>f===2?1-col[row]:col[row]+i+1);
        return {row,mask,values};
      });
      const before=bytes(roots),t=clock(),result=edit(roots,changes,arena,arm==='delta',n),writeMs=clock()-t;
      roots=result.roots;
      for(const {row,mask,values} of changes)for(let f=0;f<width;f++)if(mask&(1<<f))cols[f][row]=values[f];
      const pub=await publish(roots,i+1);
      edits.push({step:i+1,count,mask,clustered,kind:result.kind,pages:pages(roots).length,
        allocated:bytes(roots)-before,writeMs,commandMs:writeMs+pub.totalMs,...pub});
      remember(roots);
    }
    // Separate final explicit drain: include the deferred work rather than
    // claiming savings by leaving pending pages unconsolidated.
    const before=bytes(roots),drainStart=clock();
    if(pages(roots).length)roots=fold(roots,[]);
    const drainMs=clock()-drainStart,drain=await publish(roots,trace.length+1);
    const drainBytes=bytes(roots)-before;remember(roots);
    const finalBytes=bytes(roots),sampledRssBytes=Math.max(...rss);
    for(const s of retained){
      assert.equal(digest(s.roots,n),s.expected);
      const ps=pages(s.roots);
      for(const row of ids(n,7,1))for(let f=0;f<width;f++)assert.equal(point(s.roots,row,f,ps),s.cols[f][row]);
    }
    const expected={first:retained[0].expected,last:retained.at(-1).expected};
    for(const r of await Promise.all(workers.map(w=>request(w,{verify:true}))))assert.deepEqual(r,expected);
    // Copied attachment is a correctness control, excluded from shared-worker timings.
    const pending=retained.find(s=>pages(s.roots).length)??retained[0];
    const copied=await initWorker(structuredClone(getWorkerData(pending.roots,{copy:true})));
    assert.equal(digest(copied,n),pending.expected);
    console.log(JSON.stringify({n,arm,round,buildMs:built-start,coldMs:spawned-start+first.totalMs,first,
      initialBytes,finalBytes,edits,drain:{drainMs,drainBytes,...drain},sampledRssBytes,
      rootChecks:retained.length+5,verified:true}));
  }finally{await Promise.all(workers.map(w=>w.terminate()));}
}
