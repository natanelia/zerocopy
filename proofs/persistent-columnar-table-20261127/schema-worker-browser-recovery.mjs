import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,sep} from 'node:path';
import {chromium,firefox} from 'playwright';

const [engine='chromium',output='browser-recovery.json']=process.argv.slice(2);
const launcher={chromium,firefox}[engine];assert(launcher);
const dir='/proofs/persistent-columnar-table-20261127';
const root=resolve('.');
const fixture=JSON.stringify(JSON.parse(readFileSync('road-input/roads-10000.json','utf8')).slice(0,1024));
const server=createServer((req,res)=>{
  try{
    const url=new URL(req.url,'http://127.0.0.1');
    const isolated=url.pathname==='/'||url.pathname.endsWith('/schema-worker-browser-reader.mjs') ? url.searchParams.get('isolated')==='1' : true;
    // Select isolation explicitly on each document and worker entry point.
    // Same-origin dependency modules can always carry COEP.
    if(isolated){res.setHeader('Cross-Origin-Opener-Policy','same-origin');res.setHeader('Cross-Origin-Embedder-Policy','require-corp');}
    res.setHeader('Cache-Control','no-store');
    if(url.pathname==='/'){res.setHeader('Content-Type','text/html');return res.end('<!doctype html><title>Worker recovery proof</title>');}
    if(url.pathname==='/fixture'){res.setHeader('Content-Type','application/json');return res.end(fixture);}
    if(!url.pathname.startsWith(dir+'/')&&!url.pathname.startsWith('/dist/'))return res.writeHead(404).end();
    const file=resolve(root,'.'+url.pathname);
    if(!file.startsWith(root+sep)||!/\.(?:mjs|js)$/.test(file))return res.writeHead(404).end();
    res.setHeader('Content-Type','text/javascript');res.end(readFileSync(file));
  }catch{res.writeHead(404).end();}
});

async function screen({dir,readers,isolated,copy}){
  const check=(ok,msg)=>{if(!ok)throw Error(msg);};
  const equal=(a,b,msg)=>check(JSON.stringify(a)===JSON.stringify(b),msg);
  check(crossOriginIsolated===isolated,'unexpected page isolation');
  const atomic=isolated&&typeof SharedArrayBuffer==='function'&&typeof Atomics==='object';
  check(atomic===isolated,'unexpected atomic capability');
  const {Arena,configureMemory}=await import('/dist/shared.js');
  const {compileSnapshotBoundary}=await import(dir+'/schema-snapshot-boundary.mjs');
  const {bounds}=await import(dir+'/lane-fixture.mjs');
  configureMemory({maximumBytes:64*1024*1024});
  const source=await (await fetch(dir+'/recovery-pinned-viewport-queue.mjs')).text();
  const candidate=source
    .replace("  let revision=-1,step=0","  if(typeof SharedArrayBuffer!=='function'||typeof Atomics!=='object'||globalThis.crossOriginIsolated===false)atomicPolicy='none';\n  let revision=-1,step=0")
    .replace("    if(atomicPolicy!=='none'","    try{\n    if(atomicPolicy!=='none'")
    .replace("    try{\n      const reply=await send(request);","      const reply=await send(request);")
    .replace("cancel=clearTimeout}={})","cancel=clearTimeout,onTerminal=()=>{}}={})")
    .replace("    worker.terminate();\n  }","    try { worker.terminate(); } finally { onTerminal(reason); }\n  }");
  check(candidate!==source&&candidate.includes("finally { onTerminal(reason); }")&&candidate.includes("try{\n    if(atomicPolicy"),'patch mismatch');
  const moduleUrl=URL.createObjectURL(new Blob([candidate],{type:'text/javascript'}));
  const {createViewportQueue,createWorkerTransport}=await import(moduleUrl);
  URL.revokeObjectURL(moduleUrl);
  const definition={id:'number',kind:'number',active:'boolean',left:'number',bottom:'number',right:'number',top:'number',xy:'number[]',roadName:'string?',speedLimit:'number?',reviewed:'boolean',connections:'number[]?'};
  const response=await fetch('/fixture');check(response.ok,'fixture');
  const rows=await response.json();check(rows.length===1024,'fixture length');
  const ids=rows.map(r=>r.id);check(new Set(ids).size===rows.length,'duplicate fixture ids');
  const oracle=new Map(rows.map(r=>[r.id,r]));
  const table=compileSnapshotBoundary(definition,{createArenas:()=>({index:new Arena(),list:new Arena()})});
  const old=table.build(rows);
  const encoder=new TextEncoder();
  async function digest(get,size){
    const payload=ids.map(id=>{
      const row=get(id);
      return JSON.stringify(row===undefined?null:Object.fromEntries(Object.keys(definition).map(k=>[k,row[k]])))+'\n';
    }).join('');
    const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(payload)));
    return {size,hash:Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('')};
  }
  const original=await digest(id=>oracle.get(id),oracle.size);
  equal(await digest(id=>table.get(old,id),table.size(old)),original,'owner initial');
  const oldWire=table.wire(old,{copy});
  check(oldWire.data.arenas.every(a=>copy===(a.copy instanceof Uint8Array)),'transport selection');
  let epoch,token,confirmed=-1,pool=[],invalidations=0,commits=0;
  const allPools=[];
  function invalidate(e,reason){
    if(epoch!==e)return;
    epoch=undefined;token=undefined;invalidations++;
    for(const lane of pool)lane.queue.close(reason);
  }
  function install(ownerRevision){
    const e={};epoch=e;token=undefined;confirmed=ownerRevision;
    pool=[];
    allPools.push(pool);
    for(let lane=0;lane<readers;lane++){
      const worker=new Worker(dir+'/schema-worker-browser-reader.mjs?isolated='+(isolated?1:0),{type:'module'});
      const channel=new MessageChannel(),started=new Map(),waiters=new Map(),events=[];
      let terminated=0;
      channel.port1.onmessage=({data})=>{
        started.set(data.step,data);
        waiters.get(data.step)?.(data);waiters.delete(data.step);
      };
      const endpoint={
        addEventListener:(...a)=>worker.addEventListener(...a),
        removeEventListener:(...a)=>worker.removeEventListener(...a),
        postMessage:m=>worker.postMessage(m),
        terminate(){terminated++;channel.port1.close();worker.terminate();}
      };
      const transport=createWorkerTransport(endpoint,{timeoutMs:20000,onTerminal:reason=>invalidate(e,reason)});
      const queue=createViewportQueue({...transport,atomicPolicy:'cancel',send:async m=>{
        const reply=await transport.send(m);events.push({step:m.step,revision:m.revision,flag:!!m.cancelFlag,cancelled:!!reply.cancelled});return reply;
      }});
      pool.push({queue,events,get terminated(){return terminated;},
        started:step=>started.has(step)?Promise.resolve(started.get(step)):new Promise(resolve=>waiters.set(step,resolve)),
        release:(step,fail=false)=>channel.port1.postMessage({step,fail})});
      worker.postMessage({init:true,ids,lane,definition,port:channel.port2},[channel.port2]);
    }
    return {e,lanes:pool};
  }
  const begin=(e,wireRevision)=>token={e,ownerRevision:confirmed,wireRevision,consumed:false};
  function commit(t,replies){
    if(!epoch||t!==token||t.e!==epoch||t.consumed||t.ownerRevision!==confirmed||replies.length!==readers||
      !replies.every((r,i)=>r.status==='applied'&&r.answer.lane===i&&r.answer.revision===t.wireRevision))return false;
    t.consumed=true;commits++;return true;
  }
  function verify(replies,status,rev,current,history){
    equal(replies.length,readers,'group length');
    for(const [i,r] of replies.entries()){
      equal([r.status,r.answer.lane,r.answer.revision],[status,i,rev],'reply identity');
      equal(r.answer.current,current,'current digest');equal(r.answer.history,history,'historical digest');
    }
  }
  try{
    const first=install(0),lanes=first.lanes;
    verify(await Promise.all(lanes.map(l=>l.queue.publish({revision:0,wire:oldWire}))),'published',0,original,original);
    // Start a dense-shaped request in every lane; allow just one to complete.
    const earlier=begin(first.e,0);
    const earlierJobs=lanes.map(l=>l.queue.viewport({revision:0,denseStrategy:'blockscan',holdQuery:true}));
    const starts=await Promise.all(lanes.map(l=>l.started(1)));
    for(const s of starts)equal([s.flag,s.isolated],[atomic,isolated],'worker capability');
    lanes[0].release(1);
    const completed=await earlierJobs[0];equal(completed.status,'applied','first completed lane');
    equal(completed.answer.current,original,'completed lane current');equal(completed.answer.history,original,'completed lane history');
    const newest=begin(first.e,0);
    const newestJobs=lanes.map(l=>l.queue.viewport({revision:0}));
    const obsolete=await Promise.all(earlierJobs);
    equal(obsolete.map(r=>r.status),['applied',...Array(readers-1).fill('superseded')],'mixed group');
    check(!commit(earlier,obsolete),'mixed group committed');
    for(const l of lanes.slice(1))l.release(1);
    const newestReplies=await Promise.all(newestJobs);
    verify(newestReplies,'applied',0,original,original);
    check(commit(newest,newestReplies)&&!commit(newest,newestReplies),'commit exactly once');
    const ackCount=lanes.flatMap(l=>l.events).filter(e=>e.step===1&&e.cancelled).length;
    equal(ackCount,atomic?readers-1:0,'cancel acknowledgements');

    // Fail a real browser worker while a superseded active query is held and a
    // newer request is queued. No timing-based assumptions about the scheduler.
    const failingToken=begin(first.e,0);
    const failingJobs=lanes.map(l=>l.queue.viewport({revision:0,denseStrategy:'blockscan',holdQuery:true}));
    await Promise.all(lanes.map(l=>l.started(3)));
    const queuedToken=begin(first.e,0);
    const queued=Promise.allSettled(lanes.map(l=>l.queue.viewport({revision:0})));
    equal((await Promise.all(failingJobs)).map(r=>r.status),Array(readers).fill('superseded'),'held jobs superseded');
    lanes[1].release(3,true);
    const rejected=await queued;
    check(rejected.every(r=>r.status==='rejected'&&/injected browser reader failure/.test(r.reason.message)),'queued jobs not rejected');
    equal(invalidations,1,'epoch invalidations');
    check(lanes.every(l=>l.terminated===1&&l.queue.pending===0),'old pool cleanup');
    check(!commit(failingToken,newestReplies)&&!commit(queuedToken,newestReplies),'failed epoch accepted');

    // Recover from a genuinely edited owner root, with the original retained.
    const row=rows[3],xy=row.xy.slice();xy[0]+=1;
    const editedRow={...row,xy,...bounds(xy),reviewed:!row.reviewed};
    const removed=rows[7].id;oracle.delete(removed);oracle.set(row.id,editedRow);
    const edited=table.edit(old,{remove:[removed],upsert:[[row.id,editedRow]]});
    const expected=await digest(id=>oracle.get(id),oracle.size);
    const newWire=table.wire(edited,{copy});
    const next=install(1);
    verify(await Promise.all(next.lanes.map(l=>l.queue.publish({revision:0,wire:newWire,historyWire:oldWire}))),'published',0,expected,original);
    const recovered=begin(next.e,0);
    const recoveredReplies=await Promise.all(next.lanes.map(l=>l.queue.viewport({revision:0})));
    verify(recoveredReplies,'applied',0,expected,original);
    check(!commit(newest,newestReplies)&&commit(recovered,recoveredReplies),'recovery fence');
    invalidate(first.e,Error('late old error'));equal(invalidations,1,'late error invalidation');
    equal(await digest(id=>table.get(old,id),table.size(old)),original,'owner historical');
    equal(await digest(id=>table.get(edited,id),table.size(edited)),expected,'owner latest');
    equal(commits,2,'commit count');
    return {readers,isolated,copy,atomic,rows:rows.length,ackCount,mixed:obsolete.map(r=>r.status),rejected:rejected.length,invalidations,commits,original,expected,oldTerminations:lanes.map(l=>l.terminated)};
  }finally{
    epoch=undefined;
    for(const lanes of allPools)for(const l of lanes)l.queue.close();
  }
}

await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const results=[];
let browser;
try{
  browser=await launcher.launch({headless:true});
  for(const readers of [4,8])for(const [isolated,copy] of [[true,false],[true,true],[false,true]]){
    const context=await browser.newContext();
    let timer;
    try{
      const page=await context.newPage();
      await page.goto(base+'/?isolated='+(isolated?1:0));
      const result=await Promise.race([page.evaluate(screen,{dir,readers,isolated,copy}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('scenario timeout')),90000);})]);
      results.push({engine,passed:true,...result});
    }catch(error){
      results.push({engine,readers,isolated,copy,passed:false,error:String(error?.stack??error)});
      process.exitCode=1;
    }finally{
      clearTimeout(timer);console.log(JSON.stringify(results.at(-1)));
      writeFileSync(output,JSON.stringify(results,null,2)+'\n');
      await context.close();
    }
  }
}finally{await browser?.close();await new Promise(r=>server.close(r));}
