import {attach,get,scan,size,pointMetadata} from './schema-lane-runtime.mjs';
import {digest} from './lane-fixture.mjs';
let current,revision=-1,request=-1;
const held=new Map();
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
      self.postMessage({digests});return;
    }
    if(m.step!==request+1)throw Error('request sequence');
    const a=performance.now();
    if(m.wire){
      if(m.revision!==revision+1)throw Error('publication sequence');
      current=await attach(m.mode,m.wire,current);revision=m.revision;
    }else if(!current||revision!==m.revision)throw Error('stale reader');
    const attached=performance.now();
    if(m.hold)held.set(m.step,current);
    const points=m.ids.map(id=>pointMetadata(m.mode,current,id,'selective'));
    const selected=m.geometryId===null?null:get(m.mode,current,m.geometryId);
    const pointEnd=performance.now();
    const visible=m.query?scan(m.mode,current,m.query):null;
    const scanEnd=performance.now();
    request=m.step;
    const reply={step:request,revision,points,selected,visible,size:size(m.mode,current),
      attachMs:attached-a,pointMs:pointEnd-attached,scanMs:scanEnd-pointEnd};
    reply.serviceMs=performance.now()-start;
    self.postMessage(reply);
  }catch(e){self.postMessage({error:String(e?.stack??e)});}
};
