import { Arena, Snapshot, arenaOf, vectorDepth, validIndex, validListRange, checkedSize } from './arena';
import { structureRegistry } from './codec';
import type { ValueOf } from './types';
import { JsonView } from './json-view';
import { NATIVE_LITTLE_ENDIAN, typedArrayBuffer, typedArrayLength, typedArrayOffset, typedArrayTag } from './memory';
import { compileStringSearch, type TextSearchOptions } from './text-search';
const arrayBufferByteLength = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength')!.get!;
// Registering a collection must not allocate an unused writer in every reader.
let current: Arena | undefined;
/** Legacy live bindings are populated on first use, explicit reset, or attachment. */
export let sharedMemory: WebAssembly.Memory;
export let sharedBuffer: SharedArrayBuffer;
function publishCurrent(): void { sharedMemory = current!.memory; sharedBuffer = current!.memory.buffer as unknown as SharedArrayBuffer; }
function defaultArena(): Arena {
  if (!current) { current = new Arena(); publishCurrent(); }
  return current;
}
export function resetSharedList(): void { current = new Arena(); publishCurrent(); }
export function getAllocState() { return defaultArena().state(); }
export function getBufferCopy(): Uint8Array { return defaultArena().copy(); }
export function getBuffer(): SharedArrayBuffer { return defaultArena().memory.buffer as unknown as SharedArrayBuffer; }
export function attachToMemory(memory: WebAssembly.Memory, state?: { heapEnd: number }): void {
  current = new Arena({ memory, used: state?.heapEnd, readOnly: true }); publishCurrent();
}
export function attachToBufferCopy(copy: Uint8Array, state: { heapEnd: number }): void {
  current = new Arena({ copy, used: state.heapEnd, readOnly: true }); publishCurrent();
}

export type SharedListType = import('./types').ValueType;
export function syncBuffer(): void { defaultArena().refresh(); }
export class SharedList<T extends string = SharedListType> extends Snapshot {
  readonly root: number;
  readonly type: T;
  readonly size: number;
  readonly depth: number;
  readonly tail: number;
  // A leaf belongs to this immutable snapshot, not the arena shared by all
  // columns. Private fields remain mutable when the public handle is frozen.
  #readBlock = -1;
  #readAddress = 0;
  #readView: DataView | undefined;
  constructor(type: T, root = 0, depth = 0, size = 0, source: Arena = defaultArena(), tail = 0) {
    super(source); this.type = type; this.root = root; this.depth = depth; this.size = checkedSize(size); this.tail = tail; Object.freeze(this);
  }
  /** @deprecated Arena lifetime is managed by JavaScript reachability. */
  dispose(): void {}
  push(value: ValueOf<T>): SharedList<T> {
    const a = this.arena, raw = a.encode(this.type, value), size = checkedSize(this.size + 1);
    const length = this.size ? ((this.size - 1) & 31) + 1 : 0;
    if (length < 32) return new SharedList(this.type, this.root, this.depth, size, a, a.wasm.tailAppend(this.tail, length, raw) >>> 0);
    const depth = vectorDepth(this.size);
    const root = a.wasm.vecLink(this.root, this.depth, depth, this.size - 32, this.tail, 32) >>> 0;
    return new SharedList(this.type, root, depth, size, a, a.wasm.tailAppend(0, 0, raw) >>> 0);
  }
  pushMany(values: readonly ValueOf<T>[] | ([T] extends ['number'] ? Float32Array | Float64Array : never)): SharedList<T> {
    const count = checkedSize(values.length);
    if (!count) return this;
    const a = this.arena; a.assertWritable();
    const size = checkedSize(this.size + count);
    const oldLength = this.size ? ((this.size - 1) & 31) + 1 : 0;
    // Encode first. User serialization may reenter the owning arena.
    const input = a.encodeRange(this.type, values, count, this.tail, oldLength);
    const length = ((size - 1) & 31) + 1, treeSize = size - length;
    const depth = vectorDepth(treeSize), start = this.size - oldLength;
    const root = treeSize === start ? this.root : a.wasm.vecLink(this.root, this.depth, depth, start, input, treeSize - start) >>> 0;
    return new SharedList(this.type, root, depth, size, a, input + (treeSize - start) * 8);
  }
  get(index: number): ValueOf<T> | undefined {
    if (!validIndex(index, this.size)) return undefined;
    const block = index >>> 5;
    if (block !== this.#readBlock) {
      const a = this.arena;
      this.#readAddress = block === ((this.size - 1) >>> 5)
        ? this.tail : a.wasm.vecLeaf(this.root, this.depth, index) >>> 0;
      // Published addresses never move. Shared memory growth does not detach
      // this view; every byte reachable from this snapshot already exists.
      this.#readView ??= a.dv;
      this.#readBlock = block;
    }
    const raw = this.#readView!.getFloat64(this.#readAddress + (index & 31) * 8, true);
    return this.type === 'number' ? raw as ValueOf<T> : this.arena.decode(this.type, raw);
  }
  /** Read selected JSON fields from shared bytes without decoding/freezing the whole value. */
  getView(this: T extends 'object' ? SharedList<T> : never, index: number): JsonView | undefined {
    if (this.type !== 'object') throw new TypeError('JSON views require an object list');
    if (!validIndex(index, this.size)) return undefined;
    const block = index >>> 5, a = this.arena;
    if (block !== this.#readBlock) {
      this.#readAddress = block === ((this.size - 1) >>> 5)
        ? this.tail : a.wasm.vecLeaf(this.root, this.depth, index) >>> 0;
      this.#readView ??= a.dv;
      this.#readBlock = block;
    }
    const view = this.#readView!, pointer = view.getFloat64(this.#readAddress + (index & 31) * 8, true);
    return new JsonView(a, pointer + 4, view.getUint32(pointer, true));
  }
  /** Compile a literal substring predicate bound to this immutable snapshot.
   * Valid indices match like get(index).includes(term), or lowercase/includes
   * when caseSensitive is false. Invalid indices return false. The predicate
   * reads locally, works on read-only attachments, and is not transferable.
   */
  compileTextSearch(this: SharedList<'string'>, term: string, options?: TextSearchOptions): (index: number) => boolean {
    if (this.type !== 'string') throw new TypeError('Text search requires a string list');
    const a = this.arena, match = compileStringSearch(a, term, options), view = a.dv;
    const { size, root, depth, tail } = this;
    // Amortize the JS/WASM call across at most 16 adjacent immutable values.
    // Only two bit masks are cached, not strings or an index of the dataset.
    if (match.block16) {
      const scanBlock = match.block16, fallback = match.fallback!;
      let block = -1, address = 0, flags = 0;
      return index => {
        if (!validIndex(index, size)) return false;
        const nextBlock = index >>> 4;
        if (nextBlock !== block) {
          const first = nextBlock * 16;
          const leaf = (first >>> 5) === ((size - 1) >>> 5)
            ? tail : a.wasm.vecLeaf(root, depth, first) >>> 0;
          address = leaf + (first & 31) * 8;
          flags = scanBlock(address, Math.min(16, size - first));
          block = nextBlock;
        }
        const bit = 1 << (index & 15);
        return (flags & bit) !== 0 || ((flags >>> 16) & bit) !== 0
          && fallback(view.getFloat64(address + (index & 15) * 8, true));
      };
    }
    let block = -1, address = 0;
    return index => {
      if (!validIndex(index, size)) return false;
      const nextBlock = index >>> 5;
      if (nextBlock !== block) {
        address = nextBlock === ((size - 1) >>> 5) ? tail : a.wasm.vecLeaf(root, depth, index) >>> 0;
        block = nextBlock;
      }
      return match(view.getFloat64(address + (index & 31) * 8, true));
    };
  }
  set(index: number, value: ValueOf<T>): SharedList<T> {
    if (!validIndex(index, this.size)) return this;
    const a = this.arena, raw = a.encode(this.type, value), start = (this.size - 1) & ~31;
    if (index >= start) return new SharedList(this.type, this.root, this.depth, this.size, a, a.wasm.tailSet(this.tail, this.size - start, index - start, raw) >>> 0);
    return new SharedList(this.type, a.wasm.vecSet(this.root, this.depth, index, raw) >>> 0, this.depth, this.size, a, this.tail);
  }
  /** Apply a batch without publishing intermediate versions. Invalid indexes
   * are ignored. The last value for each index wins; only those final values
   * are encoded, in the order their indexes first appeared in the input.
   */
  setMany(entries: readonly (readonly [number, ValueOf<T>])[]): SharedList<T> {
    if (!entries.length) return this;
    // This private map holds submitted values first, then their encoded
    // numbers. Replacing an existing key preserves its first-occurrence order.
    const edits = new Map<number, ValueOf<T> | number>();
    for (const entry of entries) {
      const index = entry[0];
      if (validIndex(index, this.size)) edits.set(index, entry[1]);
    }
    if (!edits.size) return this;
    const a = this.arena; a.assertWritable();
    // User serialization can reenter this arena. Finish it in input order
    // before sorting or touching shared writer scratch.
    const indexes = new Uint32Array(edits.size);
    let position = 0;
    edits.forEach((value, index) => {
      indexes[position++] = index;
      edits.set(index, a.encode(this.type, value));
    });
    indexes.sort();
    const input = indexes.length <= 4096 ? 16384 : a.alloc(indexes.length * 12), view = a.dv;
    const tailStart = (this.size - 1) & ~31;
    let treeCount = 0;
    for (let i = 0; i < indexes.length; i++) {
      const index = indexes[i];
      // Every surviving value was replaced by encode's numeric result above.
      const raw = edits.get(index) as number;
      view.setUint32(input + i * 12, index, true);
      view.setFloat64(input + i * 12 + 4, raw, true);
      if (index < tailStart) treeCount++;
    }
    const root = a.wasm.vecSetMany(this.root, this.depth, input, treeCount) >>> 0;
    const tail = a.wasm.tailSetMany(this.tail, this.size - tailStart, input + treeCount * 12, indexes.length - treeCount) >>> 0;
    return new SharedList(this.type, root, this.depth, this.size, a, tail);
  }
  pop(): SharedList<T> {
    if (!this.size) return this;
    const a = this.arena, size = this.size - 1;
    if (!size) return new SharedList(this.type, 0, 0, 0, a);
    if ((this.size - 1) & 31) return new SharedList(this.type, this.root, this.depth, size, a, this.tail);
    const tail = a.wasm.vecLeaf(this.root, this.depth, size - 32) >>> 0;
    const depth = vectorDepth(size - 32); let root = this.root, oldDepth = this.depth;
    if (size === 32) root = 0;
    else while (oldDepth-- > depth) root = a.dv.getUint32(root, true);
    return new SharedList(this.type, root, depth, size, a, tail);
  }
  *values(): Generator<ValueOf<T>> {
    if (!this.size) return;
    const a = this.arena, view = a.dv, start = (this.size - 1) & ~31;
    const isNumber = this.type === 'number', isBoolean = this.type === 'boolean';
    // Capture one existing view when iteration starts. Shared growth cannot
    // detach it, and all bytes in this immutable snapshot already exist.
    // Explicit little-endian reads also work on big-endian hosts.
    for (let first = 0; first < this.size; first += 32) {
      const leaf = first === start ? this.tail : a.wasm.vecLeaf(this.root, this.depth, first) >>> 0;
      const length = Math.min(32, this.size - first);
      if (isNumber) {
        for (let j = 0; j < length; j++) yield view.getFloat64(leaf + j * 8, true) as ValueOf<T>;
      } else if (isBoolean) {
        for (let j = 0; j < length; j++) yield (view.getFloat64(leaf + j * 8, true) !== 0) as ValueOf<T>;
      } else {
        for (let j = 0; j < length; j++) yield a.decode(this.type, view.getFloat64(leaf + j * 8, true));
      }
    }
  }
  forEach(fn: (value: ValueOf<T>, index: number) => void): void {
    const a = this.arena, start = this.size ? (this.size - 1) & ~31 : 0;
    for (let first = 0; first < this.size; first += 32) {
      const leaf = first === start ? this.tail : a.wasm.vecLeaf(this.root, this.depth, first) >>> 0;
      const stop = Math.min(this.size, first + 32), view = a.dv;
      // Shared views remain valid if the callback grows memory or creates forks.
      for (let i = first; i < stop; i++) fn(a.decode(this.type, view.getFloat64(leaf + (i - first) * 8, true)), i);
    }
  }
  toArray(): ValueOf<T>[] {
    const a = this.arena, result = new Array<ValueOf<T>>(this.size);
    if (!this.size) return result;
    const view = a.dv;
    const start = this.size ? (this.size - 1) & ~31 : 0;
    const isNumber = this.type === 'number', isBoolean = this.type === 'boolean';
    // Published leaves fit this view even if nested decoding grows the arena.
    // Keep primitive materialization out of the general value decoder.
    for (let first = 0; first < this.size; first += 32) {
      const leaf = first === start ? this.tail : a.wasm.vecLeaf(this.root, this.depth, first) >>> 0;
      const stop = Math.min(this.size, first + 32);
      if (isNumber) {
        for (let i = first; i < stop; i++) result[i] = view.getFloat64(leaf + (i - first) * 8, true) as ValueOf<T>;
      } else if (isBoolean) {
        for (let i = first; i < stop; i++) result[i] = (view.getFloat64(leaf + (i - first) * 8, true) !== 0) as ValueOf<T>;
      } else {
        for (let i = first; i < stop; i++) result[i] = a.decode(this.type, view.getFloat64(leaf + (i - first) * 8, true));
      }
    }
    return result;
  }
  /** Copy a numeric snapshot into one contiguous, independently writable buffer. */
  toFloat64Array(this: SharedList<'number'>): Float64Array<ArrayBuffer> {
    if (this.type !== 'number') throw new TypeError('Float64Array output requires a numeric list');
    const result = new Float64Array(this.size);
    this.#copyFloat64Range(result, 0, this.size, 0);
    return result;
  }

  /** Copy [start, end) into a caller-owned buffer at the given element offset. */
  copyToFloat64Array(
    this: SharedList<'number'>,
    target: Float64Array<ArrayBuffer>,
    { start = 0, end = this.size, offset = 0 }: { start?: number; end?: number; offset?: number } = {},
  ): void {
    if (this.type !== 'number') throw new TypeError('Float64Array output requires a numeric list');
    if (typedArrayTag.call(target) !== 'Float64Array') throw new TypeError('Expected a Float64Array target');
    try {
      // Shared buffers could alias published arena bytes through another wrapper.
      arrayBufferByteLength.call(typedArrayBuffer.call(target));
    } catch {
      throw new TypeError('Target must be backed by an ArrayBuffer');
    }
    if (!validListRange(start, end, this.size)) throw new RangeError('Source range is outside the list');
    if (!Number.isInteger(offset) || offset < 0 || offset > typedArrayLength.call(target) - (end - start)) {
      throw new RangeError('Source range does not fit in the target');
    }
    this.#copyFloat64Range(target, start, end, offset);
  }

  #copyFloat64Range(target: Float64Array<ArrayBuffer>, start: number, end: number, offset: number): void {
    if (start === end) return;
    const { size, root, depth, tail } = this;
    const a = this.arena, view = a.dv;
    const tailStart = (size - 1) & ~31;
    // Scalar reads avoid temporary views for short spans and handle host byte order.
    if (end - start <= 64 || !NATIVE_LITTLE_ENDIAN) {
      for (let index = start; index < end;) {
        const first = index & ~31, stop = Math.min(end, first + 32);
        const leaf = first >= tailStart ? tail : a.wasm.vecLeaf(root, depth, index) >>> 0;
        for (; index < stop; index++) target[offset++] = view.getFloat64(leaf + (index - first) * 8, true);
      }
      return;
    }

    const source = view.buffer;
    const output = new Uint8Array(typedArrayBuffer.call(target), typedArrayOffset.call(target) + offset * 8, (end - start) * 8);
    const firstBlock = start & ~31;
    // A range can start in the middle of a group of 32 leaves.
    let parent = depth && firstBlock < tailStart && (firstBlock & 1023)
      ? a.wasm.vecLeaf(root, depth - 1, firstBlock >>> 5) >>> 0 : 0;
    let leafOffset = (start & 31) * 8;
    let spanStart = -1, spanEnd = -1, written = 0;
    // Bulk appends place consecutive leaves next to each other. An edit can
    // replace just one leaf, so copy adjacent spans together in logical order.
    for (let first = firstBlock; first < end; first += 32) {
      let leaf = tail;
      if (first < tailStart) {
        leaf = root;
        if (depth) {
          // One trie walk locates the parent of up to 32 consecutive leaves.
          if ((first & 1023) === 0) parent = a.wasm.vecLeaf(root, depth - 1, first >>> 5) >>> 0;
          leaf = view.getUint32(parent + ((first >>> 5) & 31) * 4, true);
        }
      }
      if (leaf !== spanEnd) {
        const length = spanEnd - spanStart;
        if (length) {
          output.set(new Uint8Array(source, spanStart, length), written);
          written += length;
        }
        spanStart = leaf + leafOffset;
        leafOffset = 0;
      }
      spanEnd = leaf + Math.min(32, end - first) * 8;
    }
    output.set(new Uint8Array(source, spanStart, spanEnd - spanStart), written);
  }
  toWorkerData() { return Object.freeze({ root: this.root, depth: this.depth, size: this.size, type: this.type, tail: this.tail }); }
  static fromWorkerData<T extends string>(d: { root: number; depth: number; size: number; type: T; tail: number }, source: Arena = defaultArena()): SharedList<T> {
    return new SharedList(d.type, d.root, d.depth, d.size, source, d.tail);
  }
}
/** Internal identity for compaction; capture before a later optional import. */
export const listCompactionProtocol = Object.freeze({
  prototype: SharedList.prototype, descriptor: SharedList.prototype.toWorkerData,
});
structureRegistry.SharedList = { fromWorkerData: (d, a) => SharedList.fromWorkerData(d, a) };
