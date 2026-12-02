import assert from 'node:assert/strict';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import { createHash } from 'node:crypto';
import { SharedMap, SharedList, JsonView, getWorkerData, initWorker } from '../../dist/shared.js';
import { ColumnTable, openPublisher, openReader } from '../persistent-columnar-table-20261127/table-paged-runs.mjs';
// Proof-only copy of PR #100's valuesView() implementation at
// 172839f20b24392d96ba21723fd300efa2e5ee8b. The runtime under test remains main.
if (typeof SharedMap.prototype.valuesView !== 'function') {
  Object.defineProperty(SharedMap.prototype, 'valuesView', {
    configurable: true,
    value: function* valuesView() {
      if (this.valueType !== 'object') throw new TypeError('JSON views require an object map');
      if (!this.root) return;
      const a = this.arena, view = a.dv;
      for (const leaf of a.leaves(this.root)) {
        const start = leaf + 16 + view.getUint32(leaf + 8, true);
        yield new JsonView(a, start, view.getUint32(leaf + 12, true));
      }
    },
  });
}


const FIELDS = ['left', 'bottom', 'right', 'top', 'kind', 'active'];
const SCHEMA = { left: 'float64', bottom: 'float64', right: 'float64', top: 'float64', kind: 'uint8', active: 'boolean' };
const key = i => 'road/' + i;
const isJSON = mode => mode.startsWith('json');
const isJsonValues = mode => mode.startsWith('json-values');
const isLists = mode => mode.startsWith('lists');
const isPaged = mode => mode.startsWith('paged-');
const isNative = mode => mode === 'native';
const blockRows = mode => Number(mode.slice('paged-'.length));

function readFixture(n) {
  const path = n === 1000 ? 'road-input/roads-10000.json' : 'road-input/roads-' + n + '.json';
  const bytes = readFileSync(path);
  const source = JSON.parse(bytes.toString('utf8'));
  assert(source.length >= n, 'road fixture is too small');
  const rows = source.slice(0, n).map((r, i) => {
    assert.equal(r.id, i, 'fixture IDs must be dense and ordered');
    for (const name of ['left', 'bottom', 'right', 'top']) assert(Number.isFinite(r[name]), 'invalid ' + name + ' at ' + i);
    assert(Number.isInteger(r.kind) && r.kind >= 0 && r.kind <= 3, 'invalid kind at ' + i);
    assert.equal(typeof r.active, 'boolean');
    assert(r.left <= r.right && r.bottom <= r.top, 'invalid bounds at ' + i);
    return Object.freeze({ left: r.left, bottom: r.bottom, right: r.right, top: r.top, kind: r.kind, active: r.active });
  });
  return { path, bytes, rows };
}

function makeQueries(rows) {
  let minLeft = Infinity, minBottom = Infinity, maxRight = -Infinity, maxTop = -Infinity;
  for (const r of rows) {
    minLeft = Math.min(minLeft, r.left);
    minBottom = Math.min(minBottom, r.bottom);
    maxRight = Math.max(maxRight, r.right);
    maxTop = Math.max(maxTop, r.top);
  }
  const spanX = Math.max(1e-6, maxRight - minLeft);
  const spanY = Math.max(1e-6, maxTop - minBottom);
  const queries = [{
    minX: minLeft - 0.01, maxX: maxRight + 0.01,
    minY: minBottom - 0.01, maxY: maxTop + 0.01,
    kind: null, globalMinLeft: minLeft, globalMinBottom: minBottom,
    globalMaxRight: maxRight, globalMaxTop: maxTop,
  }];
  for (let i = 0; i < 4; i++) {
    const anchor = rows[Math.floor((i + 1) * rows.length / 5)];
    const cx = (anchor.left + anchor.right) / 2;
    const cy = (anchor.bottom + anchor.top) / 2;
    const widthX = spanX * 0.25, widthY = spanY * 0.25;
    queries.push({
      minX: Math.max(minLeft - 0.01, cx - widthX / 2),
      maxX: Math.min(maxRight + 0.01, cx + widthX / 2),
      minY: Math.max(minBottom - 0.01, cy - widthY / 2),
      maxY: Math.min(maxTop + 0.01, cy + widthY / 2),
      kind: i, globalMinLeft: minLeft, globalMinBottom: minBottom,
      globalMaxRight: maxRight, globalMaxTop: maxTop,
    });
  }
  return queries;
}

function pointIds(n) {
  const count = Math.min(1024, n), step = Math.floor(n / 2) + 1;
  return Array.from({ length: count }, (_, i) => (i * step + 7) % n);
}

function readRow(mode, state, i) {
  if (isJSON(mode)) {
    const view = state.map.getView(key(i));
    if (!view) throw new Error('missing JSON row ' + i);
    return Object.freeze(Object.fromEntries(FIELDS.map(f => [f, view.get(f)])));
  }
  if (isNative(mode)) {
    const row = state.map.get(key(i));
    if (!row) throw new Error('missing native row ' + i);
    return row;
  }
  const slot = state.index.get(key(i));
  assert.equal(slot, i, 'key index mismatch at ' + i);
  if (isPaged(mode)) return state.table.rowDirect(slot);
  return Object.freeze(Object.fromEntries(FIELDS.map(f => [f, state.columns[f].get(slot)])));
}

function scan(mode, state, query, n) {
  if (isPaged(mode)) {
    const filters = [
      { column: 'left', min: query.globalMinLeft, max: query.maxX },
      { column: 'right', min: query.minX, max: query.globalMaxRight },
      { column: 'bottom', min: query.globalMinBottom, max: query.maxY },
      { column: 'top', min: query.minY, max: query.globalMaxTop },
      { column: 'active', eq: true },
    ];
    if (query.kind !== null) filters.push({ column: 'kind', eq: query.kind });
    return state.table.aggregate(filters, 'kind');
  }
  let count = 0, total = 0;
  const test = (left, bottom, right, top, kind, active) => {
    if (!active || (query.kind !== null && kind !== query.kind)) return;
    if (right < query.minX || left > query.maxX || top < query.minY || bottom > query.maxY) return;
    count++; total += kind;
  };
  if (isJsonValues(mode)) {
    for (const v of state.map.valuesView()) {
      test(v.get('left'), v.get('bottom'), v.get('right'), v.get('top'), v.get('kind'), v.get('active'));
    }
  } else if (isJSON(mode)) {
    for (const k of state.map.keys()) {
      const v = state.map.getView(k);
      test(v.get('left'), v.get('bottom'), v.get('right'), v.get('top'), v.get('kind'), v.get('active'));
    }
  } else if (isNative(mode)) {
    for (const r of state.map.values()) test(r.left, r.bottom, r.right, r.top, r.kind, r.active);
  } else {
    const c = state.columns;
    for (let i = 0; i < n; i++) test(c.left.get(i), c.bottom.get(i), c.right.get(i), c.top.get(i), c.kind.get(i), c.active.get(i));
  }
  return { count, total };
}

function pointSum(mode, state, ids) {
  let total = 0;
  for (const id of ids) {
    const r = readRow(mode, state, id);
    total += r.left + r.bottom + r.right + r.top + r.kind + Number(r.active);
  }
  return total;
}

function digestState(mode, state, n) {
  const hash = createHash('sha256');
  for (let i = 0; i < n; i++) {
    const row = readRow(mode, state, i);
    hash.update(JSON.stringify(FIELDS.map(f => row[f])) + '\n');
  }
  return hash.digest('hex');
}

function digestRows(rows) {
  const hash = createHash('sha256');
  for (const row of rows) hash.update(JSON.stringify(FIELDS.map(f => row[f])) + '\n');
  return hash.digest('hex');
}

function createState(mode, rows) {
  if (isJSON(mode)) {
    const map = new SharedMap('object').setMany(rows.map((r, i) => [key(i), r]));
    return { map };
  }
  if (isNative(mode)) return { map: new Map(rows.map((r, i) => [key(i), r])) };
  const index = new SharedMap('number').setMany(rows.map((_, i) => [key(i), i]));
  if (isPaged(mode)) return { index, table: ColumnTable.fromRows(SCHEMA, rows, { blockRows: blockRows(mode) }) };
  const columns = {};
  for (const field of FIELDS) {
    columns[field] = new SharedList(field === 'active' ? 'boolean' : 'number').pushMany(rows.map(r => r[field]));
  }
  return { index, columns };
}

function applyEdits(mode, owner, changes, changedFields) {
  if (isJSON(mode)) return { map: owner.map.setMany(changes.map(([i, row]) => [key(i), row])) };
  if (isNative(mode)) {
    const map = new Map(owner.map);
    for (const [i, row] of changes) map.set(key(i), row);
    return { map };
  }
  if (isPaged(mode)) {
    const patches = changes.map(([i, row]) => [i, Object.fromEntries(changedFields.map(f => [f, row[f]]))]);
    return { index: owner.index, table: owner.table.editMany(patches) };
  }
  const columns = { ...owner.columns };
  for (const field of changedFields) {
    columns[field] = columns[field].setMany(changes.map(([i, row]) => [i, row[field]]));
  }
  return { index: owner.index, columns };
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
    default: throw new Error('unknown edit phase ' + phase);
  }
  const step = Math.floor(n / 2) + 1;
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

function payloadFor(mode, owner, publisher, initial) {
  if (isNative(mode)) return { map: owner.map };
  if (isJSON(mode)) return { data: getWorkerData({ map: owner.map }, { copy: false }) };
  if (isLists(mode)) return { data: getWorkerData({ index: owner.index, ...owner.columns }, { copy: false }) };
  const result = { data: getWorkerData({ index: owner.index }, { copy: false }) };
  if (initial) result.tableInitial = publisher.initial();
  else result.tableDelta = publisher.publish(owner.table);
  return result;
}

function footprint(mode, owner, data) {
  if (isNative(mode)) return null;
  const arenas = data.arenas || [];
  const indexUsed = arenas.reduce((sum, a) => sum + a.used, 0);
  const indexCapacity = arenas.reduce((sum, a) => sum + a.memory.buffer.byteLength, 0);
  const tableUsed = isPaged(mode) ? owner.table.allocatedBytes : 0;
  const tableCapacity = isPaged(mode) ? owner.table.capacityBytes : 0;
  return {
    arenaCount: arenas.length + Number(isPaged(mode)),
    indexUsedPrefixBytes: indexUsed,
    tableUsedPrefixBytes: isPaged(mode) ? owner.table.usedBytes : null,
    totalUsedPrefixBytes: indexUsed + tableUsed,
    indexCapacityBytes: indexCapacity,
    tableCapacityBytes: isPaged(mode) ? tableCapacity : null,
    totalCapacityBytes: indexCapacity + tableCapacity,
  };
}

function expectedResults(rows, queries) {
  return queries.map(q => {
    let count = 0, total = 0;
    for (const r of rows) {
      if (!r.active || (q.kind !== null && r.kind !== q.kind)) continue;
      if (r.right < q.minX || r.left > q.maxX || r.top < q.minY || r.bottom > q.maxY) continue;
      count++; total += r.kind;
    }
    return { count, total };
  });
}

function expectedPointSum(rows, ids) {
  let total = 0;
  for (const i of ids) {
    const r = rows[i];
    total += r.left + r.bottom + r.right + r.top + r.kind + Number(r.active);
  }
  return total;
}

async function ask(worker, message) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => done(new Error('worker timeout')), 240000);
    const onMessage = value => value?.error ? done(new Error(value.error)) : done(null, value);
    const onError = error => done(error);
    function done(error, value) {
      clearTimeout(timer);
      worker.off('message', onMessage);
      worker.off('error', onError);
      error ? reject(error) : resolve(value);
    }
    worker.once('message', onMessage);
    worker.once('error', onError);
    try { worker.postMessage(message); } catch (error) { done(error); }
  });
}

async function queryWorkers(workers, mode, rows, queries, ids, name, extra = {}) {
  const expected = expectedResults(rows, queries);
  const expectedPoints = expectedPointSum(rows, ids);
  const started = performance.now();
  const replies = await Promise.all(workers.map(worker => ask(worker, { kind: name, queries, ids, ...extra })));
  const workerWallMs = performance.now() - started;
  for (const reply of replies) {
    assert.deepEqual(reply.results, expected, mode + ' query mismatch');
    assert.equal(reply.pointSum, expectedPoints, mode + ' point-read mismatch');
  }
  return {
    workerWallMs,
    maxAttachMs: Math.max(...replies.map(r => r.attachMs)),
    maxScanMs: Math.max(...replies.map(r => r.scanMs)),
    maxPointMs: Math.max(...replies.map(r => r.pointMs)),
  };
}

async function runCase(mode, n) {
  const { path, bytes, rows } = readFixture(n);
  const queries = makeQueries(rows), ids = pointIds(n);
  const rounds = [];
  const buildStart = performance.now();
  const owner = createState(mode, rows);
  const publisher = isPaged(mode) ? openPublisher(owner.table) : null;
  const buildMs = performance.now() - buildStart;
  const workerCreateStart = performance.now();
  const workers = [0, 1].map(() => new Worker(fileURLToPath(import.meta.url), { workerData: { mode, n }, execArgv: [] }));
  const workerCreateMs = performance.now() - workerCreateStart;
  const phases = [];
  let currentOwner = owner, currentPayload;
  try {
    let payloadStart = performance.now();
    currentPayload = payloadFor(mode, currentOwner, publisher, true);
    const payloadBuildMs = performance.now() - payloadStart;
    const initial = await queryWorkers(workers, mode, rows, queries, ids, 'init', currentPayload);
    const workerStartupMs = workerCreateMs + initial.workerWallMs;
    phases.push({
      name: 'first', ...initial, workerCreateMs, ownerInputMs: 0, ownerMutationMs: 0, payloadBuildMs,
      ownerEndToEndMs: workerCreateMs + payloadBuildMs + initial.workerWallMs,
      footprint: footprint(mode, currentOwner, currentPayload.data || { arenas: [] }),
      peakRSSKiB: process.resourceUsage().maxRSS,
    });
    const warm = await queryWorkers(workers, mode, rows, queries, ids, 'query');
    phases.push({
      name: 'warm', ...warm, ownerInputMs: 0, ownerMutationMs: 0, payloadBuildMs: 0,
      ownerEndToEndMs: warm.workerWallMs,
      footprint: footprint(mode, currentOwner, currentPayload.data || { arenas: [] }),
      peakRSSKiB: process.resourceUsage().maxRSS,
    });
    const retainedRows = [rows.slice()];
    for (const name of ['one-field', 'metadata-only', 'sparse-clustered', 'sparse-multi', 'one-percent', 'dense']) {
      const inputStart = performance.now();
      const { changes, fields, inputRows } = makeEdits(rows, name);
      const ownerInputMs = performance.now() - inputStart;
      const mutationStart = performance.now();
      currentOwner = applyEdits(mode, currentOwner, changes, fields);
      const ownerMutationMs = performance.now() - mutationStart;
      payloadStart = performance.now();
      currentPayload = payloadFor(mode, currentOwner, publisher, false);
      const updatePayload = currentPayload;
      const payloadBuildMs = performance.now() - payloadStart;
      const result = await queryWorkers(workers, mode, rows, queries, ids, 'publish', {
        data: updatePayload.data, map: updatePayload.map, tableDelta: updatePayload.tableDelta,
      });
      retainedRows.push(rows.slice());
      phases.push({
        name, ...result, inputRows, ownerInputMs, ownerMutationMs, payloadBuildMs,
        ownerEndToEndMs: ownerInputMs + ownerMutationMs + payloadBuildMs + result.workerWallMs,
        footprint: footprint(mode, currentOwner, updatePayload.data || { arenas: [] }),
        peakRSSKiB: process.resourceUsage().maxRSS,
      });
    }
    const expectedDigests = retainedRows.map(digestRows);
    const verifyStart = performance.now();
    const verified = await Promise.all(workers.map(worker => ask(worker, { kind: 'verify' })));
    const historyVerificationMs = performance.now() - verifyStart;
    for (const result of verified) {
      assert.equal(result.digests.length, expectedDigests.length, mode + ' retained-root count mismatch');
      assert.deepEqual(result.digests, expectedDigests, mode + ' retained-root digest mismatch');
    }
    return {
      mode, n, buildMs, workerStartupMs, phases, retainedSnapshots: retainedRows.length,
      historyVerificationMs, verified: true, fixture: path,
      fixtureSha256: createHash('sha256').update(bytes).digest('hex'),
      scalarSha256: digestRows(retainedRows[0]),
      peakRSSKiB: process.resourceUsage().maxRSS,
    };
  } finally {
    await Promise.all(workers.map(worker => worker.terminate()));
  }
}

if (!isMainThread) {
  const mode = workerData.mode, n = workerData.n;
  let attached, current, tableReader;
  const history = [];
  parentPort.on('message', async message => {
    try {
      let attachMs = 0;
      if (message.kind === 'init') {
        const start = performance.now();
        if (isNative(mode)) current = { map: message.map };
        else {
          attached = await initWorker(message.data);
          if (isJSON(mode)) current = { attached, map: attached.map };
          else if (isLists(mode)) current = { attached, index: attached.index, columns: Object.fromEntries(FIELDS.map(f => [f, attached[f]])) };
          else {
            tableReader = openReader(message.tableInitial);
            current = { attached, index: attached.index, table: tableReader.snapshot };
          }
        }
        history.push(current);
        attachMs = performance.now() - start;
      } else if (message.kind === 'publish') {
        const start = performance.now();
        if (isNative(mode)) current = { map: message.map };
        else {
          attached = await initWorker(message.data, { previous: attached });
          if (isJSON(mode)) current = { attached, map: attached.map };
          else if (isLists(mode)) current = { attached, index: attached.index, columns: Object.fromEntries(FIELDS.map(f => [f, attached[f]])) };
          else current = { attached, index: attached.index, table: tableReader.accept(message.tableDelta) };
        }
        attachMs = performance.now() - start;
        history.push(current);
      } else if (message.kind === 'verify') {
        const digests = history.map(state => digestState(mode, state, n));
        parentPort.postMessage({ digests });
        return;
      } else if (message.kind !== 'query') throw new Error('unknown worker message');
      const scanStart = performance.now();
      const results = message.queries.map(q => scan(mode, current, q, n));
      const scanMs = performance.now() - scanStart;
      const pointStart = performance.now();
      const sum = pointSum(mode, current, message.ids);
      const pointMs = performance.now() - pointStart;
      parentPort.postMessage({ results, pointSum: sum, attachMs, scanMs, pointMs });
    } catch (error) {
      parentPort.postMessage({ error: String(error?.stack || error) });
    }
  });
} else if (process.argv[2] === '--case') {
  const mode = process.argv[3], n = Number(process.argv[4]);
  runCase(mode, n).then(result => process.stdout.write(JSON.stringify(result) + '\n'));
} else {
  const [output = 'paged-results.json', roundArg = '6', sizeArg = '100000'] = process.argv.slice(2);
  const rounds = Number(roundArg), sizes = sizeArg.split(',').map(Number);
  const modes = ['json', 'json-aa', 'json-values', 'json-values-aa', 'lists', 'lists-aa', 'native', 'paged-256', 'paged-1024', 'paged-4096'];
  const report = {
    node: process.version, cpu: cpus()[0]?.model, rounds, sizes, modes,
    base: '84ad23a76ee197f45cbc7316017f28b5bbe93d6c',
    candidate: 'paged table vs SharedList and pinned PR #100 valuesView JSON scan control', candidateHead: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    fixture: '2025 TIGER/Line Los Angeles County road centerlines; six scalar fields only',
    note: 'Two real Node workers. json-values and json-values-aa install a proof-only SharedMap.prototype.valuesView shim copied from pinned PR #100 head 172839f20b24392d96ba21723fd300efa2e5ee8b; storage and point reads remain current-main JSON/getView. Native Map clones immutable snapshots on every publication. JSON and SharedList use current main runtime and getWorkerData/initWorker. Paged table uses its separate shared memory and root-only revision publication. ownerEndToEndMs includes owner input, mutation, payload construction and worker round trip (plus worker creation on first). Arena used-prefix bytes are allocation prefixes, not live bytes or RSS. RSS is process high-water, not exact peak. Six measured rounds plus one excluded warmup; nearest-rank p95 with six samples is the maximum and is descriptive, not a stable tail estimate.',
    rows: [],
  };
  for (const n of sizes) {
    for (let round = -1; round < rounds; round++) {
      const offset = (round + 1) % modes.length;
      let order = [...modes.slice(offset), ...modes.slice(0, offset)];
      if (round >= 0 && round % 2 === 1) order.reverse();
      for (const mode of order) {
        const result = JSON.parse(execFileSync(process.execPath, [fileURLToPath(import.meta.url), '--case', mode, String(n)], {
          encoding: 'utf8', timeout: 300000, maxBuffer: 8 * 1024 * 1024,
        }));
        assert(result.verified, mode + ' case did not verify');
        result.round = round;
        report.rows.push(result);
        writeFileSync(output, JSON.stringify(report));
        process.stdout.write(JSON.stringify({ mode, n, round, verified: result.verified, peakRSSKiB: result.peakRSSKiB }) + '\n');
      }
    }
  }
  const median = values => {
    const a = [...values].sort((x, y) => x - y);
    return a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2;
  };
  const p95 = values => {
    const a = [...values].sort((x, y) => x - y);
    return a[Math.max(0, Math.ceil(a.length * 0.95) - 1)];
  };
  const phaseNames = ['first', 'warm', 'one-field', 'metadata-only', 'sparse-clustered', 'sparse-multi', 'one-percent', 'dense'];
  const metricNames = ['workerWallMs', 'ownerEndToEndMs', 'maxAttachMs', 'maxScanMs', 'maxPointMs', 'ownerInputMs', 'ownerMutationMs', 'payloadBuildMs', 'peakRSSKiB'];
  const summary = { base: report.base, candidate: report.candidate, rounds, sizes, metrics: {} };
  for (const n of sizes) {
    summary.metrics[n] = {};
    for (const mode of modes) {
      const samples = report.rows.filter(r => r.n === n && r.mode === mode && r.round >= 0);
      summary.metrics[n][mode] = {
        buildMs: { median: median(samples.map(r => r.buildMs)), p95: p95(samples.map(r => r.buildMs)) },
        workerStartupMs: { median: median(samples.map(r => r.workerStartupMs)), p95: p95(samples.map(r => r.workerStartupMs)) },
        historyVerificationMs: { median: median(samples.map(r => r.historyVerificationMs)), p95: p95(samples.map(r => r.historyVerificationMs)) },
        phases: {},
      };
      for (const phaseName of phaseNames) {
        const phaseSamples = samples.map(r => r.phases.find(p => p.name === phaseName));
        const phaseSummary = {};
        for (const metric of metricNames) {
          const values = phaseSamples.map(p => p[metric]).filter(v => Number.isFinite(v));
          if (values.length) phaseSummary[metric] = { median: median(values), p95: p95(values) };
        }
        const footprints = phaseSamples.map(p => p.footprint).filter(Boolean);
        if (footprints.length) {
          phaseSummary.totalUsedPrefixBytes = { median: median(footprints.map(f => f.totalUsedPrefixBytes)), p95: p95(footprints.map(f => f.totalUsedPrefixBytes)) };
          phaseSummary.totalCapacityBytes = { median: median(footprints.map(f => f.totalCapacityBytes)), p95: p95(footprints.map(f => f.totalCapacityBytes)) };
        }
        summary.metrics[n][mode].phases[phaseName] = phaseSummary;
      }
    }
    for (const mode of modes) {
      const baselines = mode.startsWith('paged-') || mode === 'native' || mode === 'lists-aa' ? ['lists']
        : mode === 'json-aa' ? ['json']
        : mode === 'json-values' ? ['json', 'lists']
        : mode === 'json-values-aa' ? ['json-values']
        : [];
      for (const baseline of baselines) {
        const suffix = baseline === 'json-values' ? 'ValuesView' : baseline[0].toUpperCase() + baseline.slice(1);
        for (const phaseName of phaseNames) {
          for (const metric of ['workerWallMs', 'ownerEndToEndMs']) {
            const pairs = [];
            for (let round = 0; round < rounds; round++) {
              const candidate = report.rows.find(r => r.n === n && r.mode === mode && r.round === round);
              const control = report.rows.find(r => r.n === n && r.mode === baseline && r.round === round);
              const a = candidate?.phases.find(p => p.name === phaseName)?.[metric];
              const b = control?.phases.find(p => p.name === phaseName)?.[metric];
              if (Number.isFinite(a) && Number.isFinite(b) && b > 0) pairs.push(a / b);
            }
            if (pairs.length) {
              const prefix = metric === 'workerWallMs' ? 'pairedWorkerWallRatioTo' : 'pairedOwnerEndToEndRatioTo';
              summary.metrics[n][mode].phases[phaseName][prefix + suffix] = {
                median: median(pairs), p95: p95(pairs), wins: pairs.filter(v => v < 1).length, pairs: pairs.length,
              };
            }
          }
        }
      }
    }
  }
  writeFileSync(output.replace(/\.json$/, '') + '-summary.json', JSON.stringify(summary, null, 2));
  process.stdout.write(JSON.stringify({ completed: report.rows.length, output, summary: output.replace(/\.json$/, '') + '-summary.json' }) + '\n');
}
