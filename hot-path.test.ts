import { describe, it, expect } from 'vitest';
import { SharedMap, SharedList, SharedLinkedList, SharedDoublyLinkedList, SharedOrderedMap, SharedSortedMap, SharedStack, getWorkerData, initWorker, compact } from './shared';
import { Arena, arenaOf, HEAP_START } from './arena';

describe('bounded hot paths preserve immutable snapshots', () => {
  for (const C of [SharedMap, SharedOrderedMap, SharedSortedMap] as const) {
    for (const type of ['string', 'number', 'boolean'] as const) {
      it(`${C.name} ${type}: cached hits, misses, empty roots and forks`, () => {
        const original: any = new C(type);
        const first = type === 'string' ? 'one' : type === 'number' ? 1 : true;
        const second = type === 'string' ? 'two' : type === 'number' ? 2 : false;
        const a = original.set('key', first), b = a.set('key', second), deleted = b.delete('key');
        const fork = a.set('other', second);
        for (let i = 0; i < 50; i++) {
          expect(b.get('key')).toBe(second); expect(b.has('key')).toBe(true);
          expect(original.get('key')).toBeUndefined(); expect(original.has('key')).toBe(false);
          expect(a.get('key')).toBe(first); expect(fork.get('key')).toBe(first);
          expect(deleted.get('key')).toBeUndefined(); expect(deleted.has('key')).toBe(false);
        }
        const owner = arenaOf(a), before = owner.used;
        a.get('key'); expect(a.set('key', first)).toBe(a);
        expect(owner.used).toBe(before);
        expect(Object.isFrozen(a)).toBe(true);
      });
    }
  }
  it('keeps NaN, negative zero, zero and missing values distinct', () => {
    const a = new SharedMap('number').set('key', NaN);
    const b = a.set('key', -0), c = b.set('key', 0);
    for (let i = 0; i < 50; i++) {
      expect(Object.is(b.get('key'), -0)).toBe(true);
      expect(Number.isNaN(a.get('key'))).toBe(true);
      expect(Object.is(c.get('key'), 0)).toBe(true);
      expect(c.get('missing')).toBeUndefined();
    }
    b.get('key'); expect(b.set('key', 0)).not.toBe(b);
  });
  it('uses the right codec and ordered prefix in one shared arena', () => {
    const source = new Arena();
    const map = new SharedMap('string', 0, 0, source).set('key', 'plain');
    const ordered = new SharedOrderedMap('string', 0, 0, 0, 0, source).set('key', 'ordered');
    const number = new SharedMap('number', 0, 0, source).set('key', 123);
    for (let i = 0; i < 20; i++) {
      expect(map.get('key')).toBe('plain'); expect(ordered.get('key')).toBe('ordered'); expect(number.get('key')).toBe(123);
    }
  });
  it('does not cache an outer result under a fork read during decoding', () => {
    const owner = new Arena();
    const first = new SharedSortedMap('string', undefined, 0, 0, owner).set('key', 'first');
    const fork = first.set('key', 'fork');
    const decode = owner.leafValue.bind(owner);
    owner.leafValue = (...args) => {
      owner.leafValue = decode;
      expect(fork.get('key')).toBe('fork');
      return decode(...args);
    };
    expect(first.get('key')).toBe('first');
    expect(fork.get('key')).toBe('fork');
    expect(first.get('key')).toBe('first');
  });
  it('reads oversized sorted keys without retaining them in a second cache', async () => {
    const long = 'x'.repeat(131073);
    const map = new SharedSortedMap('number').set(long, 1).set('🙂', 2);
    const { reader } = await initWorker(getWorkerData({ reader: map }, { copy: false }));
    expect(reader.get(long)).toBe(1);
    expect(reader.get('🙂')).toBe(2);
    expect(reader.get(long + 'x')).toBeUndefined();
    const arena = arenaOf(reader) as any;
    expect(arena.reads.slots.has(long)).toBe(false);
    expect(arena.keys).toBeUndefined(); // No second key cache, including on the writer.
    expect((arenaOf(map) as any).keys).toBeUndefined();
  });
  it('falls back correctly beyond the entry and string-value budgets', () => {
    let map = new SharedMap('string');
    for (let i = 0; i < 17000; i++) map = map.set(`key${i}`, `value${i}`);
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < 17000; i++) {
      expect(map.has(`key${i}`)).toBe(true); expect(map.get(`key${i}`)).toBe(`value${i}`);
    }
    const large = 'x'.repeat(600000);
    const a = map.set('large', large), b = a.set('large', 'small');
    expect(a.get('large')).toBe(large); expect(b.get('large')).toBe('small'); expect(a.get('large')).toBe(large);
    expect(Object.keys((arenaOf(map) as any).reads).length).toBeGreaterThan(0);
    expect((arenaOf(map) as any).reads.slots.size).toBeLessThanOrEqual(16384);
    expect((arenaOf(a) as any).reads.valueBytes).toBeLessThanOrEqual(1048576);
  });
  it('handles Unicode, empty strings and the scratch boundary', () => {
    const strings = ['', 'x', 'x'.repeat(31), 'x'.repeat(32), 'x'.repeat(33), 'x'.repeat(49151), 'x'.repeat(49152), '\uFEFFstart', '中文🙂', '\ud800'];
    const encoder = new TextEncoder(), decoder = new TextDecoder('utf-8', { ignoreBOM: true });
    let map = new SharedMap('string');
    const old = [];
    for (let i = 0; i < strings.length; i++) { old.push(map); map = map.set(`k${i}`, strings[i]); }
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < strings.length; i++) {
      expect(map.get(`k${i}`)).toBe(decoder.decode(encoder.encode(strings[i]))); expect(old[i].has(`k${i}`)).toBe(false);
    }
    const unicode = map.set('🙂', '值').set('\ud800', 'replacement');
    expect(unicode.get('🙂')).toBe('值'); expect(unicode.get('\uFFFD')).toBe('replacement');
  });
  it('does not confuse full-hash collisions', () => {
    // FNV-1a collision, also covered by the original invariant suite.
    const keyA = 'costarring', keyB = 'liquid';
    const a = new SharedMap('string').set(keyA, 'A').set(keyB, 'B');
    const b = a.set(keyA, 'changed').delete(keyB);
    for (let i = 0; i < 20; i++) {
      expect(a.get(keyA)).toBe('A'); expect(a.get(keyB)).toBe('B');
      expect(b.get(keyA)).toBe('changed'); expect(b.has(keyB)).toBe(false);
    }
  });
  it('read caches do not write any shared bytes in worker attachments', async () => {
    const source = new SharedMap('string', 0, 0, new Arena()).setMany(Array.from({ length: 200 }, (_, i) => [`key${i}`, `value${i}`] as const));
    const owner = arenaOf(source), before = owner.buf.slice(HEAP_START, owner.used);
    const { map } = await initWorker<{ map: SharedMap<'string'> }>(getWorkerData({ map: source }, { copy: false }));
    for (let i = 0; i < 200; i++) { expect(map.get(`key${i}`)).toBe(`value${i}`); expect(map.has(`key${i}`)).toBe(true); }
    expect(Buffer.compare(Buffer.from(owner.buf.subarray(HEAP_START, HEAP_START + before.length)), Buffer.from(before))).toBe(0);
    expect(() => map.set('key0', 'value0')).toThrow(/read-only/);
    const next = compact(source); expect(next.get('key199')).toBe('value199'); expect(source.get('key199')).toBe('value199');
  });
  it('vector leaf hints remain correct across edits, forks and growth', () => {
    const a = new SharedList('number').pushMany(Array.from({ length: 1057 }, (_, i) => i));
    const b = a.set(31, -31).set(32, -32), c = a.push(1057);
    for (let pass = 0; pass < 3; pass++) for (let i = 0; i < 1057; i++) {
      expect(a.get(i)).toBe(i); expect(b.get(i)).toBe(i === 31 || i === 32 ? -i : i); expect(c.get(i)).toBe(i);
    }
    const visited: number[] = [];
    a.forEach((value, i) => { if (i === 0) a.pushMany(Array(20000).fill(1)); b.get(1000 - (i % 999)); visited.push(value); });
    expect(visited).toEqual(a.toArray());
  });
  it('a stack stores encoded values, not mutable caller objects', () => {
    const input = { nested: { value: 1 } };
    const a = new SharedStack('object').push(input), b = a.push({ nested: { value: 2 } });
    input.nested.value = 99;
    expect(a.peek()).toEqual({ nested: { value: 1 } }); expect(Object.isFrozen((a.peek() as any).nested)).toBe(true);
    expect(b.pop().peek()).toEqual(a.peek());
  });
});

it('numeric batch reads survive nonsequential access, growth, tails and edited forks', () => {
  const arena = new Arena(), values = Float64Array.from({ length: 4097 }, (_, i) => i === 32 ? -0 : i / 7);
  const prefix = new SharedList('number', 0, 0, 0, arena).pushMany(values.subarray(0, 31));
  const batch = prefix.pushMany(values.subarray(31));
  const fork = batch.set(32, 8).set(4096, 12).push(13);
  arena.memory.grow(2);
  for (const i of [0, 33, 31, 32, 1024, 1, 4096, 4095, 32, 64, 96]) {
    expect(batch.get(i)).toBe(values[i]);
    expect(fork.get(i)).toBe(i === 32 ? 8 : i === 4096 ? 12 : values[i]);
  }
  expect(fork.get(4097)).toBe(13);
  expect(batch.get(4097)).toBeUndefined();
  expect(prefix.toArray()).toEqual(Array.from(values.subarray(0, 31)));
});

for (const [type, value] of [['number', -0], ['string', ''], ['boolean', false]] as const) {
  it(`reuses a recent ${type} write only on the matching writable root`, async () => {
    const arena = new Arena(), empty = new SharedMap(type, 0, 0, arena);
    const first = empty.set('x', value), before = arena.used;
    expect(first.set('x', value)).toBe(first);
    expect(first.get('x')).toBe(value);
    expect(arena.used).toBe(before);
    expect((arena as any).valueMap).toBeUndefined();
    expect(() => first.set('x', {} as any)).toThrow(TypeError);
    expect(() => first.set(undefined as any, value)).toThrow(TypeError);
    const fork = empty.set('y', value);
    expect(fork.get('x')).toBeUndefined();
    expect(first.get('y')).toBeUndefined();
    expect(fork.set('x', value).size).toBe(2);
    const { reader } = await initWorker(getWorkerData({ reader: first }));
    expect(reader.get('x')).toBe(value);
    expect(() => reader.set('x', value)).toThrow(/read-only/);
  });
}

for (const C of [SharedMap, SharedOrderedMap, SharedSortedMap]) {
  it(`${C.name} stages Unicode keys and handles oversized reentrant writes`, () => {
    const start: any = new C('object'), key = '界'.repeat(16385);
    const text = '🙂'.repeat(13000);
    let sibling: any, calls = 0;
    const first = start.set(key, { n: 1 }).set('other', { n: 2 });
    const next = first.set(key, { toJSON() {
      calls++;
      sibling = first.set('雪', { text: '内' });
      return { text };
    } }).set('雪', { text: '外' });
    expect(calls).toBe(1);
    expect(next.size).toBe(3);
    expect(next.get(key)).toEqual({ text });
    expect(next.get('雪')).toEqual({ text: '外' });
    expect(sibling.get('雪')).toEqual({ text: '内' });
    expect(first.get(key)).toEqual({ n: 1 });
    if (C === SharedOrderedMap) expect(Array.from(next.keys())).toEqual([key, 'other', '雪']);
  });
}

describe('initial primitive batches', () => {
  it('retains encoded keys and values across reads, writes, deletes and forks', () => {
    const owner = new Arena();
    const input: [string, string][] = [['', ''], ['\ud800', 'old'], ['\ufffd', '\udc00'],
      ['\uFEFFkey', '\uFEFFtext'], ['😀', 'whole']];
    const a = new SharedMap('string', 0, 0, owner).setMany(input);
    input[2][1] = 'mutated';
    expect(a.size).toBe(4);
    expect(a.has('')).toBe(true);
    expect(a.get('')).toBe('');
    expect(a.get('\ufffd')).toBe('\ufffd');
    expect(a.get('\ud800')).toBe('\ufffd');
    expect(a.get('\uFEFFkey')).toBe('\uFEFFtext');
    const b = a.set('😀', 'different'), c = a.delete('😀'), d = a.set('\udc00', 'new');
    expect(a.get('😀')).toBe('whole');
    expect(b.get('😀')).toBe('different');
    expect(c.has('😀')).toBe(false);
    expect(d.get('\ufffd')).toBe('new');
    expect(a.get('\ufffd')).toBe('\ufffd');
  });

  it('distinguishes negative zero, NaN and false even on an immediate overwrite', () => {
    const a = new SharedMap('number', 0, 0, new Arena()).setMany([['z', -0], ['n', NaN]]);
    const b = a.set('z', 0), c = b.set('n', 42);
    expect(a.get('z')).toBe(-0);
    expect(b.get('z')).toBe(0);
    expect(a.get('n')).toBeNaN();
    expect(b.get('n')).toBeNaN();
    expect(c.get('n')).toBe(42);
    const flags = new SharedMap('boolean', 0, 0, new Arena()).setMany([['a', true], ['a', false]]);
    expect(flags.has('a')).toBe(true);
    expect(flags.get('a')).toBe(false);
    expect(flags.set('a', true).get('a')).toBe(true);
    expect(flags.get('a')).toBe(false);
  });

  it('keeps a second batch isolated until a historical lookup needs its cache budget', async () => {
    const owner = new Arena();
    const first = new SharedMap('number', 0, 0, owner).setMany([['same', -0]]);
    const second = new SharedMap('string', 0, 0, owner).setMany([['same', ''], ['\ud800', '\udc00']]);
    expect(second.has('\ufffd')).toBe(true);
    expect(second.get('\ud800')).toBe('\ufffd');
    expect(second.get('same')).toBe('');
    expect(first.get('same')).toBe(-0);
    expect(() => second.get(null as never)).toThrow(TypeError);
    const flags = new SharedMap('boolean', 0, 0, owner).setMany([['same', false]]);
    expect(flags.has('same')).toBe(true);
    expect(flags.get('same')).toBe(false);
    expect((owner as any).batch.root).toBe(flags.root);
    expect(second.get('same')).toBe('');
    expect((owner as any).batch).toBeUndefined();
    const fork = flags.set('same', true);
    const copy = await initWorker(getWorkerData({ first, second, flags, fork }, { copy: true }));
    for (const snapshots of [{ first, second, flags, fork }, copy]) {
      expect(snapshots.first.get('same')).toBe(-0);
      expect(snapshots.second.get('\ud800')).toBe('\ufffd');
      expect(snapshots.flags.get('same')).toBe(false);
      expect(snapshots.fork.get('same')).toBe(true);
    }
  });

  it('respects entry, key and value limits before keeping batch storage', () => {
    for (const input of [
      [['x'.repeat(131073), 'key']],
      [['value', 'v'.repeat(524289)]],
      Array.from({ length: 16385 }, (_, i) => [String(i), 'v']),
    ] as [string, string][][]) {
      const owner = new Arena();
      const map = new SharedMap('string', 0, 0, owner).setMany(input);
      expect((owner as any).valueMap).toBeUndefined();
      expect(map.get(input[0][0])).toBe(input[0][1]);
    }
  });
});

for (const List of [SharedLinkedList, SharedDoublyLinkedList] as const) {
  it(`${List.name} bounds cached spans by root and actual block length`, async () => {
    const a = new Arena();
    let base = new List('number', 0, 0, 0, a);
    for (let i = 0; i < 1100; i++) base = base.append(i);
    const split = base.insertAfter(15, -1), shorter = base.removeFirst();
    const shared = await initWorker(getWorkerData({ base, split, shorter }, { copy: false }));
    for (const versions of [{ base, split, shorter }, shared]) {
      const before = a.buf.slice();
      for (let pass = 0; pass < 2; pass++) {
        for (const i of [0, 15, 16, 17, 31, 32, 33, 63, 62, 64, 1024, 1098, 0]) {
          expect(versions.base.get(i)).toBe(i);
          expect(versions.split.get(i)).toBe(i === 16 ? -1 : i < 16 ? i : i - 1);
          expect(versions.shorter.get(i)).toBe(i + 1);
        }
      }
      expect(a.buf).toEqual(before);
      a.memory.grow(1);
    }
    expect(base.get(31)).toBe(31);
    expect(shared.split.get(16)).toBe(-1);
    expect(() => shared.split.append(1)).toThrow(/read-only/);
  });
}
