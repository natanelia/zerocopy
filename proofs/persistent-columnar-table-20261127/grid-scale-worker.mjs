import {attach,get,scan,scanMixedBlocks,size,pointMetadata,spatialRows} from './schema-lane-runtime.mjs';
import {ViewportIndex,spatialFields,hydrateSpatialSeed} from './editor-viewport-index.mjs';
import {SharedBaseViewportIndex} from './shared-viewport-grid.mjs';
import {digest,mixedMatches,validateMixed} from './lane-fixture.mjs';
import {packValidationRows} from './validation-result-wire.mjs';
import {chooseAdaptiveQueryRoute,adaptiveThresholdForRows} from './adaptive-query-route.mjs';
let current,revision=-1,request=-1;
const held=new Map();
let index;
self.onmessage=async ({data:m})=>{
  const start=performance.now();
  try{
    if(m.verify){
      const digests=[];
      for(const {step,ids,missing} of m.history){
        const s=held.get(step);
        if(!s||size(m.mode,s)!==ids.length)throw Error('retained size');
        for(const id of missing)if(get(m.mode,s,id)!==undefined)throw Error('deleted identity resurrected');
        digests.push([step,await digest(ids.length,i=>get(m.mode,s,ids[i]))]);
      }
      // Final editor state restores the original logical content. Compare the
      // entire current index projection with the stored snapshot outside timing.
      let indexedCount=0;
      for(const row of spatialRows(m.mode,current)){
        const stored=index.rowFor(row.id);
        if(!row.active){if(stored)throw Error('inactive index row');continue;}
        indexedCount++;
        if(!stored||spatialFields.some(f=>stored[f]!==row[f]))throw Error('index row mismatch '+row.id);
      }
      if(indexedCount!==index.rowCount)throw Error('index row count');
      self.postMessage({digests});return;
    }
    if(m.step!==request+1)throw Error('request sequence');
    const a=performance.now(),attachProfile=m.wire&&m.diagnostic?{}:null;
    if(m.wire){
      if(m.revision!==revision+1)throw Error('publication sequence');
      current=await attach(m.mode,m.wire,current,attachProfile);revision=m.revision;
    }else if(!current||revision!==m.revision)throw Error('stale reader');
    const attached=performance.now();
    if(m.indexed){
      if(!index){
        if(m.sharedGrid!==undefined){
          if(m.revision!==0||m.spatialSeed!==undefined)throw Error('shared grid revision');
          index=new SharedBaseViewportIndex(m.sharedGrid,size(m.mode,current),m.indexCell??64);
        }else{
        index=new ViewportIndex(m.indexCell??64);
        if(m.spatialSeed!==undefined){
          if(m.revision!==0)throw Error('seed revision');
          hydrateSpatialSeed(index,m.spatialSeed,size(m.mode,current));
        }else for(const row of spatialRows(m.mode,current))index.upsert(row);
        }
      }
      else if(m.wire){for(const id of m.changedIds){const row=get(m.mode,current,id);if(row===undefined)index.remove(id);else index.upsert(Object.fromEntries(spatialFields.map(f=>[f,row[f]])));}}
    }
    const indexed=performance.now();
    if(m.hold)held.set(m.step,current);
    const points=m.ids.map(id=>pointMetadata(m.mode,current,id,'selective'));
    const selected=m.geometryId===null?null:get(m.mode,current,m.geometryId);
    const pointEnd=performance.now();
    let result=null,visible=null,queryProfile=null;
    if(m.query){
      if(m.denseStrategy!==undefined){
        if(!index||!['cached','noinsert','columnscan','blockscan','adaptive'].includes(m.denseStrategy))throw Error('invalid dense query strategy');
        let selectedStrategy=m.denseStrategy;
        if(m.denseStrategy==='adaptive'){
          const estimateStarted=performance.now();
          const route=chooseAdaptiveQueryRoute(index,m.query,m.adaptiveThreshold??adaptiveThresholdForRows(size(m.mode,current)));
          queryProfile={strategy:'adaptive',...route,estimateMs:performance.now()-estimateStarted,cacheBefore:index.cache.size};
          selectedStrategy=route.selectedStrategy;
        }else queryProfile={strategy:m.denseStrategy,cacheBefore:index.cache.size};
        if(selectedStrategy==='columnscan'||selectedStrategy==='blockscan'){
          const t=performance.now();visible=selectedStrategy==='blockscan'?scanMixedBlocks(m.mode,current,m.query,queryProfile):scan(m.mode,current,m.query);queryProfile.columnScanMs=performance.now()-t;
        }else{
          result=index.query(m.query,id=>get(m.mode,current,id),mixedMatches,validateMixed,{cacheMisses:selectedStrategy==='cached',profile:queryProfile});visible=result.visible;
        }
        queryProfile.cacheAfter=index.cache.size;queryProfile.visible=visible.length;
      }else{
        result=index?index.query(m.query,id=>get(m.mode,current,id),mixedMatches,validateMixed):null;
        visible=result?result.visible:scan(m.mode,current,m.query);
      }
    }
    const scanEnd=performance.now();
    request=m.step;
    const reply={step:request,revision,points,selected,visible,size:size(m.mode,current),
      attachProfile,attachMs:attached-a,indexMs:indexed-attached,pointMs:pointEnd-indexed,scanMs:scanEnd-pointEnd,indexRows:index?.rowCount??0,indexCells:index?.cellCount??0,cacheSize:index?.cache.size??0,shadowSize:index?.shadow?.size??0,overlayRows:index instanceof SharedBaseViewportIndex?index.rows.size:null,loaded:result?.loaded??null,hits:result?.hits??null,queryProfile};
    if(m.denseWire===true){
      if(m.denseStrategy!=='blockscan'||!Array.isArray(visible))throw Error('invalid dense result wire request');
      const t=performance.now(),wire=packValidationRows(visible);
      reply.visible=null;reply.visibleWire=wire;
      queryProfile.packMs=performance.now()-t;queryProfile.transferredNumericBytes=wire.numbers.byteLength;
      reply.serviceMs=performance.now()-start;
      self.postMessage(reply,[wire.numbers.buffer]);
    }else{
      reply.serviceMs=performance.now()-start;
      self.postMessage(reply);
    }
  }catch(e){self.postMessage({error:String(e?.message??e),errorStack:typeof e?.stack==='string'?e.stack:undefined});}
};
