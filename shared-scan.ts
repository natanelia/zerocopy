import { Arena, hasNativeReads, primitiveReadProtocol as native } from './arena';

// A single repeatedly scanned snapshot per arena. The weak key doesn't keep
// a fork alive. A cold scan retains no rows, and a cancelled scan
// cannot publish a partial traversal.
type Order = 'insertion' | 'radix';
interface Scan {
  order: Order;
  leaves: Uint32Array;
  keys: string[];
  values: string[];
  chars: number;
  ready: boolean;
}
const scans = new WeakMap<Arena, WeakMap<object, Scan | null>>();

export function scanFor(a: Arena, map: { size: number }, order: Order): Scan | undefined {
  if (!Number.isInteger(map.size) || map.size < 64 || map.size > 16384 || !hasNativeReads(a, 'buf') || !native.hasNativeWasm(a)) return;
  const walk = order === 'radix' ? 'radixLeaves' : 'leaves';
  if (Object.hasOwn(a, walk) || Object.getOwnPropertyDescriptor(Arena.prototype, walk)?.value !== native[walk]) return;
  const found = scans.get(a)?.get(map);
  if (found === undefined) scans.set(a, new WeakMap([[map, null]]));
  else if (found === null) return { order, leaves: new Uint32Array(map.size), keys: [], values: [], chars: 0, ready: false };
  else if (found.order === order) return found;
}

export function finishScan(a: Arena, map: object, scan: Scan, count: number): void {
  const slot = scans.get(a);
  if (count === scan.leaves.length && slot?.get(map) === null) {
    scan.ready = true;
    slot.set(map, scan);
  }
}

// Only memoize native string decoding. The leaf addresses still drive every
// read, including a reader installed partway through a callback or generator.
function text(a: Arena, scan: Scan, strings: string[], i: number, p: number, view: DataView): string {
  const read = a.string;
  const cached = i < strings.length ? strings[i] : undefined;
  if (cached !== undefined && read === native.string) return cached;
  const length = view.getUint32(p + 8, true);
  const key = strings === scan.keys;
  const start = key ? p + 16 : p + 20 + length;
  const size = key ? length : view.getUint32(p + 12, true) - 4;
  if (read !== native.string) return Reflect.apply(read, a, [start, size]);
  const result = Reflect.apply(read, a, [start, size]);
  if (scan.chars + result.length <= 262144) {
    strings[i] = result;
    scan.chars += result.length;
  }
  return result;
}

export function scanKey(a: Arena, scan: Scan, i: number, view: DataView): string {
  const read = a.leafKey, p = scan.leaves[i];
  if (read !== native.leafKey) return Reflect.apply(read, a, [p, view]);
  return text(a, scan, scan.keys, i, p, view);
}

export function orderedValue(a: Arena, type: string, scan: Scan, i: number, view: DataView): any {
  const p = scan.leaves[i];
  if (type !== 'string') return a.leafValue(type, p, 4, view);
  const read = a.leafValue;
  if (read !== native.leafValue) return Reflect.apply(read, a, [type, p, 4, view]);
  const decode = a.decodeAt;
  if (decode !== native.decodeAt) {
    return Reflect.apply(decode, a, [type, p + 20 + view.getUint32(p + 8, true), view.getUint32(p + 12, true) - 4]);
  }
  return text(a, scan, scan.values, i, p, view);
}
