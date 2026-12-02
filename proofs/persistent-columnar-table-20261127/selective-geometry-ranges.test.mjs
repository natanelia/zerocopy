import test from 'node:test';
import assert from 'node:assert/strict';
import {compileSnapshotBoundary} from './schema-snapshot-boundary.mjs';
import {bounds,mixedMatches,validateMixed} from './lane-fixture.mjs';

const definition={id:'number',kind:'number',active:'boolean',left:'number',bottom:'number',right:'number',top:'number',xy:'number[]',roadName:'string?',speedLimit:'number?',reviewed:'boolean',connections:'number[]?'};
const numeric=['id','kind','left','bottom','right','top'],scalars=['active','reviewed','speedLimit','roadName','connections'];
function row(id){
  let xy;
  if(id===0)xy=Array.from({length:10002},(_,i)=>i%2===0?i/2:Math.sin(i/2));
  else {const x=id*20,y=id*7;xy=[x,y,x+2,y+3];}
  return {id,kind:id%4,active:true,...bounds(xy),xy,roadName:id%7===0?null:'road-'+id,speedLimit:id%5===0?null:40,reviewed:id%3===0,connections:id%13===0?null:[id+1]};
}
const rows=Array.from({length:2050},(_,i)=>row(i));
const extent={left:-1e9,bottom:-1e9,right:1e9,top:1e9,reviewedOnly:false,minimumSpeed:0};
const queries=[
  {...extent,kind:0},
  {left:100,bottom:35,right:102,top:38,kind:1,reviewedOnly:false,minimumSpeed:0},
  {...extent,kind:3,reviewedOnly:true,minimumSpeed:30},
  {...extent,kind:99},
];
function scan(handle,mode,q){
  const t=compileSnapshotBoundary(definition,{denseBuild:true,packedFlags:true});
  const blocks=t.numericBlocks(numeric,'xy',scalars,{geometryMode:mode,exactThreshold:0.125,windowSize:8192});
  const profile={};
  const visible=blocks(handle,({n,reader,occupancyWord})=>{
    const out=[];
    let word=0,wordIndex=-1;
    function consume(j,reviewed,speed,v){
      const xy=reader.arrayAt(j);
      let left=Infinity,bottom=Infinity,right=-Infinity,top=-Infinity,zero=0;
      for(let k=0;k<xy.length;k+=2){
        const x=xy[k],y=xy[k+1];left=Math.min(left,x);bottom=Math.min(bottom,y);
        right=Math.max(right,x);top=Math.max(top,y);
        if(k&&x===xy[k-2]&&y===xy[k-1])zero++;
      }
      const valid=Number.isFinite(left)&&Number.isFinite(bottom)&&Number.isFinite(right)&&Number.isFinite(top)&&
        xy.length>=4&&xy.length%2===0&&left===v.left[j]&&right===v.right[j]&&bottom===v.bottom[j]&&top===v.top[j];
      out.push([v.id[j],xy.length/2,zero,valid,left,bottom,right,top,reader.scalar('roadName',j),speed,reviewed,reader.scalar('connections',j)]);
      profile.candidateRows++;
    }
    for(let start=0;start<n;start+=reader.blockSize){
      const end=Math.min(n,start+reader.blockSize),v=reader.load(start,end);
      const hits=[];
      for(let j=0;j<end-start;j++){
        const w=Math.floor((start+j)/32);
        if(w!==wordIndex){word=occupancyWord(w);wordIndex=w;}
        if(!(word&(1<<((start+j)%32)))||v.kind[j]!==q.kind||
           !(v.left[j]<=q.right&&v.right[j]>=q.left&&v.bottom[j]<=q.top&&v.top[j]>=q.bottom)||
           !reader.scalar('active',j))continue;
        const reviewed=reader.scalar('reviewed',j);
        if(q.reviewedOnly&&reviewed!==true)continue;
        const speed=reader.scalar('speedLimit',j);
        if(q.minimumSpeed&&(speed===null||!(speed>=q.minimumSpeed)))continue;
        hits.push([j,reviewed,speed]);
        if(mode!=='adaptive')consume(j,reviewed,speed,v);
      }
      if(mode==='adaptive'){
        reader.prepareGeometry(hits.length);
        for(const [j,reviewed,speed] of hits)consume(j,reviewed,speed,v);
      }
    }
    return out.sort((a,b)=>a[0]-b[0]);
  },profile);
  return {visible,profile};
}
const expected=(source,q)=>source.filter(r=>mixedMatches(r,q)).map(validateMixed).sort((a,b)=>a[0]-b[0]);

test('window, exact and adaptive geometry copies preserve full query results across retained roots',async()=>{
  const moved={...rows[5],xy:[100,35,104,39],...bounds([100,35,104,39])};
  const added=row(2050);
  for(const mode of ['window','exact','adaptive']){
    const t=compileSnapshotBoundary(definition,{denseBuild:true,packedFlags:true});
    const old=t.build(rows);
    const next=t.edit(old,{remove:[9],upsert:[[5,moved],[2050,added]]});
    const attached=await t.attach(structuredClone(t.wire(next)),old);
    const fork=t.edit(old,{remove:[],upsert:[[6,{...rows[6],reviewed:!rows[6].reviewed}]]});
    const sources=[
      {handle:old,source:rows},
      {handle:next,source:rows.filter(r=>r.id!==9).map(r=>r.id===5?moved:r).concat(added)},
      {handle:attached,source:rows.filter(r=>r.id!==9).map(r=>r.id===5?moved:r).concat(added)},
      {handle:fork,source:rows.map(r=>r.id===6?{...r,reviewed:!r.reviewed}:r)},
    ];
    for(const {handle,source} of sources)for(const q of queries){
      const {visible,profile}=scan(handle,mode,q);
      assert.deepEqual(visible,expected(source,q));
      assert.equal(profile.geometryMode,mode);
      assert.equal(profile.candidateRows,visible.length);
      assert(profile.geometryValuesCopied>=profile.geometryValuesUsed);
      assert(profile.scratchBytes>=8192*8);
      if(mode==='exact')assert.equal(profile.geometryValuesCopied,profile.geometryValuesUsed);
    }
    assert.deepEqual(t.get(old,5),rows[5]);
    assert.deepEqual(t.get(old,9),rows[9]);
    assert.equal(t.get(old,2050),undefined);
  }
});

test('adaptive selection uses exact copies for sparse blocks and windows for dense blocks',()=>{
  const t=compileSnapshotBoundary(definition,{denseBuild:true,packedFlags:true});
  const root=t.build(rows);
  const sparse=scan(root,'adaptive',queries[1]).profile;
  const dense=scan(root,'adaptive',queries[0]).profile;
  assert(sparse.adaptiveExactBlocks>0);
  assert.equal(sparse.adaptiveWindowBlocks,0);
  assert(dense.adaptiveWindowBlocks>0);
  assert(sparse.exactGeometryCopies>0);
  assert(dense.windowGeometryCopies>0);
  assert(dense.geometryValuesCopied>dense.geometryValuesUsed);
  assert.equal(sparse.geometryValuesCopied,sparse.geometryValuesUsed);
});

test('reader rejects unsupported geometry policies and thresholds',()=>{
  const t=compileSnapshotBoundary(definition,{denseBuild:true,packedFlags:true});
  assert.throws(()=>t.numericBlocks(numeric,'xy',scalars,{geometryMode:'unknown'}),/invalid block reader/);
  assert.throws(()=>t.numericBlocks(numeric,'xy',scalars,{exactThreshold:0}),/invalid block reader/);
  assert.throws(()=>t.numericBlocks(numeric,'xy',scalars,{exactThreshold:1.1}),/invalid block reader/);
});
