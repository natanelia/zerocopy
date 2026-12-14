import { blockNodes, checkedSize, type Arena } from './arena';
import type { ValueOf } from './types';

type Sequence<T extends string> = Readonly<{ valueType: T; head: number; tail: number; tailSize: number; size: number }>;
type Constructor<T extends string, List> = new (type: T, head: number, tail: number, size: number, source: Arena, tailSize: number) => List;

// Keep each public class's append loop and constructor together. The less
// frequent edits share the same tree and tail operations for both list types.
export function insertValue<T extends string, List>(list: Sequence<T>, a: Arena, index: number, value: ValueOf<T>, ListClass: Constructor<T, List>): List {
  const raw = a.encode(list.valueType, value), size = checkedSize(list.size + 1), before = list.size - list.tailSize;
  if (index >= before && list.tailSize < 32) {
    const tail = a.wasm.tailInsert(list.tail, list.tailSize, index - before, raw) >>> 0;
    return new ListClass(list.valueType, list.head, tail, size, a, list.tailSize + 1);
  }
  let head = list.head;
  if (index >= before && list.tailSize) head = a.wasm.blockAppend(head, list.tail, list.tailSize) >>> 0;
  const root = a.wasm.blockInsert(head, index, raw) >>> 0;
  return new ListClass(list.valueType, root, index >= before ? 0 : list.tail, size, a, index >= before ? 0 : list.tailSize);
}

export function removeValue<T extends string, List>(list: Sequence<T>, a: Arena, index: number, ListClass: Constructor<T, List>): List {
  a.assertWritable();
  const before = list.size - list.tailSize;
  if (index >= before) {
    const tail = a.wasm.tailRemove(list.tail, list.tailSize, index - before) >>> 0;
    return new ListClass(list.valueType, list.head, tail, list.size - 1, a, list.tailSize - 1);
  }
  return new ListClass(list.valueType, a.wasm.blockDelete(list.head, index) >>> 0, list.tail, list.size - 1, a, list.tailSize);
}

export function readValue<T extends string>(list: Sequence<T>, a: Arena, index: number): ValueOf<T> {
  const before = list.size - list.tailSize;
  const raw = index >= before ? a.dv.getFloat64(list.tail + (index - before) * 8, true) : a.wasm.blockGet(list.head, index);
  return a.decode(list.valueType, raw);
}

export function visitValues<T extends string>(list: Sequence<T>, a: Arena, fn: (value: ValueOf<T>, index: number) => void, reverse = false): void {
  visitRaw(list, a, (value, index) => fn(a.decode(list.valueType, value), index), reverse);
}

export function visitRaw(list: Omit<Sequence<string>, 'valueType'>, a: Arena, fn: (value: number, index: number) => void, reverse = false): void {
  if (!list.head && !list.tailSize) return;
  const view = a.dv;
  let index = reverse ? list.size - 1 : 0;
  function visit(data: number, length: number) {
    if (reverse) for (let i = length - 1; i >= 0; i--) fn(view.getFloat64(data + i * 8, true), index--);
    else for (let i = 0; i < length; i++) fn(view.getFloat64(data + i * 8, true), index++);
  }
  if (reverse) visit(list.tail, list.tailSize);
  for (const node of blockNodes(view, list.head, reverse)) visit(view.getUint32(node + 16, true), view.getUint32(node + 20, true));
  if (!reverse) visit(list.tail, list.tailSize);
}
