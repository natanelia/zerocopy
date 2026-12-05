import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { ColumnTable } from './table-paged-runs.mjs';

const FIELDS = ['left', 'bottom', 'right', 'top', 'kind', 'active'];
const SCHEMA = {
  left: 'float64', bottom: 'float64', right: 'float64', top: 'float64',
  kind: 'uint8', active: 'boolean',
};
const WIDTHS = Object.freeze({
  float64: 8, float32: 4, int32: 4, uint32: 4,
  uint16: 2, uint8: 1, boolean: 1,
});
const DIRECTORY_PAGE_SLOTS = 64;
const PHASES = [
  'one-field', 'metadata-only', 'sparse-clustered',
  'sparse-multi', 'one-percent', 'dense', 'uniform-dense',
];

function addRange(ranges, kind, start, bytes) {
  assert(Number.isSafeInteger(start) && start >= 8, 'invalid allocation start');
  assert(Number.isSafeInteger(bytes) && bytes > 0, 'invalid allocation size');
  const key = start + ':' + bytes;
  const previous = ranges.get(key);
  if (previous) {
    assert.equal(previous.kind, kind, 'one allocation was classified as two kinds');
    return;
  }
  ranges.set(key, { kind, start, bytes, end: start + bytes });
}

function rangesForRoot(descriptor) {
  const { memory, schema, rows, blockRows, root, used } = descriptor;
  assert(memory instanceof WebAssembly.Memory);
  const buffer = memory.buffer;
  assert(buffer instanceof SharedArrayBuffer);
  const fields = Object.entries(schema);
  assert(fields.length > 0);
  assert(Number.isSafeInteger(rows) && rows > 0);
  assert(Number.isSafeInteger(blockRows) && blockRows >= 32);
  const blocks = Math.ceil(rows / blockRows);
  const slots = blocks * fields.length;
  const pageCount = Math.ceil(slots / DIRECTORY_PAGE_SLOTS);
  assert(root + pageCount * 4 <= used, 'root exceeds this revision used prefix');

  const ranges = new Map();
  addRange(ranges, 'root', root, pageCount * 4);
  const top = new Uint32Array(buffer, root, pageCount);

  for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
    const pageLength = Math.min(DIRECTORY_PAGE_SLOTS, slots - pageIndex * DIRECTORY_PAGE_SLOTS);
    const pageAddress = top[pageIndex];
    assert(pageAddress >= 8 && pageAddress % 4 === 0);
    assert(pageAddress + pageLength * 4 <= root, 'directory page is outside the prior allocation prefix');
    addRange(ranges, 'directory-page', pageAddress, pageLength * 4);
    const page = new Uint32Array(buffer, pageAddress, pageLength);

    for (let offset = 0; offset < pageLength; offset++) {
      const slot = pageIndex * DIRECTORY_PAGE_SLOTS + offset;
      const column = Math.floor(slot / blocks);
      const block = slot % blocks;
      const type = fields[column]?.[1];
      const width = WIDTHS[type];
      assert(width, 'unknown column type ' + type);
      const count = Math.min(blockRows, rows - block * blockRows);
      const bytes = count * width;
      const address = page[offset];
      assert(address >= 8 && address % width === 0);
      assert(address + bytes <= pageAddress, 'column block overlaps its directory page');
      addRange(ranges, 'column-block', address, bytes);
    }
  }

  const sorted = [...ranges.values()].sort((a, b) => a.start - b.start);
  for (let i = 1; i < sorted.length; i++) {
    assert(sorted[i - 1].end <= sorted[i].start, 'distinct reachable allocations overlap');
  }
  return ranges;
}

function bytesByKind(ranges) {
  const result = { root: 0, 'directory-page': 0, 'column-block': 0 };
  for (const range of ranges.values()) result[range.kind] += range.bytes;
  return result;
}

function countKinds(ranges) {
  const result = { root: 0, 'directory-page': 0, 'column-block': 0 };
  for (const range of ranges.values()) result[range.kind]++;
  return result;
}

function sumBytes(ranges) {
  let total = 0;
  for (const range of ranges.values()) total += range.bytes;
  return total;
}

export function measureHistory(tables) {
  assert(tables.length > 0, 'at least one retained root is required');
  const descriptors = tables.map(table => table.descriptor());
  const first = descriptors[0];
  for (const descriptor of descriptors) {
    assert.equal(descriptor.memory, first.memory, 'roots must share one arena');
    assert.equal(descriptor.rows, first.rows, 'row count changed');
    assert.equal(descriptor.blockRows, first.blockRows, 'block size changed');
    assert.deepEqual(Object.entries(descriptor.schema), Object.entries(first.schema), 'schema changed');
  }

  const perRoot = descriptors.map(rangesForRoot);
  const retained = new Map();
  for (const ranges of perRoot) {
    for (const [key, range] of ranges) {
      const previous = retained.get(key);
      if (previous) assert.equal(previous.kind, range.kind);
      else retained.set(key, range);
    }
  }

  const retainedSorted = [...retained.values()].sort((a, b) => a.start - b.start);
  for (let i = 1; i < retainedSorted.length; i++) {
    assert(retainedSorted[i - 1].end <= retainedSorted[i].start,
      'distinct retained allocations overlap across roots');
  }

  const latest = perRoot[perRoot.length - 1];
  const usedPrefixBytes = Math.max(...descriptors.map(descriptor => descriptor.used));
  const capacityBytes = first.memory.buffer.byteLength;
  const retainedRootsReachableBytes = sumBytes(retained);
  const latestRootReachableBytes = sumBytes(latest);
  assert(usedPrefixBytes >= retainedRootsReachableBytes,
    'reachable allocations exceed the arena used prefix');
  assert(capacityBytes >= usedPrefixBytes,
    'arena capacity is smaller than its used prefix');

  return {
    rootCount: tables.length,
    rows: first.rows,
    blockRows: first.blockRows,
    usedPrefixBytes,
    capacityBytes,
    latestRootReachableBytes,
    retainedRootsReachableBytes,
    historyOnlyReachableBytes: retainedRootsReachableBytes - latestRootReachableBytes,
    unaccountedUsedPrefixBytes: usedPrefixBytes - retainedRootsReachableBytes,
    capacitySlackBytes: capacityBytes - usedPrefixBytes,
    retentionMultiplier: latestRootReachableBytes
      ? retainedRootsReachableBytes / latestRootReachableBytes : 1,
    latestRootBytesByKind: bytesByKind(latest),
    retainedRootsBytesByKind: bytesByKind(retained),
    latestRootRangeCounts: countKinds(latest),
    retainedRootsRangeCounts: countKinds(retained),
  };
}

function makeEdits(rows, phase) {
  const n = rows.length;
  let count, fields, clustered = false, seed = 17;
  switch (phase) {
    case 'one-field': count = 1; fields = ['right']; seed = 37; break;
    case 'metadata-only': count = Math.min(25, n); fields = ['kind', 'active']; seed = 113; break;
    case 'sparse-clustered': count = Math.min(25, n); fields = ['right', 'top', 'active']; clustered = true; break;
    case 'sparse-multi': count = Math.min(25, n); fields = ['right', 'top', 'active']; seed = 271; break;
    case 'one-percent': count = Math.max(1, Math.floor(n * 0.01)); fields = FIELDS; seed = 509; break;
    case 'dense': count = Math.max(1, Math.floor(n * 0.10)); fields = FIELDS; seed = 887; break;
    case 'uniform-dense': count = Math.max(1, Math.floor(n * 0.10)); fields = FIELDS; seed = 12345; break;
    default: throw new Error('unknown edit phase ' + phase);
  }
  let step = Math.floor(n / 2) + 1;
  if (phase === 'uniform-dense') {
    const gcd = (a, b) => b ? gcd(b, a % b) : a;
    step = Math.floor(n * 0.61803398875);
    while (gcd(step, n) !== 1) step++;
  }
  const changes = [];
  const delta = 0.00001;
  const start = clustered ? Math.floor(n * 0.37) : 0;
  for (let j = 0; j < count; j++) {
    const i = clustered ? (start + j) % n : (j * step + seed) % n;
    const old = rows[i], next = { ...old };
    if (fields.includes('left')) next.left += delta;
    if (fields.includes('bottom')) next.bottom += delta;
    if (fields.includes('right')) next.right += delta;
    if (fields.includes('top')) next.top += delta;
    if (fields.includes('kind')) next.kind = (next.kind + 1) % 4;
    if (fields.includes('active')) next.active = !next.active;
    Object.freeze(next);
    rows[i] = next;
    changes.push([i, next]);
  }
  return { changes, fields, inputRows: count };
}

function digestRows(rows) {
  const hash = createHash('sha256');
  for (const row of rows) hash.update(JSON.stringify(FIELDS.map(field => row[field])) + '\n');
  return hash.digest('hex');
}

function digestTable(table, rows) {
  const hash = createHash('sha256');
  for (let i = 0; i < rows.length; i++) {
    const actual = table.rowDirect(i);
    const expected = rows[i];
    for (const field of FIELDS) {
      assert(Object.is(actual[field], expected[field]), 'retained root mismatch at row ' + i + ' field ' + field);
    }
    hash.update(JSON.stringify(FIELDS.map(field => actual[field])) + '\n');
  }
  return hash.digest('hex');
}

function readFixture(n) {
  const path = n === 10000 ? 'road-input/roads-10000.json' : 'road-input/roads-' + n + '.json';
  const source = JSON.parse(readFileSync(path, 'utf8'));
  assert(source.length >= n, 'road fixture is too small');
  return source.slice(0, n).map((row, i) => {
    assert.equal(row.id, i, 'fixture IDs must be dense and ordered');
    for (const field of ['left', 'bottom', 'right', 'top']) assert(Number.isFinite(row[field]));
    assert(Number.isInteger(row.kind) && row.kind >= 0 && row.kind <= 3);
    assert.equal(typeof row.active, 'boolean');
    assert(row.left <= row.right && row.bottom <= row.top);
    return Object.freeze({
      left: row.left, bottom: row.bottom, right: row.right,
      top: row.top, kind: row.kind, active: row.active,
    });
  });
}

export function runCase(n) {
  const fixtureRows = readFixture(n);
  const results = [];
  for (const blockRows of [256, 1024, 4096]) {
    const rows = fixtureRows.slice();
    const tableHistory = [
      ColumnTable.fromRows(SCHEMA, rows, { blockRows, maximumBytes: 256 * 1024 * 1024 }),
    ];
    const expectedHistory = [rows.slice()];
    const phases = [{ name: 'initial', ...measureHistory(tableHistory) }];

    for (const phase of PHASES) {
      const { changes, fields, inputRows } = makeEdits(rows, phase);
      const patches = changes.map(([index, row]) => [
        index, Object.fromEntries(fields.map(field => [field, row[field]])),
      ]);
      tableHistory.push(tableHistory[tableHistory.length - 1].editMany(patches));
      expectedHistory.push(rows.slice());
      phases.push({ name: phase, inputRows, ...measureHistory(tableHistory) });
    }

    const verifyStart = performance.now();
    const expectedDigests = expectedHistory.map(digestRows);
    const actualDigests = tableHistory.map((table, index) => digestTable(table, expectedHistory[index]));
    assert.deepEqual(actualDigests, expectedDigests, 'retained root digest mismatch');
    const historyVerificationMs = performance.now() - verifyStart;

    results.push({
      blockRows,
      phases,
      retainedSnapshots: tableHistory.length,
      verified: true,
      historyVerificationMs,
      finalDigest: actualDigests.at(-1),
    });
  }
  return { rows: n, fixture: '2025 TIGER/Line Los Angeles County road centerlines', results };
}

if (process.argv[1] && process.argv[1].endsWith('accounting.mjs')) {
  const [output = 'paged-reachability-results.json', ...sizeArgs] = process.argv.slice(2);
  const sizes = sizeArgs.length ? sizeArgs.map(Number) : [10000, 100000];
  const report = {
    base: '84ad23a76ee197f45cbc7316017f28b5bbe93d6c',
    pagedProofHead: 'c5b26d581ee190ff432401fb639eadd8a4b8d0d8',
    metric: 'unique bytes reachable from one current root or the union of all retained roots in the paged table arena',
    exclusions: 'index arena, JS objects, allocator metadata outside this proof, process RSS/PSS, and page-rounded capacity slack are separate',
    sizes: sizes.map(runCase),
  };
  writeFileSync(output, JSON.stringify(report, null, 2));
  process.stdout.write(JSON.stringify({
    output,
    sizes: report.sizes.map(size => ({
      rows: size.rows,
      blockRows: size.results.map(result => result.blockRows),
      snapshots: size.results[0].retainedSnapshots,
      verified: size.results.every(result => result.verified),
    })),
  }) + '\n');
}
