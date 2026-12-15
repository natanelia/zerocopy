import { finishScan, scanFor, scanKey } from './shared-scan';
import { Arena, Snapshot, createDefaultArena } from './arena';
import { structureRegistry } from './codec';
import type { ValueOf } from './types';

export let sharedMemory: WebAssembly.Memory;
export let sharedBuffer: SharedArrayBuffer;
const defaults = createDefaultArena((memory, buffer) => { sharedMemory = memory; sharedBuffer = buffer; });
const { defaultArena } = defaults;
export const { getAllocState, getBufferCopy, getBuffer, attachToMemory, attachToBufferCopy } = defaults;
export function resetSortedMap(): void { defaults.reset(); }

export type SharedSortedMapType = import('./types').ValueType;
export type Comparator<K> = (a: K, b: K) => number;
export class SharedSortedMap<T extends string = SharedSortedMapType> extends Snapshot {
  readonly root: number;
  readonly size: number;
  readonly valueType: T;
  private readonly comparator?: Comparator<string>;
  constructor(type: T, comparator?: Comparator<string>, root = 0, _size: number | undefined = undefined, source: Arena = defaultArena()) {
    super(source); this.valueType = type; this.comparator = comparator; this.root = root; this.size = _size ?? source.wasm.radixSize(root); Object.freeze(this);
  }
  set(key: string, value: ValueOf<T>): SharedSortedMap<T> {
    const a = this.arena, root = a.setValue(this.valueType, this.root, key, value, this.size, 2);
    return root === this.root ? this : new SharedSortedMap(this.valueType, this.comparator, root, a.writeSize, a);
  }
  get(key: string): ValueOf<T> | undefined { return this.arena.value(this.root, key, this.valueType, 0, true); }
  has(key: string): boolean { return this.arena.contains(this.root, key, true); }
  delete(key: string): SharedSortedMap<T> {
    const a = this.arena; a.assertWritable(); const leaf = a.radixFind(this.root, key); if (!leaf) return this;
    return new SharedSortedMap(this.valueType, this.comparator, a.wasm.radixDelete(this.root, leaf + 16, a.dv.getUint32(leaf + 8, true)) >>> 0, undefined, a);
  }
  private *naturalEntries(): Generator<[string, ValueOf<T>]> { const a = this.arena; for (const leaf of a.radixLeaves(this.root)) yield [a.leafKey(leaf), a.leafValue(this.valueType, leaf)]; }
  *entries(): Generator<[string, ValueOf<T>]> {
    if (this.comparator) yield* [...this.naturalEntries()].sort((a, b) => this.comparator!(a[0], b[0])); else yield* this.naturalEntries();
  }
  *keys(): Generator<string> {
    const a = this.arena;
    if (this.comparator) {
      const keys: string[] = [];
      for (const leaf of a.radixLeaves(this.root)) keys.push(a.leafKey(leaf));
      // Stable sorting preserves radix order when a custom comparator ties.
      yield* keys.sort((a, b) => this.comparator!(a, b));
      return;
    }
    const scan = scanFor(a, this, 'radix');
    if (scan === undefined) {
      for (const leaf of a.radixLeaves(this.root)) yield a.leafKey(leaf);
      return;
    }
    const view = a.dv;
    if (scan.ready) {
      for (let i = 0; i < scan.leaves.length; i++) yield scanKey(a, scan, i, view);
      return;
    }
    let i = 0;
    for (const leaf of a.radixLeaves(this.root)) {
      if (i >= scan.leaves.length) yield a.leafKey(leaf, view);
      else {
        scan.leaves[i] = leaf;
        yield scanKey(a, scan, i, view);
      }
      i++;
    }
    finishScan(a, this, scan, i);
  }
  *values(): Generator<ValueOf<T>> {
    if (this.comparator) { for (const [, value] of this.entries()) yield value; }
    else { const a = this.arena; for (const leaf of a.radixLeaves(this.root)) yield a.leafValue(this.valueType, leaf); }
  }
  forEach(fn: (value: ValueOf<T>, key: string) => void): void {
    const entries = this.entries;
    if (this.comparator || entries !== defaultEntries) {
      for (const [key, value] of Reflect.apply(entries, this, [])) fn(value, key);
      return;
    }
    if (!this.root) return;
    // Visit the natural order without allocating entry pairs or forwarding each
    // value through two more generators. Published leaves fit in this view even
    // if a callback grows the arena; iteration keeps all traversal state local.
    const a = this.arena, view = a.dv;
    for (const leaf of a.radixLeaves(this.root)) {
      const key = a.string(leaf + 16, view.getUint32(leaf + 8, true));
      fn(a.leafValue(this.valueType, leaf, 0, view), key);
    }
  }
  toWorkerData() {
    if (this.comparator) throw new Error('Custom comparator functions cannot be sent to workers');
    return Object.freeze({ root: this.root, size: this.size, valueType: this.valueType });
  }
  static fromWorkerData<T extends string>(d: { root: number; size: number; valueType: T }, source: Arena = defaultArena()): SharedSortedMap<T> { return new SharedSortedMap(d.valueType, undefined, d.root, d.size, source); }
}
// Preserve dynamic entries() overrides, including later prototype replacement.
const defaultEntries = SharedSortedMap.prototype.entries;
structureRegistry.SharedSortedMap = { fromWorkerData: (d, a) => SharedSortedMap.fromWorkerData(d, a) };
