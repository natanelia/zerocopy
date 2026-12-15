import { expect, test } from 'vitest';
import { scanFor } from './shared-scan';
import { Arena, arenaOf, HEAP_START } from './arena';
import { SharedOrderedMap, SharedQueue, SharedSortedMap, getWorkerData, initWorker } from './shared';

function ordered() {
  let map = new SharedOrderedMap('string', 0, 0, 0, 0, new Arena());
  for (let i = 0; i < 256; i++) map = map.set('key/' + i, '文/' + i);
  return map.delete('key/12').set('key/12', 'new').set('key/13', 'updated');
}

function pairs(map: SharedOrderedMap<'string'>) {
  const result: [string, string][] = [];
  map.forEach((v, k) => result.push([k, v]));
  return result;
}

test('repeated ordered scans retain order across cancellation, forks, growth and reentry', () => {
  const map = ordered(), a = arenaOf(map), expected = [...map.entries()];
  expect(pairs(map)).toEqual(expected);
  expect(() => map.forEach(() => { throw new Error('stop'); })).toThrow('stop');
  for (let i = 0; i < 3; i++) expect(pairs(map)).toEqual(expected);
  const fork = map.set('key/12', 'fork').delete('key/13');
  const seen: [string, string][] = [];
  map.forEach((value, key) => {
    seen.push([key, value]);
    if (seen.length === 3) {
      a.alloc(a.memory.buffer.byteLength);
      expect(pairs(fork)).toEqual([...fork.entries()]);
    }
  });
  expect(seen).toEqual(expected);
  expect(pairs(map)).toEqual(expected);
});

test('warm scans follow replacements during traversal without retaining custom results', () => {
  const map = ordered(), a = arenaOf(map), expected = [...map.entries()];
  for (let i = 0; i < 4; i++) pairs(map);
  const seen: [string, string][] = [];
  map.forEach((v, k) => {
    seen.push([k, v]);
    if (seen.length === 1) {
      a.leafKey = () => 'changed key';
      a.leafValue = () => 'changed value';
    }
  });
  expect(seen[0]).toEqual(expected[0]);
  expect(seen.slice(1)).toEqual(expected.slice(1).map(() => ['changed key', 'changed value']));
  Reflect.deleteProperty(a, 'leafKey');
  Reflect.deleteProperty(a, 'leafValue');
  expect(pairs(map)).toEqual(expected);
});

test.each([false, true])('natural keys and membership stay isolated on reader snapshots (copy=%s)', async copy => {
  let source = new SharedSortedMap('number', undefined, 0, 0, new Arena());
  for (let i = 0; i < 256; i++) source = source.set('界/' + i, i);
  source = source.set('\ud800', -0).set('nan', NaN);
  const fork = source.delete('界/1').set('\ufffd', 7);
  const { first, next } = await initWorker(getWorkerData({ first: source, next: fork }, { copy }));
  const a = arenaOf(first), before = a.buf.slice(HEAP_START, a.used);
  for (const map of [first, next, first]) {
    const expected = [...map.entries()].map(([k]) => k);
    expect([...map.keys()]).toEqual(expected);
    const partial = map.keys();
    partial.next(); partial.return(undefined);
    for (let i = 0; i < 3; i++) expect([...map.keys()]).toEqual(expected);
    const cursor = map.keys();
    expect(cursor.next().value).toBe(expected[0]);
    a.leafKey = () => 'changed';
    expect(cursor.next().value).toBe('changed');
    Reflect.deleteProperty(a, 'leafKey');
    expect([...cursor]).toEqual(expected.slice(2));
    expect(map.has('界/1')).toBe(map === first);
    expect(map.has('\ud800')).toBe(true);
    expect(map.get('\ufffd')).toBe(map === first ? -0 : 7);
    expect(map.has('nan')).toBe(true);
    expect(map.get('nan')).toBeNaN();
  }
  expect(a.buf.slice(HEAP_START, a.used)).toEqual(before);
});

test('queue fronts are snapshot-local and still use the current decoder', () => {
  const a = new Arena();
  let queue = new SharedQueue('number', 0, 0, 0, undefined, a).enqueue(-0).enqueue(NaN);
  const small = queue;
  for (let i = 0; i < 96; i++) queue = queue.enqueue(i);
  for (const q of [small, queue]) {
    expect(q.peek()).toBe(-0);
    a.alloc(a.memory.buffer.byteLength);
    const next = q.dequeue();
    expect(next.peek()).toBeNaN();
    expect(q.peek()).toBe(-0);
    a.decode = () => 71;
    expect(q.peek()).toBe(71);
    Reflect.deleteProperty(a, 'decode');
    expect(q.peek()).toBe(-0);
  }
});

test('repeated scans bound retained text and exclude custom reader results', () => {
  let map = ordered();
  const a = arenaOf(map);
  map = map.set('huge', 'x'.repeat(262145));
  const expected = [...map.entries()];
  expect(pairs(map)).toEqual(expected);
  a.decodeAt = () => 'override';
  expect(pairs(map).every(([, value]) => value === 'override')).toBe(true);
  Reflect.deleteProperty(a, 'decodeAt');
  expect(pairs(map)).toEqual(expected);
  const scan = scanFor(a, map, 'insertion')!;
  expect(scan.ready).toBe(true);
  expect(scan.chars).toBeLessThanOrEqual(262144);
  expect(scan.values[map.size - 1]).toBeUndefined();
  expect(scanFor(a, map, 'radix')).toBeUndefined();
  expect(scanFor(a, { size: 16385 }, 'insertion')).toBeUndefined();
  const fork = map.delete('huge');
  pairs(fork);
  expect(scanFor(a, map, 'insertion')).toBeUndefined();
});

test('ordered and sorted scans respect legacy count mismatches and changing comparator order', () => {
  const original = ordered(), a = arenaOf(original);
  const legacy = SharedOrderedMap.fromWorkerData({ ...original.toWorkerData(), size: 100 }, a);
  let sorted = new SharedSortedMap('number'), reverse = false;
  let custom = new SharedSortedMap('number', (x, y) => (x < y ? -1 : x > y ? 1 : 0) * (reverse ? -1 : 1));
  for (const [i, key] of [...original.keys()].entries()) {
    sorted = sorted.set(key, i);
    custom = custom.set(key, i);
  }
  const short = SharedSortedMap.fromWorkerData({ ...sorted.toWorkerData(), size: 100 }, arenaOf(sorted));
  const keys = [...sorted.keys()];
  for (let i = 0; i < 4; i++) {
    expect(pairs(legacy)).toEqual([...original.entries()]);
    expect([...short.keys()]).toEqual(keys);
    reverse = !reverse;
    expect([...custom.keys()]).toEqual(reverse ? [...keys].reverse() : keys);
  }
});

test('queue block cursor tracks offsets, root changes, memory growth and injected kernels', () => {
  const a = new Arena();
  let base = new SharedQueue('number', 0, 0, 0, undefined, a);
  for (let i = 0; i < 65; i++) base = base.enqueue(i);
  let left = base, right = base;
  a.alloc(a.memory.buffer.byteLength + 65536);
  for (let i = 65; i < 200; i++) {
    left = left.enqueue(i);
    right = right.enqueue(-i);
  }
  for (let i = 0; i < 200; i++) {
    expect(left.peek()).toBe(i);
    expect(right.peek()).toBe(i < 65 ? i : -i);
    left = left.dequeue();
    right = right.dequeue();
  }
  expect(base.peek()).toBe(0);
  Object.defineProperty(a, 'wasm', { value: { ...a.wasm, vecGet: () => 123 } });
  expect(base.peek()).toBe(123);
});
