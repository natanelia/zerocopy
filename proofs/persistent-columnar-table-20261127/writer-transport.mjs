// Experimental transport for the mixed lane proof, not a public wire format.
// Transfer only freshly allocated buffers, never a shared arena or caller data.
// Labels are cloned as a flat array of strings/null; numeric data are contiguous.
const stride=12;
export function packRows(rows){
  let xyCount=0,connectionCount=0;
  for(const r of rows){xyCount+=r.xy.length;connectionCount+=r.connections?.length??0;}
  const fixed=new Float64Array(rows.length*stride),xy=new Float64Array(xyCount),connections=new Float64Array(connectionCount),labels=new Array(rows.length);
  let x=0,c=0;
  for(let i=0;i<rows.length;i++){
    const r=rows[i],j=i*stride;
    fixed[j]=r.id;fixed[j+1]=r.kind;fixed[j+2]=r.active?1:0;
    fixed[j+3]=r.left;fixed[j+4]=r.bottom;fixed[j+5]=r.right;fixed[j+6]=r.top;
    fixed[j+7]=r.reviewed?1:0;fixed[j+8]=r.speedLimit===null?0:1;fixed[j+9]=r.speedLimit??0;
    fixed[j+10]=r.xy.length;fixed[j+11]=r.connections===null?-1:r.connections.length;
    xy.set(r.xy,x);x+=r.xy.length;
    if(r.connections!==null){connections.set(r.connections,c);c+=r.connections.length;}
    labels[i]=r.roadName;
  }
  return {fixed,xy,connections,labels};
}
export function unpackRows({fixed,xy,connections,labels},views=false){
  // Optional proof-only views: the receiver owns the transferred command buffers.
  // The schema consumes them synchronously and copies values into persistent columns.
  const range=(a,start,count)=>{const slice=a.subarray(start,start+count);return views?slice:Array.from(slice);};
  if(fixed.length!==labels.length*stride)throw Error('row transport count mismatch');
  const rows=new Array(labels.length);let x=0,c=0;
  for(let i=0;i<rows.length;i++){
    const j=i*stride,n=fixed[j+10],k=fixed[j+11];
    if(!Number.isSafeInteger(n)||n<0||x+n>xy.length||!Number.isSafeInteger(k)||k< -1||c+Math.max(0,k)>connections.length)throw Error('row transport range mismatch');
    rows[i]={id:fixed[j],kind:fixed[j+1],active:fixed[j+2]===1,left:fixed[j+3],bottom:fixed[j+4],right:fixed[j+5],top:fixed[j+6],xy:range(xy,x,n),roadName:labels[i],speedLimit:fixed[j+8]===0?null:fixed[j+9],reviewed:fixed[j+7]===1,connections:k<0?null:range(connections,c,k)};
    x+=n;c+=Math.max(0,k);
  }
  if(x!==xy.length||c!==connections.length)throw Error('trailing row transport data');
  return rows;
}
export const rowTransfers=p=>[p.fixed.buffer,p.xy.buffer,p.connections.buffer];
export function packBatch(b){
  // Keys are independently transported, even though this fixture keys by id.
  const keys=new Float64Array(b.upsert.length),rows=new Array(b.upsert.length);
  for(let i=0;i<rows.length;i++){keys[i]=b.upsert[i][0];rows[i]=b.upsert[i][1];}
  return {remove:Float64Array.from(b.remove),keys,rows:packRows(rows),nextId:b.nextId};
}
export function unpackBatch(b,views=false){
  const rows=unpackRows(b.rows,views);if(rows.length!==b.keys.length)throw Error('key transport count mismatch');
  return {remove:Array.from(b.remove),upsert:rows.map((r,i)=>[b.keys[i],r]),nextId:b.nextId};
}
export const batchTransfers=b=>[...rowTransfers(b.rows),b.remove.buffer,b.keys.buffer];
