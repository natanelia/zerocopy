import { Arena, Snapshot, checkedSize, validIndex, createDefaultArena } from './arena';
import { insertValue, removeValue, readValue, visitValues } from './shared-block-sequence';
import type { ValueOf } from './types';
import { structureRegistry } from './codec';

export let sharedMemory: WebAssembly.Memory;
export let sharedBuffer: SharedArrayBuffer;
const defaults = createDefaultArena((memory, buffer) => { sharedMemory = memory; sharedBuffer = buffer; });
const { defaultArena } = defaults;
export const { getAllocState, getBufferCopy, getBuffer, attachToMemory, attachToBufferCopy } = defaults;
export function resetLinkedList(): void { defaults.reset(); }

export type SharedLinkedListType = import('./types').ValueType;
/** Persistent block sequence with an append-only tail. */
export class SharedLinkedList<T extends string = SharedLinkedListType> extends Snapshot {
  readonly head: number;
  readonly tail: number;
  readonly tailSize: number;
  readonly size: number;
  readonly valueType: T;
  constructor(type: T, head = 0, tail = 0, size = 0, source: Arena = defaultArena(), tailSize = 0) {
    super(source); this.valueType = type; this.head = head; this.tail = tail; this.size = checkedSize(size); this.tailSize = tailSize; Object.freeze(this);
  }
  private insert(index: number, value: ValueOf<T>): SharedLinkedList<T> {
    return index === this.size ? this.append(value) : insertValue(this, this.arena, index, value, SharedLinkedList<T>);
  }
  private removeAt(index: number): SharedLinkedList<T> {
    return validIndex(index, this.size) ? removeValue(this, this.arena, index, SharedLinkedList<T>) : this;
  }
  prepend(value: ValueOf<T>): SharedLinkedList<T> { return this.insert(0, value); }
  append(value: ValueOf<T>): SharedLinkedList<T> {
    const a = this.arena, raw = a.encode(this.valueType, value), size = checkedSize(this.size + 1);
    if (this.tailSize < 32) return new SharedLinkedList(this.valueType, this.head, a.wasm.tailAppend(this.tail, this.tailSize, raw) >>> 0, size, a, this.tailSize + 1);
    const head = a.wasm.blockAppend(this.head, this.tail, 32) >>> 0;
    return new SharedLinkedList(this.valueType, head, a.wasm.tailAppend(0, 0, raw) >>> 0, size, a, 1);
  }
  removeFirst(): SharedLinkedList<T> { return this.removeAt(0); }
  getFirst(): ValueOf<T> | undefined { return this.get(0); }
  getLast(): ValueOf<T> | undefined { return this.get(this.size - 1); }
  get(index: number): ValueOf<T> | undefined { return validIndex(index, this.size) ? readValue(this, this.arena, index) : undefined; }
  insertAfter(index: number, value: ValueOf<T>): SharedLinkedList<T> { return validIndex(index, this.size) ? this.insert(index + 1, value) : this; }
  forEach(fn: (value: ValueOf<T>, index: number) => void): void { visitValues(this, this.arena, fn); }
  toArray(): ValueOf<T>[] { const result: ValueOf<T>[] = []; this.forEach(value => result.push(value)); return result; }
  get isEmpty(): boolean { return this.size === 0; }
  toWorkerData() { return Object.freeze({ head: this.head, tail: this.tail, tailSize: this.tailSize, size: this.size, type: this.valueType }); }
  static fromWorkerData<T extends string>(d: { head: number; tail: number; tailSize: number; size: number; type: T }, source: Arena = defaultArena()): SharedLinkedList<T> { return new SharedLinkedList(d.type, d.head, d.tail, d.size, source, d.tailSize); }
  removeAfter(index: number): SharedLinkedList<T> { return validIndex(index, this.size - 1) ? this.removeAt(index + 1) : this; }
}
structureRegistry.SharedLinkedList = { fromWorkerData: (d, a) => SharedLinkedList.fromWorkerData(d, a) };
