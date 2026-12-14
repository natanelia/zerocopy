import { Arena, Snapshot, checkedSize } from './arena';
import { structureRegistry } from './codec';
import type { ValueOf } from './types';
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
export function resetOrderedMap(): void { current = new Arena(); publishCurrent(); }
export function getAllocState() { return defaultArena().state(); }
export function getBufferCopy(): Uint8Array { return defaultArena().copy(); }
export function getBuffer(): SharedArrayBuffer { return defaultArena().memory.buffer as unknown as SharedArrayBuffer; }
export function attachToMemory(memory: WebAssembly.Memory, state?: { heapEnd: number }): void {
  current = new Arena({ memory, used: state?.heapEnd, readOnly: true }); publishCurrent();
}
export function attachToBufferCopy(copy: Uint8Array, state: { heapEnd: number }): void {
  current = new Arena({ copy, used: state.heapEnd, readOnly: true }); publishCurrent();
}

export type SharedOrderedMapType = import('./types').ValueType;
/** The log is newest first. After edits, the live HAMT already contains the
 * latest leaf for each key, with its original insertion position. Reinsertions
 * get a new position. Never allocate or walk a long history for a small map. */
export function orderedLeaves(a: Arena, view: DataView, map: { root: number; head: number; tail: number; size: number; orderStable?: boolean }): Iterable<number> {
  if (map.orderStable) {
    const order: number[] = [];
    for (let p = map.head; p; p = view.getUint32(p, true)) order.push(view.getUint32(p + 4, true));
    return order.reverse();
  }
  const position = (leaf: number) => view.getUint32(leaf + 16 + view.getUint32(leaf + 8, true), true);
  // Bound temporary storage by the live count. Each log node takes eight bytes.
  if (map.tail > 4 * map.size || map.tail > view.byteLength / 8) {
    return Array.from(a.leaves(map.root)).sort((x, y) => position(x) - position(y));
  }
  const order = new Uint32Array(map.tail);
  for (const leaf of a.leaves(map.root)) order[position(leaf)] = leaf;
  if (map.size === map.tail) return order;
  let n = 0;
  for (const leaf of order) if (leaf) order[n++] = leaf;
  return order.subarray(0, n);
}

/** Key HAMT and immutable insertion log. No copied vector path on each write. */
export class SharedOrderedMap<T extends string = SharedOrderedMapType> extends Snapshot {
  readonly root: number;
  readonly head: number;
  readonly tail: number;
  readonly size: number;
  readonly valueType: T;
  readonly orderStable: boolean;
  constructor(type: T, root = 0, head = 0, tail = 0, _size: number | undefined = undefined, source: Arena = defaultArena(), orderStable = root === 0 && head === 0) {
    super(source); this.valueType = type; this.root = root; this.head = head; this.tail = tail; this.size = _size ?? source.wasm.mapSize(root); this.orderStable = orderStable; Object.freeze(this);
  }
  set(key: string, value: ValueOf<T>): SharedOrderedMap<T> {
    const a = this.arena; a.assertWritable();
    if (a.sameValue(this.root, key, this.valueType, value, 4)) return this;
    checkedSize(this.tail + 1);
    const root = (this.valueType === 'number' ? a.writeNumber(this.root, key, value as number, 1, this.head, this.tail) : this.valueType === 'string' ? a.writeString(this.root, key, value as string, 1, this.head, this.tail) : a.write(this.valueType, this.root, key, value, 1, this.head, this.tail));
    return new SharedOrderedMap(this.valueType, root, a.writeHead, a.writeCount, a.writeSize, a, this.orderStable && a.writeSize > this.size);
  }
  get(key: string): ValueOf<T> | undefined { return this.arena.value(this.root, key, this.valueType, 4); }
  has(key: string): boolean { return this.arena.contains(this.root, key); }
  delete(key: string): SharedOrderedMap<T> {
    const a = this.arena, root = a.delete(this.root, key);
    if (root === this.root) return this;
    return root ? new SharedOrderedMap(this.valueType, root, this.head, this.tail, this.size - 1, a, false)
      : new SharedOrderedMap(this.valueType, 0, 0, 0, 0, a);
  }
  *entries(): Generator<[string, ValueOf<T>]> {
    if (!this.head) return;
    const a = this.arena, view = a.dv;
    for (const leaf of orderedLeaves(a, view, this)) yield [a.leafKey(leaf, view), a.leafValue(this.valueType, leaf, 4, view)];
  }
  *keys(): Generator<string> {
    const entries = this.entries;
    if (entries !== defaultEntries) {
      for (const [key] of Reflect.apply(entries, this, [])) yield key;
      return;
    }
    if (!this.head) return;
    const a = this.arena, view = a.dv;
    for (const leaf of orderedLeaves(a, view, this)) yield a.leafKey(leaf, view);
  }
  *values(): Generator<ValueOf<T>> {
    const entries = this.entries;
    if (entries !== defaultEntries) {
      for (const [, value] of Reflect.apply(entries, this, [])) yield value;
      return;
    }
    if (!this.head) return;
    const a = this.arena, view = a.dv;
    for (const leaf of orderedLeaves(a, view, this)) yield a.leafValue(this.valueType, leaf, 4, view);
  }
  forEach(fn: (value: ValueOf<T>, key: string) => void): void {
    const entries = this.entries;
    if (entries !== defaultEntries) {
      for (const [key, value] of Reflect.apply(entries, this, [])) fn(value, key);
      return;
    }
    if (!this.head) return;
    const a = this.arena, view = a.dv;
    for (const leaf of orderedLeaves(a, view, this)) {
      const key = a.leafKey(leaf, view);
      fn(a.leafValue(this.valueType, leaf, 4, view), key);
    }
  }
  toWorkerData() { return Object.freeze({ root: this.root, head: this.head, tail: this.tail, size: this.size, valueType: this.valueType, orderStable: this.orderStable }); }
  static fromWorkerData<T extends string>(d: { root: number; head: number; tail: number; size: number; valueType: T; orderStable?: boolean }, source: Arena = defaultArena()): SharedOrderedMap<T> { return new SharedOrderedMap(d.valueType, d.root, d.head, d.tail, d.size, source, d.orderStable ?? false); }
}
const defaultEntries = SharedOrderedMap.prototype.entries;
structureRegistry.SharedOrderedMap = { fromWorkerData: (d, a) => SharedOrderedMap.fromWorkerData(d, a) };
