import {SharedBaseViewportIndex} from './shared-viewport-grid.mjs';

export function adaptiveQueryFilters(query,readerIndex,enabled){
  if(!query||!Number.isSafeInteger(readerIndex)||readerIndex<0||typeof enabled!=='boolean')throw new TypeError('invalid adaptive query filters');
  return {...query,reviewedOnly:enabled&&(readerIndex===1||readerIndex===3),minimumSpeed:enabled&&readerIndex>=2?40:0};
}

export function adaptiveThresholdForRows(rowCount){
  if(!Number.isSafeInteger(rowCount)||rowCount<1)throw new RangeError('invalid row count');
  return Math.max(256,Math.ceil(rowCount*0.02));
}

function validateEstimateInput(index,query,limit){
  if(!(index instanceof SharedBaseViewportIndex))throw new TypeError('expected shared base viewport index');
  if(!query||!Number.isSafeInteger(query.kind))throw new TypeError('invalid query kind');
  if(!Number.isSafeInteger(limit)||limit<1)throw new RangeError('invalid estimate limit');
}

// Conservative upper bound: a base row that matches the query must either be
// in an overlapping grid cell or in the overflow set. The per-kind histogram
// tightens broad queries; active overlay rows are added without assuming that
// edits preserve their original kind. Shadowed/deleted base rows are allowed
// to overcount. No row payloads are decoded and no candidate IDs are allocated.
function estimateWithKeys(index,query,limit,keys){
  const base=index.base,overlayCount=index.rows.size;
  if(overlayCount>=limit)return {count:limit,capped:true};
  const counts=base.kindCounts;
  const kindCount=Array.isArray(counts)&&query.kind>=0&&query.kind<counts.length
    ?counts[query.kind]:base.activeCount;
  const maxBase=Math.min(kindCount,limit-overlayCount);
  if(maxBase===0)return {count:overlayCount,capped:overlayCount>=limit};
  let baseBound;
  if(keys===null)baseBound=maxBase;
  else{
    let memberships=base.overflow.length;
    if(memberships<maxBase){
      for(const key of keys){
        const separator=key.indexOf(':');
        const x=Number(key.slice(0,separator)),y=Number(key.slice(separator+1));
        if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y))throw new Error('invalid grid cell key');
        const slot=index.cellSlot(x,y);
        if(slot!==-1)memberships+=base.offsets[slot+1]-base.offsets[slot];
        if(memberships>=maxBase)break;
      }
    }
    baseBound=Math.min(maxBase,memberships);
  }
  const total=baseBound+overlayCount;
  return {count:Math.min(total,limit),capped:total>=limit};
}

export function estimateCandidateUpperBound(index,query,limit=Number.MAX_SAFE_INTEGER){
  validateEstimateInput(index,query,limit);
  return estimateWithKeys(index,query,limit,index.keys(query));
}

export function chooseAdaptiveQueryRoute(index,query,threshold=8192){
  if(!Number.isSafeInteger(threshold)||threshold<1)throw new RangeError('invalid adaptive threshold');
  validateEstimateInput(index,query,threshold);
  const keys=index.keys(query);
  const estimate=estimateWithKeys(index,query,threshold,keys);
  const cellEnumerationCapped=keys===null;
  return {
    ...estimate,
    threshold,
    cellEnumerationCapped,
    selectedStrategy:cellEnumerationCapped||estimate.count>=threshold?'blockscan':'noinsert',
  };
}
