import { Arena, Snapshot, checkedSize, validIndex } from './arena';
import { insertValue, removeValue, readValue, visitValues } from './shared-block-sequence';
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
export function resetDoublyLinkedList(): void { current = new Arena(); publishCurrent(); }
export function getAllocState() { return defaultArena().state(); }
export function getBufferCopy(): Uint8Array { return defaultArena().copy(); }
export function getBuffer(): SharedArrayBuffer { return defaultArena().memory.buffer as unknown as SharedArrayBuffer; }
export function attachToMemory(memory: WebAssembly.Memory, state?: { heapEnd: number }): void {
  current = new Arena({ memory, used: state?.heapEnd, readOnly: true }); publishCurrent();
}
export function attachToBufferCopy(copy: Uint8Array, state: { heapEnd: number }): void {
  current = new Arena({ copy, used: state.heapEnd, readOnly: true }); publishCurrent();
}

export type SharedDoublyLinkedListType = import('./types').ValueType;
/** Persistent block sequence with an append-only tail. */
export class SharedDoublyLinkedList<T extends string = SharedDoublyLinkedListType> extends Snapshot {
  readonly head: number;
  readonly tail: number;
  readonly tailSize: number;
  readonly size: number;
  readonly valueType: T;
  constructor(type: T, head = 0, tail = 0, size = 0, source: Arena = defaultArena(), tailSize = 0) {
    super(source); this.valueType = type; this.head = head; this.tail = tail; this.size = checkedSize(size); this.tailSize = tailSize; Object.freeze(this);
  }
  private insert(index: number, value: ValueOf<T>): SharedDoublyLinkedList<T> {
    return index === this.size ? this.append(value) : insertValue(this, this.arena, index, value, SharedDoublyLinkedList<T>);
  }
  private removeAt(index: number): SharedDoublyLinkedList<T> {
    return validIndex(index, this.size) ? removeValue(this, this.arena, index, SharedDoublyLinkedList<T>) : this;
  }
  prepend(value: ValueOf<T>): SharedDoublyLinkedList<T> { return this.insert(0, value); }
  append(value: ValueOf<T>): SharedDoublyLinkedList<T> {
    const a = this.arena, raw = a.encode(this.valueType, value), size = checkedSize(this.size + 1);
    if (this.tailSize < 32) return new SharedDoublyLinkedList(this.valueType, this.head, a.wasm.tailAppend(this.tail, this.tailSize, raw) >>> 0, size, a, this.tailSize + 1);
    const head = a.wasm.blockAppend(this.head, this.tail, 32) >>> 0;
    return new SharedDoublyLinkedList(this.valueType, head, a.wasm.tailAppend(0, 0, raw) >>> 0, size, a, 1);
  }
  removeFirst(): SharedDoublyLinkedList<T> { return this.removeAt(0); }
  getFirst(): ValueOf<T> | undefined { return this.get(0); }
  getLast(): ValueOf<T> | undefined { return this.get(this.size - 1); }
  get(index: number): ValueOf<T> | undefined { return validIndex(index, this.size) ? readValue(this, this.arena, index) : undefined; }
  insertAfter(index: number, value: ValueOf<T>): SharedDoublyLinkedList<T> { return validIndex(index, this.size) ? this.insert(index + 1, value) : this; }
  forEach(fn: (value: ValueOf<T>, index: number) => void): void { visitValues(this, this.arena, fn); }
  toArray(): ValueOf<T>[] { const result: ValueOf<T>[] = []; this.forEach(value => result.push(value)); return result; }
  get isEmpty(): boolean { return this.size === 0; }
  toWorkerData() { return Object.freeze({ head: this.head, tail: this.tail, tailSize: this.tailSize, size: this.size, type: this.valueType }); }
  static fromWorkerData<T extends string>(d: { head: number; tail: number; tailSize: number; size: number; type: T }, source: Arena = defaultArena()): SharedDoublyLinkedList<T> { return new SharedDoublyLinkedList(d.type, d.head, d.tail, d.size, source, d.tailSize); }
  removeLast(): SharedDoublyLinkedList<T> { return this.removeAt(this.size - 1); }
  remove(index: number): SharedDoublyLinkedList<T> { return this.removeAt(index); }
  insertBefore(index: number, value: ValueOf<T>): SharedDoublyLinkedList<T> { return validIndex(index, this.size) ? this.insert(index, value) : this; }
  forEachReverse(fn: (value: ValueOf<T>, index: number) => void): void {
    visitValues(this, this.arena, fn, true);
  }
  toArrayReverse(): ValueOf<T>[] { const result: ValueOf<T>[] = []; this.forEachReverse(value => result.push(value)); return result; }
}
structureRegistry.SharedDoublyLinkedList = { fromWorkerData: (d, a) => SharedDoublyLinkedList.fromWorkerData(d, a) };
