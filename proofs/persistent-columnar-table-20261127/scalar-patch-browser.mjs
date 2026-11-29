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
const modes=['schema','patch','json','schema-control'];
const orders=[modes,[...modes].reverse(),[modes[1],modes[3],modes[0],modes[2]],[modes[2],modes[0],modes[3],modes[1]]];
try{
  for(let round=-1;round<4;round++)for(const arm of round<0?modes:orders[round]){
    const browser=await launcher.launch({headless:true});let stopSampler=startTreeSampler();
    try{
      report.version=browser.version();
      const page=await browser.newPage();await page.goto(url);
      const result=await page.evaluate(async({dir,arm,n})=>(await import(dir+'/scalar-patch-page.mjs')).run(arm,n),{dir,arm,n});
      assert.equal(result.verified,true);assert.equal(result.verifiedSnapshots,12);assert.equal(result.events.length,24);
      result.round=round;result.processMemory=await stopSampler();stopSampler=null;
      report.rows.push(result);writeFileSync(output,JSON.stringify(report,null,2));
      const {processMemory,...summary}=result;console.log(JSON.stringify(summary));await page.close();
    }catch(e){report.failure={round,arm,error:String(e),stack:e.stack};writeFileSync(output,JSON.stringify(report,null,2));throw e;}
    finally{if(stopSampler)await stopSampler();await browser.close();}
  }
}finally{server.close();}
