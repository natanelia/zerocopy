import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,sep} from 'node:path';
import {cpus} from 'node:os';
import {chromium,firefox} from 'playwright';
import {startTreeSampler} from './process-memory.mjs';
const [output='dynamic-results.json',engine='chromium',size='4096',roundsArg='5',revisionsArg='96',retentionArg='2',pattern='spread']=process.argv.slice(2),n=Number(size),rounds=Number(roundsArg),revisions=Number(revisionsArg),retention=Number(retentionArg);
const launcher={chromium,firefox}[engine];assert(launcher);
const root=resolve('.'),dir='/proofs/persistent-columnar-table-20261127';
const server=createServer((req,res)=>{
  res.setHeader('Cross-Origin-Opener-Policy','same-origin');res.setHeader('Cross-Origin-Embedder-Policy','require-corp');res.setHeader('Cache-Control','no-store');
  try{
    const path=new URL(req.url,'http://127.0.0.1').pathname;
    if(path==='/'){res.setHeader('Content-Type','text/html');return res.end('<!doctype html><title>Dynamic lane storage proof</title>');}
    if(!path.startsWith(dir+'/')&&!path.startsWith('/dist/'))return res.writeHead(404).end();
    const file=resolve(root,'.'+path);if(!file.startsWith(root+sep)||!/\.(?:mjs|js)$/.test(file))return res.writeHead(404).end();
    res.setHeader('Content-Type','text/javascript');res.end(readFileSync(file));
  }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port,report={engine,n,rounds,revisions,retention,pattern,cpu:cpus()[0]?.model,rows:[]};
const profile=process.argv[9]==='mixed-profile';
const columnBulk=process.argv[9]==='mixed-column-bulk';
const directRow=process.argv[9]==='mixed-direct-row';
const rangeRepack=process.argv[9]==='mixed-range-repack';
const shardRepack=process.argv[9]==='mixed-shard-repack';
const slotReuse=process.argv[9]==='mixed-slot-reuse';
const occupancy=process.argv[9]==='mixed-occupancy';
const adaptiveMaintenance=process.argv[9]==='mixed-adaptive-maintenance';
const lightChurn=process.argv[9]==='mixed-light-churn';
const overlapMaintenance=process.argv[9]==='mixed-overlap-maintenance';
const pairedMaintenance=process.argv[9]==='mixed-paired-maintenance';
const finalComparison=process.argv[9]==='mixed-schema-json-comparison';
const parallelRepack=process.argv[9]==='mixed-parallel-writer';
const transferRepack=process.argv[9]==='mixed-writer-transfer';
const writerRepack=process.argv[9]==='mixed-writer-repack';
const quietRepack=process.argv[9]==='mixed-quiet-repack';
const compactChurn=process.argv[9]==='mixed-compact-churn';
const longChurn=occupancy||slotReuse||adaptiveMaintenance||lightChurn||overlapMaintenance||pairedMaintenance||finalComparison||parallelRepack||transferRepack||writerRepack||quietRepack||shardRepack||rangeRepack||compactChurn||process.argv[9]==='mixed-long-churn';
const maximumBytes=longChurn?512*1024*1024:undefined;
if(longChurn)report.maximumBytes=maximumBytes;
const scale=longChurn||profile||columnBulk||directRow||process.argv[9]==='mixed-scale';
const modes=occupancy?['schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-parallel-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-parallel-occupancy32-repack48','json-mixed-direct-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-parallel-control-repack48']:slotReuse?['schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-parallel-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-parallel-slotreuse-repack48','json-mixed-direct-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-parallel-control-repack48']:adaptiveMaintenance?['schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-parallel-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-parallel-adaptive-repack48','json-mixed-direct-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-parallel-control-repack48']:lightChurn?['schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-parallel-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-parallel-no-maintenance-repack48','json-mixed-direct-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-parallel-control-repack48']:overlapMaintenance?['schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-parallel-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-parallel-paired-maintenance-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-parallel-paired-maintenance-deferred-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-parallel-paired-maintenance-control-repack48']:pairedMaintenance?['schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-parallel-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-parallel-paired-maintenance-repack48','json-mixed-direct-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-parallel-control-repack48']:finalComparison?['json-mixed-direct-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-parallel-repack48','json-mixed-direct-control-repack48']:parallelRepack?['schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-parallel-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-control-repack48']:transferRepack?['schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-reuse-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-transfer-views-control-repack48']:writerRepack?['schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-control-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-writer-control-repack48']:quietRepack?['schema-mixed-packed-column-bulk-range-shard-stagger-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-quiet-eight-control-repack48']:shardRepack?['schema-mixed-packed-column-bulk-range-repack48','schema-mixed-packed-column-bulk-range-shard-sync-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-repack48','schema-mixed-packed-column-bulk-range-shard-stagger-control-repack48']:rangeRepack?['schema-mixed-packed-column-bulk-repack48','schema-mixed-packed-column-bulk-control-repack48','schema-mixed-packed-column-bulk-range-repack48','schema-mixed-packed-column-bulk-range-control-repack48']:compactChurn?['json-mixed-direct','json-mixed-direct-repack48','schema-mixed-packed-column-bulk','schema-mixed-packed-column-bulk-repack48']:longChurn?['json-mixed-direct','json-mixed-control','schema-mixed-packed-column-bulk','schema-mixed-packed-column-bulk-control']:directRow?['schema-mixed-packed-column-bulk','schema-mixed-packed-column-bulk-control','schema-mixed-packed-column-bulk-direct-row','schema-mixed-packed-column-bulk-direct-row-control']:columnBulk?['schema-mixed-packed-bulk','schema-mixed-packed-bulk-control','schema-mixed-packed-column-bulk','schema-mixed-packed-column-bulk-control']:profile?['schema-mixed-packed-bulk','schema-mixed-packed-bulk-control','schema-mixed-packed-bulk-profile','schema-mixed-packed-bulk-profile-control']:scale?['json-mixed-direct','json-mixed-control','schema-mixed-packed-bulk','schema-mixed-packed-bulk-control']:process.argv[9]==='mixed'?['json-mixed-direct','json-mixed-control','schema-mixed-packed','schema-mixed-packed-control','schema-mixed-packed-bulk','schema-mixed-packed-bulk-control']:['json-direct','append','append-predicate','schema-append','schema-append-control','schema-packed'];
try{
  for(let round=-1;round<rounds;round++){
    const offset=(round+1)%modes.length;
    const order=scale?([-1,0,1,2,3].includes(round)?(round<0?[0,1,2,3]:[[0,1,2,3],[3,2,1,0],[2,3,0,1],[1,0,3,2]][round]).map(i=>modes[i]):null):[...modes.slice(offset),...modes.slice(0,offset)];
    if(!order)throw Error('scale proof requires exactly four measured rounds');
    if(!scale&&round%2===1)order.reverse();
    for(const mode of order){
      const browser=await launcher.launch({headless:true});
      let stopSampler=longChurn?startTreeSampler():null;
      try{
        report.version=browser.version();
        const page=await browser.newPage();await page.goto(url);
        const result=await page.evaluate(async({dir,mode,n,revisions,retention,pattern,maximumBytes})=>(await import(dir+'/dynamic-page.mjs')).run(mode,n,revisions,retention,pattern,maximumBytes),{dir,mode,n,revisions,retention,pattern,maximumBytes});
        assert(result.verified);
        if(lightChurn){
          assert(pattern.endsWith('-light'));
          assert.equal(result.events.reduce((s,e)=>s+e.removed,0),Math.floor(revisions/4)*Math.max(1,Math.floor(n/100)));
          assert.equal(result.compactions,mode.startsWith('json')?Math.floor(revisions/48):mode.includes('-no-maintenance-')?0:Math.floor(revisions/6));
          assert.equal(result.expiredVerified,3);
        }
        if(slotReuse||occupancy){
          assert.equal(result.events.reduce((sum,e)=>sum+e.removed,0),Math.floor(revisions/4)*Math.max(1,Math.floor(n/10)));
          assert.equal(result.expiredVerified,3);
          assert.equal(result.compactions,mode.startsWith('json')?Math.floor(revisions/48):Math.floor(revisions/6));
        }
        if(adaptiveMaintenance){
          const divisor=pattern.endsWith('-light')?100:10;
          assert.equal(result.events.reduce((s,e)=>s+e.removed,0),Math.floor(revisions/4)*Math.max(1,Math.floor(n/divisor)));
          assert.equal(result.expiredVerified,3);
          if(mode.includes('-adaptive-')){
            assert(result.compactedShards>=result.compactions&&result.compactedShards<=2*result.compactions);
          }else assert.equal(result.compactions,mode.startsWith('json')?Math.floor(revisions/48):Math.floor(revisions/6));
        }
        result.round=round;
        if(stopSampler){result.processMemory=await stopSampler();stopSampler=null;}
        report.rows.push(result);writeFileSync(output,JSON.stringify(report));
        const {events,digests,attribution,processMemory,...summary}=result;
        if(processMemory){const {samples,...memorySummary}=processMemory;summary.processMemory=memorySummary;}
        if(attribution){
          const stages=['validateLookupMs','sizePayloadMs','planMs','applyColumnsMs','indexMs'];
          const sum=(a,f)=>a.reduce((n,x)=>n+f(x),0);
          const aggregate=group=>({stages:Object.fromEntries(stages.map(k=>[k,sum(group,e=>e.edit[k])])),columns:Object.fromEntries(Object.keys(group[0].edit.columns).map(k=>[k,{ms:sum(group,e=>e.edit.columns[k].ms),patch:sum(group,e=>e.edit.columns[k].patch),append:sum(group,e=>e.edit.columns[k].append)}])),points:{lookupMs:sum(group,e=>sum(e.points,x=>x.lookupMs)),materializeMs:sum(group,e=>sum(e.points,x=>x.materializeMs)),count:sum(group,e=>sum(e.points,x=>x.count)),hits:sum(group,e=>sum(e.points,x=>x.hits))}});
          summary.attribution={bulk:aggregate(attribution.bulk),sparse:aggregate(attribution.sparse)};
        }
        console.log(JSON.stringify(summary));await page.close();
      }catch(error){
        const failure={mode,round,error:String(error),stack:error?.stack};
        if(stopSampler){failure.processMemory=await stopSampler();stopSampler=null;}
        report.failure=failure;writeFileSync(output,JSON.stringify(report));
        console.error(JSON.stringify({mode,round,error:failure.error}));throw error;
      }finally{if(stopSampler)await stopSampler();await browser.close();}
    }
  }
}finally{server.close();}
