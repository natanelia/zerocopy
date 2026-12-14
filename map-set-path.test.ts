import { describe, it, expect } from 'vitest';
import { Arena, arenaOf } from './arena';
import { SharedMap, resetMap } from './shared-map';
import { SharedSortedMap } from './shared-sorted-map';
import { SharedOrderedMap } from './shared-ordered-map';
import { SharedList } from './shared-list';

function attached<T extends string>(map: SharedMap<T>): SharedMap<T> {
  const a = arenaOf(map);
  return SharedMap.fromWorkerData(map.root, map.valueType, map.size,
    new Arena({ memory: a.memory, used: a.used, readOnly: true }));
}
function content(map: SharedMap<any>) { return [...map.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0); }

// The directory is writer-private. These checks always use actual stored values,
// including separate read-only instances that have no writer cache.
describe('scalar map write path', () => {
  it('preserves ordered positions across collisions, forks, overwrites and reinsertion', () => {
    const first = new SharedOrderedMap('number').set('costarring', 1).set('center', 2).set('liquid', 3);
    const a = arenaOf(first), before = a.buf.slice(65536, a.used);
    const left = first.set('liquid', 4).set('costarring', 5);
    const right = first.set('costarring', 6).set('liquid', 7);
    const moved = right.delete('costarring').set('costarring', 8);
    expect([left.head, left.tail, right.head, right.tail]).toEqual([first.head, 3, first.head, 3]);
    expect(moved.tail).toBe(4);
    const reader = new Arena({ memory: a.memory, used: a.used, readOnly: true });
    const entries = (m: typeof first) => [...SharedOrderedMap.fromWorkerData(m.toWorkerData(), reader).entries()];
    expect(entries(first)).toEqual([['costarring', 1], ['center', 2], ['liquid', 3]]);
    expect(entries(left)).toEqual([['costarring', 5], ['center', 2], ['liquid', 4]]);
    expect(entries(right)).toEqual([['costarring', 6], ['center', 2], ['liquid', 7]]);
    expect(entries(moved)).toEqual([['center', 2], ['liquid', 7], ['costarring', 8]]);
    expect(a.buf.slice(65536, 65536 + before.length)).toEqual(before);
  });

  it('skips identical writes only for the matching root, key and primitive value', () => {
    for (const map of [new SharedOrderedMap('number'), new SharedSortedMap('number')]) {
      const base = map.set('field', -0), a = arenaOf(base), before = a.used;
      expect(base.set('field', -0)).toBe(base);
      expect(a.used).toBe(before);
      const changed = base.set('field', 0);
      expect(changed.get('field')).toBe(0);
      expect(base.get('field')).toBe(-0);
      const nan = changed.set('field', NaN);
      expect(nan.set('field', NaN)).toBe(nan);
      expect(base.set('other', NaN).get('field')).toBe(-0);
      expect(() => base.set(undefined as never, -0)).toThrow(TypeError);
      const reader = new Arena({ memory: a.memory, used: a.used, readOnly: true });
      const attached = nan instanceof SharedSortedMap ? SharedSortedMap.fromWorkerData(nan.toWorkerData(), reader)
        : SharedOrderedMap.fromWorkerData(nan.toWorkerData(), reader);
      expect(attached.get('field')).toBeNaN();
      expect(() => attached.set('field', NaN)).toThrow(/read-only/);
    }
  });

  it('deletes only the requested leaf across colliding keys, overwrites and oversized keys', () => {
    resetMap();
    const before = new SharedMap('number').set('costarring', 1).set('liquid', 2);
    const a = arenaOf(before), stale = a.find(before.root, 'liquid');
    const after = before.set('liquid', 3);
    expect(a.wasm.mapDeleteLeaf(after.root, stale)).toBe(after.root);
    expect(a.wasm.mapDeleteLeaf(after.root, a.find(after.root, 'liquid'))).toBe(a.find(after.root, 'costarring'));
    const key = '🙂'.repeat(13000);
    const large = after.set(key, 4);
    expect(content(large.delete(key))).toEqual(content(after));
    expect(large.get(key)).toBe(4);
    expect(before.get('liquid')).toBe(2);
  });

  it('preserves every retained root while adding and replacing distinct keys', () => {
    resetMap(); let map = new SharedMap('number');
    const saved: { map: SharedMap<'number'>; expected: Map<string, number> }[] = [];
    const model = new Map<string, number>();
    for (let i = 0; i < 2400; i++) {
      const key = `key${(i * 73) % 997}`, value = i + 0.25;
      map = map.set(key, value); model.set(key, value);
      expect(map.size).toBe(model.size);
      if (i % 97 === 0) saved.push({ map, expected: new Map(model) });
    }
    for (const { map: old, expected } of saved) {
      expect(content(attached(old))).toEqual([...expected].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
      expect(Object.isFrozen(old)).toBe(true);
      expect(arenaOf(old).wasm.mapSize(old.root)).toBe(old.size);
    }
  });

  it('does not change any old payload byte', () => {
    resetMap(); let base = new SharedMap('string');
    for (let i = 0; i < 2048; i++) base = base.set(`key${i}`, `value${i}`);
    const a = arenaOf(base), end = a.used, bytes = a.buf.slice(65536, end);
    let next = base;
    for (let i = 0; i < 2048; i++) next = next.set(`key${(i * 31) % 2048}`, `changed${i}`);
    expect(a.buf.slice(65536, end)).toEqual(bytes);
    expect(attached(base).get('key31')).toBe('value31');
    expect(attached(next).get('key31')).toBe('changed1');
  });

  it('keeps the compact allocation bound without allocating another index', () => {
    resetMap(); let map = new SharedMap('string'); const a = arenaOf(map);
    for (let i = 0; i < 10000; i++) map = map.set(`key${i}`, `val${i}`);
    // Same allocation as the previous compact-layout engine for this input.
    expect(a.used - 65536).toBe(979744);
    expect(a.memory.buffer.byteLength).toBe(1048576);
    expect(attached(map).size).toBe(10000);
  });

  it('falls back for forks, scalar writes after bulk updates, and deletions', () => {
    resetMap(); let base = new SharedMap('number');
    for (let i = 0; i < 512; i++) base = base.set(`k${i}`, i);
    const branch = base.set('left', 1).set('left2', 2);
    const other = base.set('right', 3).set('right2', 4);
    const bulk = base.setMany([['k1', -1], ['batch', 8]]).set('k2', -2);
    const removed = branch.delete('k3').set('k4', -4);
    for (const map of [branch, other, bulk, removed]) {
      expect(content(attached(map))).toEqual(content(map));
      expect(arenaOf(map).wasm.mapSize(map.root)).toBe(map.size);
    }
    expect(base.get('k1')).toBe(1); expect(base.has('left')).toBe(false);
    expect(other.has('left')).toBe(false); expect(branch.has('right')).toBe(false);
    expect(removed.has('k3')).toBe(false); expect(branch.get('k3')).toBe(3);
    expect(bulk.get('k2')).toBe(-2);
  });

  it('handles two maps, an ordered map, and a list in the same writer arena', () => {
    const a = new Arena();
    let first = new SharedMap('number', 0, 0, a), second = new SharedMap('string', 0, 0, a);
    let ordered = new SharedOrderedMap('number', 0, 0, 0, 0, a);
    let list = new SharedList('number', 0, 0, 0, a);
    for (let i = 0; i < 200; i++) {
      first = first.set(`a${i}`, i); second = second.set(`b${i}`, `b${i}`);
      ordered = ordered.set(`o${i}`, i); list = list.push(i);
    }
    expect(attached(first).get('a199')).toBe(199); expect(attached(second).get('b199')).toBe('b199');
    expect(first.size).toBe(200); expect(second.size).toBe(200);
    expect([...ordered.keys()]).toEqual(Array.from({ length: 200 }, (_, i) => `o${i}`));
    expect(list.toArray()).toEqual(Array.from({ length: 200 }, (_, i) => i));
  });

  it('compares full keys for exact hash collisions', () => {
    resetMap(); let base = new SharedMap('string').set('costarring', 'a').set('liquid', 'b');
    for (let i = 0; i < 1000; i++) base = base.set(`k${i}`, `v${i}`);
    const next = base.set('costarring', 'changed-a').set('liquid', 'changed-b');
    const reader = attached(next);
    expect(reader.get('costarring')).toBe('changed-a'); expect(reader.get('liquid')).toBe('changed-b');
    expect(base.get('costarring')).toBe('a'); expect(base.get('liquid')).toBe('b');
    expect(next.size).toBe(base.size);
  });

  it.each(Array.from({ length: 18 }, (_, i) => i))('checks exact short-key bytes at length %i', length => {
    resetMap(); const key = 'a'.repeat(length), other = length ? 'a'.repeat(length - 1) + 'b' : 'b';
    const base = new SharedMap('string').set(key, 'first').set(other, 'other');
    const next = base.set(key, 'second');
    expect(attached(next).get(key)).toBe('second'); expect(attached(next).get(other)).toBe('other');
    expect(base.get(key)).toBe('first'); expect(next.size).toBe(2);
  });

  it('preserves Unicode replacement semantics and empty keys and values', () => {
    resetMap(); const base = new SharedMap('string').set('', '').set('🙂路', '中文').set('\ud800', 'a');
    const next = base.set('\ufffd', 'b').set('🙂路', '🙂');
    expect(next.size).toBe(3); expect(attached(next).get('\ud800')).toBe('b');
    expect(attached(next).get('')).toBe(''); expect(base.get('🙂路')).toBe('中文');
  });

  it('keeps size correct after large-record fallbacks and memory growth', () => {
    resetMap(); let map = new SharedMap('string');
    for (let i = 0; i < 300; i++) map = map.set(`k${i}`, 'v');
    const base = map, key = '界'.repeat(20000);
    map = map.set(key, 'large').set('k1', '🙂'.repeat(20000)).set('after', 'ok').set(key, 'changed');
    expect(map.size).toBe(302); expect(arenaOf(map).wasm.mapSize(map.root)).toBe(302);
    expect(attached(map).get(key)).toBe('changed'); expect(attached(map).get('after')).toBe('ok');
    expect(base.get('k1')).toBe('v');
  });

  it('keeps old handles valid after reset and interleaved object serialization', () => {
    const a = new Arena(); let map = new SharedMap('number', 0, 0, a).set('old', 1);
    const objects = new SharedMap('object', 0, 0, a);
    const object = { toJSON() { map = map.set('reentry', 2); return { value: 3 }; } };
    const next = objects.set('object', object); resetMap(); map = map.set('after', 4);
    expect(attached(map).size).toBe(3); expect(next.get('object')).toEqual({ value: 3 });
    expect(Object.isFrozen(next.get('object'))).toBe(true);
  });

  it('preserves numeric special values and no-op cache behavior', () => {
    resetMap(); let map = new SharedMap('number').set('nan', NaN).set('zero', -0).set('inf', Infinity);
    expect(Object.is(map.get('zero'), -0)).toBe(true);
    const same = map.set('zero', -0); expect(same).toBe(map);
    map = map.set('zero', 0).set('inf', -Infinity);
    const reader = attached(map);
    expect(Object.is(reader.get('zero'), 0)).toBe(true); expect(reader.get('nan')).toBeNaN();
    expect(reader.get('inf')).toBe(-Infinity); expect(map.size).toBe(3);
  });

  it('invalidates partial writer hints after allocation failure', () => {
    const memory = new WebAssembly.Memory({ initial: 2, maximum: 2, shared: true });
    const a = new Arena({ memory }); let base = new SharedMap('number', 0, 0, a);
    for (let i = 0; i < 64; i++) base = base.set(`key${i}`, i);
    const end = a.used, old = a.buf.slice(65536, end);
    // Test-only fault injection: leave room for the leaf, but not its path.
    // Restore only unpublished allocation space after the failed call.
    a.wasm.setHeapEnd(memory.buffer.byteLength - 36);
    expect(() => base.set('key10', -99)).toThrow();
    a.wasm.setHeapEnd(end);
    const hash = (key: string) => { let h = 2166136261; for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h & 255; };
    let recovery = ''; for (let i = 0; ; i++) { recovery = `recovery${i}`; if (hash(recovery) === hash('key10')) break; }
    const next = base.set(recovery, 777), reader = attached(next);
    expect(reader.get('key10')).toBe(10); expect(reader.get(recovery)).toBe(777); expect(next.size).toBe(65);
    expect(a.buf.slice(65536, end)).toEqual(old);
  });

  it('rejects writes through attached readers and rejects invalid primitive values', () => {
    resetMap(); const map = new SharedMap('number').set('a', 1), reader = attached(map);
    expect(() => reader.set('a', 1)).toThrow(/read-only/);
    expect(() => map.set(7 as any, 2)).toThrow(TypeError);
    expect(() => map.set('a', 'bad' as any)).toThrow(TypeError);
    expect(() => new SharedMap('string').set('a', 7 as any)).toThrow(TypeError);
    expect(map.size).toBe(1); expect(map.get('a')).toBe(1);
  });
});

it('avoids repeated numeric writes before the first read and keeps forks isolated', () => {
  const arena = new Arena(), empty = new SharedMap('number', 0, 0, arena);
  const a = empty.set('costarring', NaN), end = arena.used;
  expect(a.set('costarring', NaN)).toBe(a);
  expect(arena.used).toBe(end);
  const b = a.set('liquid', NaN).set('costarring', -0);
  expect(b.size).toBe(2);
  expect(b.set('costarring', -0)).toBe(b);
  const c = b.set('costarring', 0);
  expect(attached(c).get('costarring')).toBe(0);
  expect(attached(b).get('costarring')).toBe(-0);
  expect(attached(a).get('costarring')).toBeNaN();
  expect(() => attached(c).set('costarring', 0)).toThrow(/read-only/);
  expect(a.set('costarring', 0).get('costarring')).toBe(0);
  expect(() => c.set(undefined as never, 0)).toThrow(TypeError);
});

it('keeps read-after-write hits and repeated misses local to each root', () => {
  const source = new SharedMap('number', 0, 0, new Arena()).set('costarring', 1);
  const before = arenaOf(source).used;
  for (let i = 0; i < 5; i++) {
    expect(source.get('liquid')).toBeUndefined();
    expect(source.has('liquid')).toBe(false);
    expect(source.get('costarring')).toBe(1);
  }
  expect(arenaOf(source).used).toBe(before);
  const next = source.set('liquid', -0), fork = source.set('liquid', 7);
  const removed = next.delete('liquid'), reader = attached(next);
  for (const map of [source, next, removed, fork, reader, removed, source, reader]) {
    const value = map === source || map === removed ? undefined : map === fork ? 7 : -0;
    expect(map.get('liquid')).toBe(value);
    expect(map.has('liquid')).toBe(value !== undefined);
    expect(map.get('costarring')).toBe(1);
  }
  const empty = source.delete('costarring');
  expect(empty.get('costarring')).toBeUndefined();
  expect(removed.set('liquid', 2).get('liquid')).toBe(2);
  expect(() => reader.set('liquid', -0)).toThrow(/read-only/);
});

it('matches only the submitted numeric key across normalization, forks and growth', () => {
  const a = new Arena(), root = new SharedMap('number', 0, 0, a);
  const first = root.set('\ud800', -0);
  expect(first.get('\ud800')).toBe(-0);
  expect(first.get('\ufffd')).toBe(-0);
  const second = first.set('\ufffd', NaN);
  expect(second.get('\ud800')).toBeNaN();
  a.memory.grow(1);
  expect(first.get('\ufffd')).toBe(-0);
  expect(second.get('\ufffd')).toBeNaN();
  expect(() => second.get(undefined as never)).toThrow(TypeError);
  const other = root.set('different', 3);
  expect(other.get('\ufffd')).toBeUndefined();
  expect(first.get('different')).toBeUndefined();
  expect(attached(other).get('different')).toBe(3);
});

it('shares the fast numeric read path across radix and hash roots without crossing snapshots', () => {
  const a = new Arena();
  const base = new SharedSortedMap('number', undefined, 0, 0, a).set('key', 1).set('\ud800', -0);
  expect(base.get('key')).toBe(1);
  expect(base.get('\ufffd')).toBe(-0);
  const fork = base.set('\ufffd', 11), removed = fork.delete('key');
  const other = new SharedMap('number', 0, 0, a).set('key', NaN);
  const before = a.used;
  for (let i = 0; i < 4; i++) {
    expect(base.get('\ud800')).toBe(-0);
    expect(removed.get('key')).toBeUndefined();
    expect(fork.get('\ud800')).toBe(11);
    expect(other.get('key')).toBeNaN();
    expect(fork.get('key')).toBe(1);
  }
  expect(a.used).toBe(before);
});

it('splits radix paths before and inside a common prefix without changing retained roots', () => {
  const common = '界'.repeat(12);
  const keys = ['ab', 'aba', 'abb', 'abc', 'abcf', 'abcdef', 'a', '', 'z', 'a\0', common, common + '0', common + '1', '届'];
  let map = new SharedSortedMap('number', undefined, 0, 0, new Arena());
  const retained = keys.map((key, i) => map = map.set(key, i));
  const fork = map.set('aba', -1).delete('ab').set('ab', -2);
  expect(fork.get('aba')).toBe(-1);
  expect(fork.get('ab')).toBe(-2);
  expect(fork.size).toBe(keys.length);
  for (const [index, snapshot] of retained.entries()) {
    expect(snapshot.size).toBe(index + 1);
    expect([...snapshot.keys()]).toEqual(keys.slice(0, index + 1).sort());
    for (const [i, key] of keys.entries()) expect(snapshot.get(key)).toBe(i <= index ? i : undefined);
  }
});
