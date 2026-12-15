import { expect, test } from 'vitest';
import { RecordMap, type RecordSchema } from './records';

const schema = {
  title: 'string', count: 'uint32', offset: 'int32', price: 'float64',
  attributes: { enabled: 'boolean', tags: ['string'] },
  notes: ['nullable', [{ text: 'string', rank: ['nullable', 'int32'] }]],
} as const;
const item = (count = 0) => ({
  title: '🪷東京\0\udc00', count, offset: -2147483648, price: -0,
  attributes: { enabled: true, tags: ['same', 'same', ''] },
  notes: [{ text: 'é', rank: null }, { text: '', rank: -7 }],
});

test('owned schema and inputs, exact scalar values, frozen results and lazy array views', () => {
  const source = item(0xffffffff), shape = structuredClone(schema);
  const map = RecordMap.from(shape, [['', source]]);
  source.attributes.tags.length = 0;
  source.notes[0].text = 'changed';
  Reflect.set(shape.attributes, 'enabled', 'int32');
  expect(map.schema).toEqual(schema);
  expect(Object.isFrozen(map.schema.attributes)).toBe(true);
  const result = map.get('')!;
  expect(result).toEqual(item(0xffffffff));
  expect([result, result.notes, result.notes![0], result.attributes, result.attributes.tags].every(Object.isFrozen)).toBe(true);
  const view = map.getView('')!;
  expect(view.equals('title', item().title)).toBe(true);
  expect(view.equals('count', 0xffffffff)).toBe(true);
  expect(view.get('attributes').equals('enabled', false)).toBe(false);
  expect(view.get('attributes').get('tags').toArray()).toEqual(['same', 'same', '']);
  expect(view.get('notes')!.at(0)!.equals('rank', null)).toBe(true);
  expect(view.get('notes')!.at(1)!.get('rank')).toBe(-7);
  expect(view.get('notes')!.length).toBe(2);
  for (const index of [-1, 2, 0.1, NaN]) expect(view.get('notes')!.at(index)).toBeUndefined();
  expect(view.toObject()).toEqual(result);
  const changed = map.set('', { ...item(), price: NaN, notes: null });
  expect(changed.getView('')!.get('notes')).toBeNull();
  expect(changed.get('')!.price).toBeNaN();
  expect(map.get('')!.price).toBe(-0);
  expect(map.getView('absent')).toBeUndefined();
});

test('colliding keys, unusual names, long strings, nested arrays and last write wins', () => {
  const huge = '🙂\u0000\ud800'.repeat(20000);
  const shape = { ['__proto__']: 'string', constructor: [['string']] } as const;
  const row = (id: string) => ({ ['__proto__']: id, constructor: [[huge, 'ok'], [], [id]] });
  // costarring and liquid have the same FNV-1a hash.
  const keys = ['costarring', 'liquid', '__proto__', 'a', 'a\0', huge];
  const map = RecordMap.from(shape, [['a', row('old')], ...keys.map(key => [key, row(key)] as const)]);
  const reader = RecordMap.fromWorkerData(structuredClone(map.toWorkerData()));
  expect(reader.size).toBe(keys.length);
  for (const key of keys) {
    expect(reader.get(key)).toEqual(row(key));
    expect(reader.getView(key)!.get('constructor').at(0)!.at(0)).toBe(huge);
    expect(reader.getView(key)!.equals('__proto__', key)).toBe(true);
  }
  expect(reader.get('absent')).toBeUndefined();
  expect(new Set(reader.keys())).toEqual(new Set(keys));
});

test('field and schema violations fail atomically', () => {
  const map = RecordMap.from(schema, [['safe', item()]]);
  for (const value of [
    {}, null, { ...item(), extra: 0 }, { ...item(), title: undefined },
    { ...item(), attributes: { enabled: 1, tags: [] } }, { ...item(), notes: [null] },
    { ...item(), attributes: { enabled: true, tags: Array(2) } },
    ...[-1, 0x100000000, NaN, 1.2, Infinity].map(count => item(count)),
    ...[2147483648, -2147483649].map(offset => ({ ...item(), offset })),
  ]) expect(() => map.setMany([['safe', item(1)], ['bad', value as any]])).toThrow();
  expect(map.get('safe')).toEqual(item());
  expect(map.size).toBe(1);
  const cyclic: Record<string, RecordSchema> = {};
  cyclic.loop = cyclic;
  for (const invalid of [null, {}, [], { x: 'bigint' }, { x: [] }, { x: ['bad', 'boolean'] }, cyclic]) {
    expect(() => RecordMap.from(invalid as any)).toThrow();
  }
  expect(() => map.has(0 as any)).toThrow();
  expect(() => map.set(null as any, item())).toThrow();
});

test('shared snapshots are self-contained, retain deletions and keep older views alive', () => {
  const old = RecordMap.from(schema, Array.from({ length: 64 }, (_, i) => [String(i), item(i)] as const));
  const held = old.getView('3')!;
  const next = old.deleteMany(['2', '2', 'absent']).set('3', item(100));
  const snapshot = next.toWorkerData();
  expect(snapshot.layers.length).toBeGreaterThan(1);
  expect(snapshot.layers.at(-1)).toBe(old.toWorkerData().layers[0]);
  expect(snapshot.layers.every(layer => layer instanceof SharedArrayBuffer)).toBe(true);
  const attached = RecordMap.fromWorkerData(structuredClone(snapshot));
  expect(attached.readOnly).toBe(true);
  expect(attached.has('2')).toBe(false);
  expect(attached.getView('2')).toBeUndefined();
  expect(attached.get('2')).toBeUndefined();
  expect(attached.get('3')).toEqual(item(100));
  expect(attached.size).toBe(63);
  expect(held.get('count')).toBe(3);
  expect(old.has('2')).toBe(true);
  expect(() => attached.set('1', item())).toThrow(/read-only/);
  expect(() => attached.delete('1')).toThrow(/read-only/);
  expect(() => attached.compact()).toThrow(/read-only/);
  expect(next.compact().toWorkerData().layers).toHaveLength(1);
  expect(next.deleteMany(next.keys()).size).toBe(0);
  expect(next.delete('missing')).toBe(next);
});

test('copies are isolated, mismatched headers, schema and transport are rejected', () => {
  const map = RecordMap.from(schema, [['x', item()]]);
  const copy = map.toWorkerData({ copy: true });
  const attached = RecordMap.fromWorkerData(copy);
  expect(copy.layers[0]).toBeInstanceOf(ArrayBuffer);
  new Uint32Array(copy.layers[0]).fill(0);
  expect(attached.get('x')).toEqual(item());
  expect(map.get('x')).toEqual(item());
  expect(() => RecordMap.fromWorkerData(copy)).toThrow();
  const desc = map.toWorkerData();
  for (const bad of [
    { format: 'unknown' }, { schema: { ...schema, count: 'int32' } }, { copy: true },
    { layers: [new SharedArrayBuffer(4)] }, { layers: new Array(33).fill(desc.layers[0]) },
  ]) expect(() => RecordMap.fromWorkerData({ ...desc, ...bad } as any)).toThrow();
  const empty = RecordMap.fromWorkerData(RecordMap.from(schema).toWorkerData());
  expect(empty.size).toBe(0);
  expect(empty.get('x')).toBeUndefined();
});

test('mixed writes, deletions, reinsertions, compaction and reattachment agree with Map', () => {
  const expected = new Map<string, { n: number }>();
  let state = 12345;
  const random = () => (state = Math.imul(state, 1664525) + 1013904223 >>> 0);
  let map = RecordMap.from({ n: 'uint32' });
  for (let i = 0; i < 1200; i++) {
    const keys = Array.from({ length: 1 + random() % 8 }, () => String(random() % 109));
    if (random() % 3) {
      const pairs = keys.map(key => [key, { n: random() }] as const);
      for (const [k, v] of pairs) expected.set(k, v);
      map = map.setMany(pairs);
    } else {
      for (const key of keys) expected.delete(key);
      map = map.deleteMany(keys);
    }
    expect(map.size).toBe(expected.size);
    if (i % 157 === 0) map = map.compact();
    if (i % 19 === 0 || i === 1199) {
      const attached = RecordMap.fromWorkerData(structuredClone(map.toWorkerData()));
      expect(new Map(attached)).toEqual(expected);
      expect([...attached.values()]).toEqual(Array.from(attached.keys(), key => expected.get(key)));
    }
  }
});

test('rejects sparse array lengths before reserving space and refuses unknown fields', () => {
  const map = RecordMap.from({ items: ['string'] });
  expect(() => map.set('x', { items: new Array(0xffffffff) })).toThrow(TypeError);
  expect(() => map.set('x', Object.assign({ items: [] }, { [Symbol('extra')]: 2 }))).toThrow(TypeError);
  const value = Object.create(null);
  value.items = ['a', 'b'];
  expect(map.set('x', value).get('x')).toEqual({ items: ['a', 'b'] });
});

test('invalid hash slots and out-of-range offsets fail on access', () => {
  const original = RecordMap.from({ tags: ['string'], name: 'string' }, [['x', { tags: ['a'], name: 'x' }]]);
  function corrupt(part: 'slot' | 'key' | 'array' | 'string') {
    const desc = original.toWorkerData({ copy: true });
    const words = new Uint32Array(desc.layers[0]);
    const index = 7 + Math.ceil(words[6] / 2);
    const slot = words[index] ? index : index + 1;
    const row = words[slot];
    words[{ slot, key: row, array: row + 1, string: row + 2 }[part]] = 0xffffffff;
    return RecordMap.fromWorkerData(desc);
  }
  for (const part of ['slot', 'key', 'array', 'string'] as const) {
    expect(() => corrupt(part).get('x')).toThrow(/Invalid RecordMap snapshot/);
  }
});

test('private buffers work without shared memory and transport requires explicit copying', () => {
  const shared = Object.getOwnPropertyDescriptor(globalThis, 'SharedArrayBuffer')!;
  try {
    Object.defineProperty(globalThis, 'SharedArrayBuffer', { configurable: true, value: undefined });
    const map = RecordMap.from({ id: 'uint32' }, [['x', { id: 42 }]]);
    expect(map.get('x')!.id).toBe(42);
    expect(() => map.toWorkerData()).toThrow(/copy/);
    expect(RecordMap.fromWorkerData(map.toWorkerData({ copy: true })).getView('x')!.get('id')).toBe(42);
  } finally {
    Object.defineProperty(globalThis, 'SharedArrayBuffer', shared);
  }
});
