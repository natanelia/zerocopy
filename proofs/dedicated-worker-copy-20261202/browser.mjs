import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { cpus } from 'node:os';
import { createHash } from 'node:crypto';
import { chromium, firefox } from 'playwright';
import { startTreeSampler } from '../persistent-columnar-table-20261127/process-memory.mjs';
import { encodeRoads } from '../persistent-columnar-table-20261127/road-binary-input.mjs';

const [engine='chromium', readerArg='4', roundsArg='4', output='dedicated-worker-copy.json'] = process.argv.slice(2);
const readers = Number(readerArg), rounds = Number(roundsArg), n = 100000;
const launcher = { chromium, firefox }[engine];
assert(launcher, 'unsupported browser');
assert([4, 8].includes(readers), 'reader count must be four or eight');
assert(Number.isInteger(rounds) && rounds >= 3 && rounds <= 8, 'round count must be 3..8');

const root = resolve('.');
const dir = '/proofs/persistent-columnar-table-20261127';
const proofDir = '/proofs/dedicated-worker-copy-20261202';
const fixture = readFileSync(resolve(root, 'road-input/roads-100000.json'));
const producerStart = performance.now();
const fixtureRows = JSON.parse(fixture.toString('utf8'));
const producerParsed = performance.now();
const binary = Buffer.from(encodeRoads(fixtureRows));
const producerEncoded = performance.now();
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const fixtureInfo = {
  jsonBytes: fixture.byteLength,
  binaryBytes: binary.byteLength,
  jsonSha256: sha(fixture),
  binarySha256: sha(binary),
  producerParseMs: producerParsed - producerStart,
  producerEncodeMs: producerEncoded - producerParsed
};

const arms = [
  { name: 'isolated-shared', isolated: true, copy: false },
  { name: 'isolated-copy-transfer', isolated: true, copy: true }
];
const compatibility = {
  nonisolatedCopyTransfer: {
    status: 'unsupported',
    reason: 'The current Arena memory descriptor always requests shared WebAssembly memory, including when the snapshot bytes are copied. A non-isolated page has no SharedArrayBuffer and cannot attach this runtime.',
    source: 'memory.ts: memoryDescriptor() returns { shared: true }',
    observedRun: 46858658758
  }
};

function makeServer(isolated) {
  const server = createServer((req, res) => {
    if (isolated) {
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
      res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
    }
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Cache-Control', 'no-store');
    try {
      const path = new URL(req.url, 'http://127.0.0.1').pathname;
      if (path === '/') {
        res.setHeader('Content-Type', 'text/html');
        return res.end('<!doctype html><title>Dedicated worker copied arena proof</title>');
      }
      if (path === '/road-fixture.bin') {
        res.setHeader('Content-Type', 'application/octet-stream');
        return res.end(binary);
      }
      if (path === '/road-fixture.json') {
        res.setHeader('Content-Type', 'application/json');
        return res.end(fixture);
      }
      if (!path.startsWith(dir + '/') && !path.startsWith(proofDir + '/') && !path.startsWith('/dist/')) {
        return res.writeHead(404).end();
      }
      const file = resolve(root, '.' + path);
      if (!file.startsWith(root + sep) || !/\.(?:mjs|js)$/.test(file)) return res.writeHead(404).end();
      res.setHeader('Content-Type', 'text/javascript');
      return res.end(readFileSync(file));
    } catch {
      return res.writeHead(404).end();
    }
  });
  return new Promise((resolveServer, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolveServer({ server, url: 'http://127.0.0.1:' + server.address().port });
    });
  });
}

async function runScenario({ readers, arm, n, dir, proofDir }) {
  const totalStart = performance.now();
  const isolated = arm === 'isolated-shared' || arm === 'isolated-copy-transfer';
  const copy = arm !== 'isolated-shared';
  if (crossOriginIsolated !== isolated) throw Error('document isolation mismatch');
  if (isolated && typeof SharedArrayBuffer !== 'function') throw Error('isolated page lacks SharedArrayBuffer');
  if (!isolated && typeof SharedArrayBuffer === 'function') throw Error('non-isolated page unexpectedly exposes SharedArrayBuffer');

  const { configureMemory, getWorkerData } = await import('/dist/shared.js');
  const { buildRoadColumns, edit, payload, get, size } = await import(dir + '/schema-lane-runtime.mjs');
  const { bounds } = await import(dir + '/lane-fixture.mjs');
  const { packTypedSharedGrid } = await import(dir + '/shared-grid-typed-builder.mjs');
  const { sharedGridBytes } = await import(dir + '/shared-viewport-grid.mjs');
  const { decodeRoads } = await import(dir + '/road-binary-input.mjs');
  const { unpackValidationRows } = await import(dir + '/validation-result-wire.mjs');
  const { copyWireForWorker, copyTransferList } = await import(proofDir + '/copy-wire.mjs');

  configureMemory({ maximumBytes: 512 * 1024 * 1024 });
  const inputStart = performance.now();
  const response = await fetch('/road-fixture.bin');
  if (!response.ok) throw Error('binary road fixture unavailable');
  const raw = await response.arrayBuffer();
  const packed = decodeRoads(raw, n);
  const inputDecodeMs = performance.now() - inputStart;

  const mode = 'schema-mixed-packed-column-bulk-direct-row-occupancy32-fieldwise-proof';
  const buildStart = performance.now();
  let owner = buildRoadColumns(n, packed.columns);
  const ownerBuildMs = performance.now() - buildStart;
  const initialOwner = owner;

  let sharedGrid;
  let gridBuildMs = 0;
  let gridBytes = 0;
  if (isolated) {
    const start = performance.now();
    sharedGrid = packTypedSharedGrid(packed.spatialSeed(), 256);
    gridBuildMs = performance.now() - start;
    gridBytes = sharedGridBytes(sharedGrid);
  }

  const workerStart = performance.now();
  const workers = Array.from({ length: readers }, () => new Worker(dir + '/grid-scale-worker.mjs', { type: 'module' }));
  const workerCreateMs = performance.now() - workerStart;

  function preparePublication(snapshot) {
    const base = payload(mode, snapshot);
    if (!copy) {
      return {
        wires: Array(readers).fill(base.wire),
        transfers: Array(readers).fill(undefined),
        copyPrepareMs: 0,
        copyBytesPerWorker: 0,
        memory: base.memory
      };
    }
    const start = performance.now();
    const wires = Array.from({ length: readers }, () => copyWireForWorker(snapshot, base.wire, getWorkerData));
    const copyPrepareMs = performance.now() - start;
    const transfers = wires.map(copyTransferList);
    const copyBytesPerWorker = wires[0].data.arenas.reduce((sum, arena) => sum + arena.copy.byteLength, 0);
    for (const wire of wires) {
      const bytes = wire.data.arenas.reduce((sum, arena) => sum + arena.copy.byteLength, 0);
      if (bytes !== copyBytesPerWorker) throw Error('per-reader copy size mismatch');
    }
    return { wires, transfers, copyPrepareMs, copyBytesPerWorker, memory: base.memory };
  }

  function ask(worker, message, transferList) {
    const started = performance.now();
    let postMs = null;
    return new Promise((resolveReply, rejectReply) => {
      const timer = setTimeout(() => finish(Error('reader timeout')), 90000);
      function cleanup() {
        clearTimeout(timer);
        worker.removeEventListener('message', onMessage);
        worker.removeEventListener('error', onError);
        worker.removeEventListener('messageerror', onError);
      }
      function finish(error, result) {
        cleanup();
        if (error) rejectReply(error);
        else resolveReply(result);
      }
      function onError(event) {
        finish(Error(event.message || 'worker transport failure'));
      }
      function onMessage(event) {
        const received = performance.now();
        const answer = event.data;
        if (answer.error) return finish(Error(answer.error));
        let decodeMs = 0;
        if (message.denseWire === true) {
          try {
            if (!answer.visibleWire || answer.visible !== null) throw Error('missing validation result wire');
            answer.visible = unpackValidationRows(answer.visibleWire);
            delete answer.visibleWire;
            decodeMs = performance.now() - received;
          } catch (error) {
            return finish(error);
          }
        } else if (answer.visibleWire !== undefined) {
          return finish(Error('unexpected validation result wire'));
        }
        const ready = performance.now();
        finish(null, {
          answer,
          timing: {
            postMs,
            roundTripMs: received - started,
            readyRoundTripMs: ready - started,
            decodeMs,
            nonServiceMs: answer.serviceMs === undefined ? null : received - started - answer.serviceMs
          }
        });
      }
      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);
      worker.addEventListener('messageerror', onError);
      try {
        if (transferList?.length) worker.postMessage(message, transferList);
        else worker.postMessage(message);
        postMs = performance.now() - started;
      } catch (error) {
        finish(error);
      }
    });
  }

  async function hashRows(rows) {
    const bytes = new TextEncoder().encode(JSON.stringify(rows));
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return Array.from(digest, value => value.toString(16).padStart(2, '0')).join('');
  }

  async function summarizeReplies(rawReplies) {
    return Promise.all(rawReplies.map(async ({ answer, timing }, worker) => {
      const hashStart = performance.now();
      const visibleHash = await hashRows(answer.visible ?? []);
      const verificationHashMs = performance.now() - hashStart;
      return {
        worker,
        step: answer.step,
        revision: answer.revision,
        size: answer.size,
        points: answer.points,
        selected: answer.selected,
        visibleCount: answer.visible?.length ?? 0,
        visibleHash,
        verificationHashMs,
        timing,
        workerPhases: {
          attachMs: answer.attachMs,
          indexMs: answer.indexMs,
          pointMs: answer.pointMs,
          scanMs: answer.scanMs,
          serviceMs: answer.serviceMs,
          indexRows: answer.indexRows,
          indexCells: answer.indexCells,
          cacheSize: answer.cacheSize,
          overlayRows: answer.overlayRows
        }
      };
    }));
  }

  const target = Math.floor(n / 2);
  const anchor = packed.rowAt(target);
  const idsFor = worker => [target, (target + 1 + worker * 17) % n, (target + 31 + worker * 23) % n, (target + 127 + worker * 29) % n];
  const narrowQuery = row => ({
    left: row.left - 200, bottom: row.bottom - 200,
    right: row.right + 200, top: row.top + 200,
    kind: row.kind, reviewedOnly: false, minimumSpeed: 0
  });

  const firstStart = workerStart;
  const firstPrepared = preparePublication(owner);
  const firstRaw = await Promise.all(workers.map((worker, index) => ask(worker, {
    mode, step: 0, revision: 0, wire: firstPrepared.wires[index],
    query: narrowQuery(anchor), ids: idsFor(index), geometryId: target,
    hold: true, indexed: true, indexCell: 256, sharedGrid,
    changedIds: []
  }, firstPrepared.transfers[index])));
  const firstActionableMs = performance.now() - firstStart;
  const firstReplies = await summarizeReplies(firstRaw);
  const firstAppColdMs = performance.now() - totalStart;

  const changedIds = [];
  const upsert = [];
  const editStart = performance.now();
  for (let i = 0; i < 1000; i++) {
    const id = Math.floor((i + 0.5) * n / 1000);
    const row = get(mode, owner, id);
    if (!row) throw Error('missing road during edit preparation');
    const xy = row.xy.slice();
    xy[0] += i % 2 === 0 ? 1 : -1;
    const changed = { ...row, xy, ...bounds(xy), reviewed: !row.reviewed };
    changedIds.push(id);
    upsert.push([id, changed]);
  }
  owner = edit(mode, owner, { remove: [], upsert });
  const ownerEditMs = performance.now() - editStart;
  if (size(mode, owner) !== n) throw Error('edit changed row count');

  const changedAnchor = upsert[0][1];
  const secondStart = performance.now();
  const secondPrepared = preparePublication(owner);
  const secondRaw = await Promise.all(workers.map((worker, index) => ask(worker, {
    mode, step: 1, revision: 1, wire: secondPrepared.wires[index],
    query: narrowQuery(changedAnchor), ids: idsFor(index), geometryId: changedIds[0],
    hold: true, indexed: true, indexCell: 256,
    changedIds
  }, secondPrepared.transfers[index])));
  const secondPublicationMs = performance.now() - secondStart;
  const secondReplies = await summarizeReplies(secondRaw);

  const columns = packed.columns;
  let extent = { left: Infinity, bottom: Infinity, right: -Infinity, top: -Infinity };
  for (let i = 0; i < n; i++) {
    extent.left = Math.min(extent.left, columns.left.values[i]);
    extent.bottom = Math.min(extent.bottom, columns.bottom.values[i]);
    extent.right = Math.max(extent.right, columns.right.values[i]);
    extent.top = Math.max(extent.top, columns.top.values[i]);
  }
  extent = { left: extent.left - 1000, bottom: extent.bottom - 1000, right: extent.right + 1000, top: extent.top + 1000 };
  const broadStart = performance.now();
  const broadRaw = await Promise.all(workers.map((worker, index) => ask(worker, {
    mode, step: 2, revision: 1,
    query: { ...extent, kind: index % 4, reviewedOnly: false, minimumSpeed: 0 },
    ids: idsFor(index), geometryId: null, hold: false, indexed: true,
    denseStrategy: 'blockscan', denseWire: true, changedIds: []
  })));
  const broadQueryMs = performance.now() - broadStart;
  const broadReplies = await summarizeReplies(broadRaw);

  const initialPayload = payload(mode, initialOwner);
  const finalPayload = payload(mode, owner);
  globalThis.__dedicatedCopyProof = {
    mode, n, readers, arm, workers, initialOwner, owner, upsert, changedIds,
    observations: [
      { step: 0, revision: 0, queries: workers.map(() => narrowQuery(anchor)), ids: workers.map((_, i) => idsFor(i)), geometryIds: workers.map(() => target), replies: firstReplies },
      { step: 1, revision: 1, queries: workers.map(() => narrowQuery(changedAnchor)), ids: workers.map((_, i) => idsFor(i)), geometryIds: workers.map(() => changedIds[0]), replies: secondReplies },
      { step: 2, revision: 1, queries: workers.map((_, i) => ({ ...extent, kind: i % 4, reviewedOnly: false, minimumSpeed: 0 })), ids: workers.map((_, i) => idsFor(i)), geometryIds: workers.map(() => null), replies: broadReplies }
    ]
  };

  return {
    arm, isolated, readers, n, mode,
    inputDecodeMs, ownerBuildMs, gridBuildMs, gridBytes, workerCreateMs,
    firstActionableMs, firstAppColdMs,
    initialCopyPrepareMs: firstPrepared.copyPrepareMs,
    updateCopyPrepareMs: secondPrepared.copyPrepareMs,
    ownerEditMs, secondPublicationMs, broadQueryMs,
    arenaUsedBytes: initialPayload.memory.used,
    arenaCapacityBytes: initialPayload.memory.capacity,
    updatedArenaUsedBytes: finalPayload.memory.used,
    initialCopyBytesPerWorker: firstPrepared.copyBytesPerWorker,
    updateCopyBytesPerWorker: secondPrepared.copyBytesPerWorker,
    totalCopiedBytes: (firstPrepared.copyBytesPerWorker + secondPrepared.copyBytesPerWorker) * readers,
    totalTransferredBytes: copy ? (firstPrepared.copyBytesPerWorker + secondPrepared.copyBytesPerWorker) * readers : 0,
    firstReplies, secondReplies, broadReplies
  };
}

async function verifyScenario() {
  const state = globalThis.__dedicatedCopyProof;
  if (!state) throw Error('missing measured scenario');
  const { digest, mixedMatches, validateMixed, equal } = await import('/proofs/persistent-columnar-table-20261127/lane-fixture.mjs');
  const { get, size } = await import('/proofs/persistent-columnar-table-20261127/schema-lane-runtime.mjs');
  const response = await fetch('/road-fixture.json');
  if (!response.ok) throw Error('independent JSON oracle unavailable');
  const rows = await response.json();
  if (rows.length !== state.n) throw Error('oracle row count');
  const initial = new Map(rows.map(row => [row.id, row]));
  const edited = new Map(initial);
  for (const [id, row] of state.upsert) edited.set(id, row);
  const ids = Array.from({ length: state.n }, (_, i) => i);
  const initialDigest = await digest(state.n, i => initial.get(i));
  const editedDigest = await digest(state.n, i => edited.get(i));
  if (size(state.mode, state.initialOwner) !== state.n || size(state.mode, state.owner) !== state.n) throw Error('owner size');
  equal(await digest(state.n, i => get(state.mode, state.initialOwner, i)), initialDigest, 'owner retained root');
  equal(await digest(state.n, i => get(state.mode, state.owner, i)), editedDigest, 'owner current root');

  const full = row => row === undefined ? null : Object.fromEntries([
    'id', 'kind', 'active', 'left', 'bottom', 'right', 'top', 'xy',
    'roadName', 'speedLimit', 'reviewed', 'connections'
  ].map(key => [key, row[key]]));
  const metadata = row => row === undefined ? undefined : ({
    id: row.id, roadName: row.roadName, speedLimit: row.speedLimit,
    reviewed: row.reviewed, kind: row.kind
  });
  let verifiedVisibleRows = 0;
  let verifiedReplies = 0;
  for (const observation of state.observations) {
    const expected = observation.revision === 0 ? initial : edited;
    for (let worker = 0; worker < state.readers; worker++) {
      const reply = observation.replies[worker];
      const query = observation.queries[worker];
      const expectedVisible = [...expected.values()]
        .filter(row => mixedMatches(row, query))
        .map(validateMixed)
        .sort((a, b) => a[0] - b[0]);
      const visibleHash = await (async values => {
        const bytes = new TextEncoder().encode(JSON.stringify(values));
        const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
        return Array.from(hash, value => value.toString(16).padStart(2, '0')).join('');
      })(expectedVisible);
      const expectedPoints = observation.ids[worker].map(id => metadata(expected.get(id)));
      const expectedSelected = observation.geometryIds[worker] === null
        ? null : full(expected.get(observation.geometryIds[worker]));
      equal(reply.step, observation.step, 'reply step');
      equal(reply.revision, observation.revision, 'reply revision');
      equal(reply.size, expected.size, 'reply size');
      equal(reply.points, expectedPoints, 'point projection');
      equal(reply.selected, expectedSelected, 'selected geometry');
      equal(reply.visibleCount, expectedVisible.length, 'visible count');
      equal(reply.visibleHash, visibleHash, 'visible tuples');
      verifiedVisibleRows += expectedVisible.length;
      verifiedReplies++;
    }
  }

  const history = [
    { step: 0, ids, missing: [] },
    { step: 1, ids, missing: [] }
  ];
  const workerVerifications = await Promise.all(state.workers.map(worker => new Promise((resolveReply, rejectReply) => {
    const timer = setTimeout(() => finish(Error('retained-root verification timeout')), 90000);
    function cleanup() { clearTimeout(timer); worker.removeEventListener('message', onMessage); worker.removeEventListener('error', onError); }
    function finish(error, value) { cleanup(); error ? rejectReply(error) : resolveReply(value); }
    function onError(event) { finish(Error(event.message || 'worker verification failure')); }
    function onMessage(event) {
      const answer = event.data;
      if (answer.error) return finish(Error(answer.error));
      finish(null, answer);
    }
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    worker.postMessage({ mode: state.mode, verify: true, history });
  })));
  for (const answer of workerVerifications) {
    equal(answer.digests, [[0, initialDigest], [1, editedDigest]], 'worker retained roots');
  }
  return {
    passed: true, verifiedReplies, verifiedVisibleRows,
    retainedSnapshotsPerWorker: 2, workerCount: state.readers,
    initialDigest, editedDigest, ownerRows: size(state.mode, state.owner),
    workerIndexConsistency: 'verified by each reader during verify'
  };
}

async function releaseScenario() {
  const state = globalThis.__dedicatedCopyProof;
  if (!state) return { terminated: 0 };
  for (const worker of state.workers) worker.terminate();
  const terminated = state.workers.length;
  delete globalThis.__dedicatedCopyProof;
  return { terminated };
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
function quantile(values, q) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return null;
  return sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)];
}
function memorySummary(value) {
  return {
    peakSampledPssKiB: value?.peakSampledPssKiB ?? null,
    completeSamples: value?.completeSamples ?? 0,
    incompleteSamples: value?.incompleteSamples ?? 0,
    samples: value?.samples ?? []
  };
}

const report = {
  engine, readers, rounds, fixture: fixtureInfo,
  compatibility,
  cpu: cpus()[0]?.model, node: process.version, rows: []
};
const browser = await launcher.launch({ headless: true });
try {
  for (let round = -1; round < rounds; round++) {
    const offset = (round + 1) % arms.length;
    let order = [...arms.slice(offset), ...arms.slice(0, offset)];
    if (round >= 0 && round % 2 === 1) order.reverse();
    for (const arm of order) {
      const { server, url } = await makeServer(arm.isolated);
      const context = await browser.newContext();
      let activeMemory, verificationMemory, metrics, verification, release;
      try {
        const page = await context.newPage();
        await page.goto(url);
        const stopActive = startTreeSampler(100);
        try {
          metrics = await page.evaluate(runScenario, { readers, arm: arm.name, n, dir, proofDir });
        } finally {
          activeMemory = await stopActive();
        }
        const stopVerification = startTreeSampler(100);
        try {
          verification = await page.evaluate(verifyScenario);
        } finally {
          verificationMemory = await stopVerification();
        }
        release = await page.evaluate(releaseScenario);
        assert.equal(verification.passed, true);
        assert.equal(verification.verifiedReplies, readers * 3);
        assert.equal(verification.retainedSnapshotsPerWorker, 2);
        assert.equal(release.terminated, readers);
      } catch (error) {
        report.failure = {
          round, arm: arm.name, error: String(error), stack: error.stack,
          metrics, verification, release
        };
        writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
        throw error;
      } finally {
        await context.close();
        await new Promise(resolveServer => server.close(resolveServer));
      }
      const row = {
        round, warmup: round < 0, ...metrics, verification, release,
        activeMemory: memorySummary(activeMemory),
        verificationMemory: memorySummary(verificationMemory)
      };
      report.rows.push(row);
      writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
      const { activeMemory: _active, verificationMemory: _verify, ...summary } = row;
      console.log(JSON.stringify({
        round, warmup: row.warmup, arm: arm.name,
        appColdMs: metrics.firstAppColdMs, firstActionableMs: metrics.firstActionableMs,
        ownerEditMs: metrics.ownerEditMs, secondPublicationMs: metrics.secondPublicationMs,
        broadQueryMs: metrics.broadQueryMs,
        initialCopyPrepareMs: metrics.initialCopyPrepareMs,
        updateCopyPrepareMs: metrics.updateCopyPrepareMs,
        copiedBytes: metrics.totalCopiedBytes,
        activePeakSampledPssKiB: row.activeMemory.peakSampledPssKiB,
        verifiedReplies: verification.verifiedReplies
      }));
    }
  }
} finally {
  await browser.close();
}

const measured = report.rows.filter(row => !row.warmup);
for (const arm of arms) {
  assert.equal(measured.filter(row => row.arm === arm.name).length, rounds,
    `incomplete measured trials for ${arm.name}`);
}
report.summary = arms.map(arm => {
  const rows = measured.filter(row => row.arm === arm.name);
  const requests = key => rows.flatMap(row => row[key].flatMap(reply => reply.timing.readyRoundTripMs));
  const pss = rows.map(row => row.activeMemory.peakSampledPssKiB).filter(Number.isFinite);
  return {
    arm: arm.name, measuredTrials: rows.length,
    appColdMedianMs: median(rows.map(row => row.firstAppColdMs)),
    firstActionableMedianMs: median(rows.map(row => row.firstActionableMs)),
    ownerEditMedianMs: median(rows.map(row => row.ownerEditMs)),
    updatePublicationMedianMs: median(rows.map(row => row.secondPublicationMs)),
    broadQueryMedianMs: median(rows.map(row => row.broadQueryMs)),
    initialReadyMedianMs: median(requests('firstReplies')),
    initialReadyP95Ms: quantile(requests('firstReplies'), 0.95),
    updateReadyMedianMs: median(requests('secondReplies')),
    updateReadyP95Ms: quantile(requests('secondReplies'), 0.95),
    broadReadyMedianMs: median(requests('broadReplies')),
    broadReadyP95Ms: quantile(requests('broadReplies'), 0.95),
    activePeakSampledPssMedianKiB: median(pss),
    arenaUsedBytes: median(rows.map(row => row.arenaUsedBytes)),
    copyBytesPerWorker: median(rows.map(row => row.initialCopyBytesPerWorker)),
    updateCopyBytesPerWorker: median(rows.map(row => row.updateCopyBytesPerWorker)),
    totalCopiedBytesPerTrial: median(rows.map(row => row.totalCopiedBytes))
  };
});
writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ summary: report.summary }));
