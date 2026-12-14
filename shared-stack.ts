import { Arena, Snapshot, checkedSize, createDefaultArena } from './arena';
import { structureRegistry } from './codec';
import type { ValueOf } from './types';

export let sharedMemory: WebAssembly.Memory;
export let sharedBuffer: SharedArrayBuffer;
const defaults = createDefaultArena((memory, buffer) => { sharedMemory = memory; sharedBuffer = buffer; });
const { defaultArena } = defaults;
export const { getAllocState, getBufferCopy, getBuffer, attachToMemory, attachToBufferCopy } = defaults;
export function resetStack(): void { defaults.reset(); }

export type SharedStackType = import('./types').ValueType;
export class SharedStack<T extends string = SharedStackType> extends Snapshot {
  readonly head: number;
  private readonly encodedTop: number;
  readonly size: number;
  readonly valueType: T;
  constructor(type: T, head = 0, size = 0, _top?: ValueOf<T>, source: Arena = defaultArena(), encodedTop?: number) {
    super(source); this.valueType = type; this.head = head; this.size = checkedSize(size); this.encodedTop = encodedTop ?? (head ? source.dv.getFloat64(head + 8, true) : 0); Object.freeze(this);
  }
  push(value: ValueOf<T>): SharedStack<T> {
    const a = this.arena; a.assertWritable();
    const size = checkedSize(this.size + 1), raw = a.encode(this.valueType, value), head = a.wasm.cons(this.head, raw) >>> 0;
    return new SharedStack(this.valueType, head, size, undefined, a, raw);
  }
  pop(): SharedStack<T> {
    if (!this.size) return this;
    const a = this.arena; return new SharedStack(this.valueType, a.dv.getUint32(this.head, true), this.size - 1, undefined, a);
  }
  peek(): ValueOf<T> | undefined { return this.size ? this.arena.decode(this.valueType, this.encodedTop) : undefined; }
  get isEmpty(): boolean { return this.size === 0; }
  toWorkerData() { return Object.freeze({ head: this.head, size: this.size, type: this.valueType }); }
  static fromWorkerData<T extends string>(d: { head: number; size: number; type: T }, source: Arena = defaultArena()): SharedStack<T> { return new SharedStack(d.type, d.head, d.size, undefined, source); }
}
/** Internal identities, captured before an optional Redux import can observe overrides. */
export const stackReadProtocol = Object.freeze({
  prototype: SharedStack.prototype, peek: SharedStack.prototype.peek,
  next: SharedStack.prototype.pop, nextName: 'pop',
  empty: Object.getOwnPropertyDescriptor(SharedStack.prototype, 'isEmpty')!.get,
});
structureRegistry.SharedStack = { fromWorkerData: (d, a) => SharedStack.fromWorkerData(d, a) };
