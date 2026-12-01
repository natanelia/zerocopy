import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {bounds,equal,mixedMatches,validateMixed} from './lane-fixture.mjs';
import {verifyVisibleReplies} from './viewport-oracle.mjs';
// Exact completed reply masks from Chromium job 142547967167 round 0.
const masks={drain:[[255,255,255,127,255,255,255,255,255],[255,255,255,255,255,255,255,255,255],[255,255,255,255,255,255,255,255,255],[255,255,255,255,255,255,255,255,255],[255,255,255,151,255,255,255,255,255],[255,255,255,255,255,255,255,255,255],[255,255,255,0,4,255,255,255,255],[255,255,255,239,255,255,255,255,255],[255,0,0,0,4,4,4,198,255],[255,255,255,255,255,255,255,255,255],[255,0,0,0,0,76,204,204,255],[255,255,255,97,255,255,255,255,255],[255,0,64,0,0,72,72,72,255],[255,255,255,175,255,255,255,255,255],[255,0,0,0,2,206,206,238,255],[255,255,255,17,71,255,255,255,255]],cancel:[[255,255,255,255,255,255,255,255,255],[255,255,255,229,255,255,255,255,255],[255,255,255,207,255,255,255,255,255],[255,255,255,255,255,255,255,255,255],[255,255,255,66,255,255,255,255,255],[255,255,255,255,255,255,255,255,255],[255,255,255,0,253,255,255,255,255],[255,255,255,237,255,255,255,255,255],[0,182,255,190,239,255,255,255,255],[255,255,255,255,255,255,255,255,255],[0,239,255,255,255,255,255,255,255],[255,255,255,123,255,255,255,255,255],[0,255,255,255,255,255,255,255,255],[255,255,255,255,255,255,255,255,255],[0,255,255,197,255,255,255,255,255],[255,255,255,255,255,255,255,255,255]]};
const rows=JSON.parse(readFileSync('roads-100000.json','utf8'));
assert.equal(rows.length,100000);
const full={left:Infinity,bottom:Infinity,right:-Infinity,top:-Infinity};
for(const r of rows){full.left=Math.min(full.left,r.left);full.bottom=Math.min(full.bottom,r.bottom);full.right=Math.max(full.right,r.right);full.top=Math.max(full.top,r.top);}
const expectedFor=(rows,q)=>[...rows.values()].filter(r=>mixedMatches(r,q)).map(validateMixed).sort((a,b)=>a[0]-b[0]);
function old(records,get){for(const {m,reply} of records){const oracle=expectedFor(get(m.revision),m.query);equal(reply.visible,oracle,'all visible tuples');}return {queries:records.length,replies:records.length};}
const variants={old,grouped:verifyVisibleReplies};
const result=[];
for(const [arm,bursts] of Object.entries(masks)){
 const current=new Map(rows.map(r=>[r.id,r]));
 for(const [burst,ordinals] of bursts.entries()){
  const previous=new Map(current),patchId=5+burst*1024,oldRow=current.get(patchId),xy=oldRow.xy.slice();xy[0]+=2+burst;current.set(patchId,{...oldRow,xy,...bounds(xy)});
  const get=rev=>{assert(rev===burst||rev===burst+1);return rev===burst?previous:current;};
  const records=[],referenceByQuery=new Map();
  for(const [j,mask] of ordinals.entries())for(let w=0;w<8;w++)if(mask&(1<<w)){
   const anchor=rows[(burst*32000+j*127+5)%rows.length],x=anchor.xy[0],y=anchor.xy[1];
   const dense=burst>=8&&burst%2===0&&j===0;
   const q=dense?{...full,kind:(anchor.kind+w)%4,reviewedOnly:false,minimumSpeed:0}:{left:x-200,right:x+200,bottom:y-200,top:y+200,kind:(anchor.kind+w)%4,reviewedOnly:false,minimumSpeed:0};
   const revision=j<3?burst:burst+1,key=JSON.stringify([revision,q]);
   if(!referenceByQuery.has(key))referenceByQuery.set(key,expectedFor(get(revision),q));
   records.push({m:{revision,query:q},reply:{visible:structuredClone(referenceByQuery.get(key))}});
  }
  const counts={replies:records.length,unique:referenceByQuery.size};
  for(let pair=-1;pair<4;pair++){
   const row={arm,burst,kind:burst<8?'isolated-sparse':burst%2===0?'obsolete-dense':'post-dense-sparse',pair,...counts};
   const order=(pair+burst+(arm==='cancel'?1:0))%2===0?['old','grouped']:['grouped','old'];
   for(const v of order){const t=performance.now();const out=variants[v](records,get);row[v]=performance.now()-t;assert.equal(out.replies,counts.replies);assert.equal(out.queries,v==='old'?counts.replies:counts.unique);}
   result.push(row);
  }
  console.log(arm,burst,counts, result.at(-1).old.toFixed(1),result.at(-1).grouped.toFixed(1));
  writeFileSync('replay-results.json',JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,source:'46620299542/142547967167 round 0 drain and cancel, noncancelled masks',trials:result},null,2));
 }
}
