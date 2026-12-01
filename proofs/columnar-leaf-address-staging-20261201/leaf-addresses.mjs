import {Arena, SharedList, arenaOf} from '../../dist/shared.js';

const STAGE=16384;
const LEAF_CAPACITY=12288;

// Only the proof's already-owned finite numeric column edits are admitted.
// Small patches, nonnumeric lists, and replaced native kernels delegate.
export function setManyLeafAddresses(list, entries) {
  if (list.type !== 'number' || entries.length <= 4096) return list.setMany(entries);
  const arena=arenaOf(list);
  if (!Arena.hasNativeWasm(arena)) return list.setMany(entries);
  arena.assertWritable();
  const edits=new Map();
  for (const [index,value] of entries) {
    if (!Number.isInteger(index) || index<0 || index>=list.size || !Number.isFinite(value)) {
      throw new RangeError('Invalid numeric patch');
    }
    edits.set(index,value);
  }
  if (edits.size<=4096) return list.setMany(entries);
  const indexes=Uint32Array.from(edits.keys()).sort();
  const tailStart=(list.size-1)&~31;
  let treeCount=0, leafCount=0, previous=-1;
  // Count before touching writer scratch, so fallback is side-effect free.
  while (treeCount<indexes.length && indexes[treeCount]<tailStart) {
    const leaf=indexes[treeCount]>>>5;
    if (leaf!==previous) { leafCount++; previous=leaf; }
    treeCount++;
  }
  if (leafCount>LEAF_CAPACITY) return list.setMany(entries);
  let view=arena.dv, slot=0;
  previous=-1;
  for (let i=0;i<treeCount;i++) {
    const leaf=indexes[i]>>>5;
    if (leaf!==previous) {
      view.setUint32(STAGE+4*slot++,leaf*32,true);
      previous=leaf;
    }
  }
  const root=arena.wasm.proofVecCloneLeaves(list.root,list.depth,STAGE,leafCount)>>>0;
  // Native allocation can grow memory; the earlier view may be too short.
  view=arena.dv;
  slot=0; previous=-1;
  let address=0;
  for (let i=0;i<treeCount;i++) {
    const index=indexes[i],leaf=index>>>5;
    if (leaf!==previous) {
      address=view.getUint32(STAGE+4*slot++,true);
      previous=leaf;
    }
    view.setFloat64(address+8*(index&31),edits.get(index),true);
  }
  // The leaf addresses are no longer needed; reuse the reserved scratch
  // for the ordinary tail kernel, at most 32 entries.
  for (let i=treeCount;i<indexes.length;i++) {
    const index=indexes[i],p=STAGE+12*(i-treeCount);
    view.setUint32(p,index,true);
    view.setFloat64(p+4,edits.get(index),true);
  }
  const tail=arena.wasm.tailSetMany(list.tail,list.size-tailStart,STAGE,indexes.length-treeCount)>>>0;
  return new SharedList(list.type,root,list.depth,list.size,arena,tail);
}
