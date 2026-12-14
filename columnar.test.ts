import { expect, test } from 'vitest';
import { ColumnTable, openPublisher, openReader } from './columnar';

const schema = { x: 'float64', y: 'float32', id: 'uint32', live: 'boolean' } as const;
const rows = Array.from({ length: 4097 }, (_, id) => ({ x: id / 3, y: Math.fround(id / 7), id, live: id % 3 === 0 }));
const build = () => ColumnTable.fromRows(schema, rows, { blockRows: 32 });

test('column inputs are owned, typed, and checked before publication', () => {
  const flags = Uint8Array.of(1, 0), values = Float64Array.of(-1, -0, NaN).subarray(1);
  const table = ColumnTable.fromColumns({ value: 'float64', flag: 'boolean', code: 'int32' },
    { value: values, flag: flags, code: [-2147483648, 2147483647] });
  values.fill(1);
  flags.fill(0);
  expect(table.row(0)).toEqual({ value: -0, flag: true, code: -2147483648 });
  expect(table.get(1, 'value')).toBeNaN();
  expect(table.editMany([[1, { value: NaN }]])).toBe(table);
  expect(Object.isFrozen(table.row(0))).toBe(true);
  expect(Object.isFrozen(table.schema)).toBe(true);
  expect(() => ColumnTable.fromColumns({ a: 'boolean' }, { a: Uint8Array.of(2) })).toThrow();
  expect(() => ColumnTable.fromColumns({ a: 'uint16', b: 'uint8' }, { a: [0], b: [] })).toThrow();
  expect(() => ColumnTable.fromRows({ a: 'uint8' }, [{ a: 256 }])).toThrow();
  expect(() => ColumnTable.fromRows({ a: 'uint16' }, [{ a: 0.5 }])).toThrow();
  expect(() => table.editMany([[1, { code: 2147483648 }]])).toThrow();
  Object.defineProperty(values, 'length', { value: 1 });
  expect(() => ColumnTable.fromColumns({ a: 'float64' }, { a: values })).toThrow();
});

test('empty tables, nonstandard names, bounds, and block tails', () => {
  const empty = ColumnTable.fromRows(schema, []);
  expect(ColumnTable.attach(empty.descriptor()).aggregate([], 'id')).toEqual({ count: 0, total: 0 });
  expect(() => empty.editMany([[0, {}]])).toThrow();
  const table = ColumnTable.fromRows({ ['__proto__']: 'uint16', '木': 'boolean' },
    [{ ['__proto__']: 65535, '木': false }]);
  expect(table.row(0)).toEqual({ ['__proto__']: 65535, '木': false });
  for (const i of [-1, 1, 0.2, NaN, Infinity]) expect(table.get(i, '木')).toBeUndefined();
  expect(() => table.get(0, 'constructor' as never)).toThrow();
  expect(() => ColumnTable.fromRows({}, [])).toThrow();
  expect(() => ColumnTable.fromRows(schema, [], { blockRows: 0 })).toThrow();
});

test('updates copy only changed blocks, retain forks and coalesce repeated edits', () => {
  const a = build(), before = a.usedBytes;
  expect(a.editMany([[0, { x: 1 }], [0, { x: 0 }], [1, { y: 1 / 7 }]])).toBe(a);
  expect(a.allocatedBytes).toBe(before);
  const b = a.editMany([[0, { x: -0 }], [31, { x: -1 }], [31, { x: 9 }]]);
  const pages = Math.ceil(Math.ceil(rows.length / 32) * 4 / 64);
  expect(b.usedBytes - before).toBe(32 * 8 + 64 * 4 + pages * 4);
  const c = a.editMany([[4096, { live: true }]]);
  expect(a.get(0, 'x')).toBe(0);
  expect(b.get(0, 'x')).toBe(-0);
  expect(b.get(31, 'x')).toBe(9);
  expect(c.get(31, 'x')).toBe(rows[31].x);
  expect(b.get(4096, 'live')).toBe(false);
  expect(c.get(4096, 'live')).toBe(true);
});

test('a failed edit does not advance the writer, including after a reentrant input', () => {
  const a = ColumnTable.fromRows({ n: 'float64' }, Array.from({ length: 7000 }, () => ({ n: 0 })), { maximumBytes: 65536 });
  expect(() => a.editMany([[5, { n: 7 }], [7000, { n: 0 }]])).toThrow();
  expect(() => a.editMany(Array.from({ length: 6 }, (_, i) => [i * 256, { n: 1 }] as const))).toThrow();
  expect(a.usedBytes).toBe(a.allocatedBytes);
  let fork = a;
  const next = a.editMany([[0, { get n() { fork = a.editMany([[1, { n: 42 }]]); return 1; } }]]);
  expect(next.get(0, 'n')).toBe(1);
  expect(next.get(1, 'n')).toBe(0);
  expect(fork.get(1, 'n')).toBe(42);
  expect(a.get(1, 'n')).toBe(0);
});

test('ordered sums on edited and retained versions match a row scan', () => {
  for (const blockRows of [32, 127, 256, 65536]) {
    const a = ColumnTable.fromRows(schema, rows, { blockRows });
    const b = a.editMany([[0, { x: NaN }], [32, { live: true }], [127, { y: -1 }], [4096, { x: -0 }]]);
    for (const t of [ColumnTable.attach(a.descriptor()), ColumnTable.attach(b.descriptor({ copy: true }))]) {
      const matches = rows.map((_, i) => t.row(i)!).filter(r => r.live && r.y >= 0 && r.y <= 400 && r.x >= 0);
      expect(t.aggregate([{ column: 'live', eq: true }, { column: 'y', min: 0, max: 400 },
        { column: 'x', min: 0, max: Infinity }], 'x')).toEqual({
        count: matches.length, total: matches.reduce((sum, row) => sum + row.x, 0),
      });
      expect(t.aggregate([{ column: 'id', eq: 4096 }], 'live')).toEqual({ count: 1, total: 0 });
      expect(() => t.aggregate([{ column: 'x', min: 1, max: 0 }], 'x')).toThrow();
    }
  }
});

test('copied readers own their bytes and can forward private snapshots', () => {
  const d = build().descriptor({ copy: true }), reader = ColumnTable.attach(d);
  d.copy!.fill(0);
  expect(ColumnTable.attach(reader.descriptor()).row(1)).toEqual(rows[1]);
  expect(() => reader.editMany([])).toThrow(/read-only/i);
  expect(() => openPublisher(reader)).toThrow();
  expect(() => ColumnTable.attach(d)).toThrow();
  expect(() => ColumnTable.attach({ ...d, copy: d.copy!.subarray(1) })).toThrow();
  expect(() => ColumnTable.attach({ ...d, memory: build().descriptor().memory! })).toThrow();
});

test('root publications handle growth, skips, forks and history without changing old readers', () => {
  const a = build(), publisher = openPublisher(a), reader = openReader(structuredClone(publisher.initial()));
  const old = reader.snapshot, capacity = a.capacityBytes;
  let b = a;
  for (let i = 0; i < 200; i++) b = b.editMany([[i * 20, { x: -i - 1 }]]);
  expect(b.capacityBytes).toBeGreaterThan(capacity);
  const latest = reader.accept(structuredClone(publisher.publish(b)));
  expect(latest.get(0, 'x')).toBe(-1);
  expect(old.get(0, 'x')).toBe(0);
  expect(() => old.editMany([])).toThrow();
  const fork = a.editMany([[4096, { id: 0xffffffff }]]);
  expect(reader.accept(publisher.publish(fork)).get(4096, 'id')).toBe(0xffffffff);
  expect(reader.accept(publisher.publish(a)).row(4096)).toEqual(rows[4096]);
  expect(latest.get(4096, 'id')).toBe(4096);
  expect(() => publisher.publish(build())).toThrow();
  expect(() => reader.accept(openPublisher(a).publish(a))).toThrow();
  expect(() => reader.accept({ ...publisher.publish(a), root: a.usedBytes })).toThrow();
  expect(reader.snapshot.row(0)).toEqual(rows[0]);
});

test('incoming pages are checked even when the preceding reader saw the same address', () => {
  const a = build(), publisher = openPublisher(a), reader = openReader(publisher.initial());
  const { memory, root } = a.descriptor();
  const top = new Uint32Array(memory!.buffer, root, 1), page = new Uint32Array(memory!.buffer, top[0], 1);
  page[0] = top[0];
  expect(() => reader.accept(publisher.publish(a))).toThrow(/block/);
  top[0] = root;
  expect(() => reader.accept(publisher.publish(a))).toThrow(/page/);
  expect(reader.snapshot.row(0)).toEqual(rows[0]);
});

test('aggregates preserve addition order when edits change the total entering an unchanged block', () => {
  const x = new Float64Array(1025), flags = new Uint8Array(x.length).fill(1);
  x[0] = 1e16; x[32] = -1e16; x[33] = 1;
  const a = ColumnTable.fromColumns({ x: 'float64', live: 'boolean', tag: 'uint8' },
    { x, live: flags, tag: flags }, { blockRows: 32 });
  const b = a.editMany([[0, { x: 0 }]]), c = a.editMany([[32, { live: false }]]);
  const d = b.editMany([[1024, { x: Infinity }]]), e = d.editMany([[33, { x: -Infinity }]]);
  const publisher = openPublisher(a), reader = openReader(publisher.initial());
  const query = [{ column: 'live', eq: true }] as const;
  for (const source of [a, b, c, d, e, a, c, a]) {
    const view = reader.accept(publisher.publish(source));
    const selected = Array.from(x, (_, i) => i).filter(i => source.get(i, 'live'));
    const expected = { count: selected.length, total: selected.reduce((total, i) => total + source.get(i, 'x')!, 0) };
    for (const table of [source, view]) {
      const result = table.aggregate(query, 'x');
      expect(result).toEqual(expected);
      result.total = 99;
      expect(table.aggregate(query, 'x')).toEqual(expected);
    }
  }
  expect(a.aggregate(query, 'x').total).toBe(1);
});

test('changing filters and cycling past the aggregate cache limit keep snapshots independent', () => {
  const a = build(), altered = a.editMany([[31, { id: 800 }], [4096, { id: 1, live: true }]]);
  const filter = { column: 'id' as const, min: 0, max: 4096 };
  for (const source of [a, altered, a]) {
    for (const min of [0, 1, 31, 32, 267, 0, 256, 512, 600, 700, 900, 1024, 0]) {
      filter.min = min;
      const selected = rows.filter(({ id }) => source.get(id, 'id')! >= min && source.get(id, 'live'));
      const terms = [filter, { column: 'live' as const, eq: true }];
      for (const name of ['id', 'x'] as const) {
        const expected = selected.reduce((sum, { id }) => sum + source.get(id, name)!, 0);
        expect(source.aggregate(terms, name)).toEqual({ count: selected.length, total: expected });
      }
    }
  }
  expect(() => a.aggregate([{ ...filter, min: NaN }], 'id')).toThrow();
  expect(() => a.aggregate({} as never, 'id')).toThrow(TypeError);
});
