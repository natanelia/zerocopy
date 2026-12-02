// Private proof-only dense result codec. Owns its numeric buffer; no shared
// storage or geometry view is transferred. Both arms return the same tuples
// to the application, and packing and unpacking are charged to the query.
const NUMERIC_WIDTH=8,METADATA_WIDTH=4;
export function packValidationRows(rows){
  const numbers=new Float64Array(rows.length*NUMERIC_WIDTH);
  const metadata=new Array(rows.length*METADATA_WIDTH);
  for(let i=0;i<rows.length;i++){
    const row=rows[i],n=i*NUMERIC_WIDTH,m=i*METADATA_WIDTH;
    numbers[n]=row[0];numbers[n+1]=row[1];numbers[n+2]=row[2];numbers[n+3]=row[3]?1:0;
    numbers[n+4]=row[4];numbers[n+5]=row[5];numbers[n+6]=row[6];numbers[n+7]=row[7];
    metadata[m]=row[8];metadata[m+1]=row[9];metadata[m+2]=row[10];metadata[m+3]=row[11];
  }
  return {numbers,metadata};
}
export function unpackValidationRows(wire){
  const {numbers,metadata}=wire;
  if(!(numbers instanceof Float64Array)||!Array.isArray(metadata)||
     numbers.length%NUMERIC_WIDTH!==0||metadata.length!==numbers.length/NUMERIC_WIDTH*METADATA_WIDTH)
    throw Error('invalid validation wire shape');
  const rows=new Array(numbers.length/NUMERIC_WIDTH);
  for(let i=0;i<rows.length;i++){
    const n=i*NUMERIC_WIDTH,m=i*METADATA_WIDTH,valid=numbers[n+3];
    if(valid!==0&&valid!==1)throw Error('invalid validation flag');
    rows[i]=[numbers[n],numbers[n+1],numbers[n+2],valid===1,numbers[n+4],numbers[n+5],numbers[n+6],numbers[n+7],
      metadata[m],metadata[m+1],metadata[m+2],metadata[m+3]];
  }
  return rows;
}
