// Allocation attribution, not a latency benchmark. Single dedicated owner.
import assert from 'node:assert/strict';
import {configureMemory,resetMap,resetSharedList} from '../../dist/shared.js';
import {compileSchema} from './schema-runtime.mjs';
import {mixedLane,mixedMetadata,bounds,key} from './lane-fixture.mjs';
const n=Number(process.argv[2]??12500),reuse=process.argv[3]==='reuse';
if(!Number.isSafeInteger(n)||n<1000||n>100000||!['append','reuse'].includes(process.argv[3]))throw Error('invalid args');
configureMemory({maximumBytes:512*1024*1024});
resetMap();resetSharedList();
const definition={id:'number',kind:'number',active:'boolean',left:'number',bottom:'number',right:'number',top:'number',xy:'number[]',roadName:'string?',speedLimit:'number?',reviewed:'boolean',connections:'number[]?'};
const labels=Object.fromEntries(Object.keys(definition).map((f,i)=>['f'+i,f]));
const label=root=>root==='index'||root==='occupied'?root:(labels[root.match(/^f\d+/)?.[0]]??root)+root.replace(/^f\d+/,'');
let events=[];
const t=compileSchema(definition,key,{onAllocation:event=>events.push({...event,field:label(event.root)})});
const initial=Array.from({length:n},(_,i)=>mixedLane(i)),ids=initial.map(r=>r.id),rows=new Map(initial.map(r=>[r.id,r]));
let owner=t.buildPacked(initial),nextId=n;
const used=o=>t.arenaUsage(o).reduce((s,a)=>s+a.used,0);
const initialUsed=used(owner),held=[{owner,rows:new Map(rows)}],reports=[];
for(let rev=1;rev<=24;rev++){
  const bulk=rev%4===0,count=bulk?Math.floor(n/10):rev%6===0?25:1,remove=[],upsert=[];
  for(let j=0;j<count;j++){
    const slot=((Math.imul(rev,8191)>>>0)+Math.floor(j*n/count))%n,id=ids[slot],old=rows.get(id);
    if(bulk){
      const fresh=mixedLane(nextId++),dx=old.left-fresh.left,dy=old.bottom-fresh.bottom;
      const xy=fresh.xy.map((v,k)=>v+(k%2?dy:dx)),row={...fresh,xy,...bounds(xy)};
      remove.push(id);upsert.push([row.id,row]);ids[slot]=row.id;
    }else{
      const xy=old.xy.slice();
      if(rev%3===0)xy.splice(2,0,(xy[0]+xy[2])/2,(xy[1]+xy[3])/2);
      else if(rev%3===1&&xy.length>8)xy.splice(2,2);
      else xy[(j%(xy.length/2))*2]+=rev%2?2:-1;
      upsert.push([id,{...old,xy,...bounds(xy),...(rev%5===0?mixedMetadata(id,rev):{})}]);
    }
  }
  const before=used(owner);assert.equal(used(owner),before,'observation must not allocate');
  events=[];owner=t.edit(owner,{remove,upsert},true,undefined,true,reuse);
  const after=used(owner),attributed=events.reduce((s,e)=>s+e.bytes,0);
  assert.equal(after-before,attributed,'unattributed bytes at revision '+rev);
  for(const id of remove){rows.delete(id);assert.equal(t.get(owner,id),undefined);}
  for(const [id,row] of upsert){rows.set(id,row);assert.deepEqual(t.get(owner,id),row);}
  reports.push({rev,bulk,count,before,after,attributed,slots:t.slotCount(owner),events});
  if(rev===12)held.push({owner,rows:new Map(rows)});
}
held.push({owner,rows:new Map(rows)});
for(const h of held){assert.equal(t.size(h.owner),h.rows.size);for(const [id,row] of h.rows)assert.deepEqual(t.get(h.owner,id),row);}
const totals={};for(const report of reports)for(const e of report.events){const k=(report.bulk?'bulk':'sparse')+'/'+e.field+'/'+e.op;totals[k]=(totals[k]??0)+e.bytes;}
console.log(JSON.stringify({n,reuse,initialUsed,finalUsed:used(owner),slots:t.slotCount(owner),totals,reports,verified:true}));
