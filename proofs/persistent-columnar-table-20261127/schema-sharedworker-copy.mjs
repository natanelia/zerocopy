import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { cpus } from 'node:os';
import { createHash } from 'node:crypto';
import { chromium, firefox } from 'playwright';
import { startTreeSampler } from './process-memory.mjs';

const [output = 'copy-results.json', engine = 'chromium'] = process.argv.slice(2);
const launcher = { chromium, firefox }[engine];
assert(launcher, 'unsupported browser engine');
const n = 100000;
const root = resolve('.');
const dir = '/proofs/persistent-columnar-table-20261127';
const fixture = readFileSync(resolve(root, 'road-input/roads-100000.json'));
const fixtureHash = createHash('sha256').update(fixture).digest('hex');
const server = createServer((req, res) => {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  res.setHeader('Cache-Control', 'no-store');
  try {
    const path = new URL(req.url, 'http://127.0.0.1').pathname;
    if (path === '/') {
      res.setHeader('Content-Type', 'text/html');
      return res.end('<!doctype html><title>ZeroCopy SharedWorker copy proof</title>');
    }
    if (path === '/road-fixture.json') {
      res.setHeader('Content-Type', 'application/json');
      return res.end(fixture);
    }
    if (!path.startsWith(dir + '/') && !path.startsWith('/dist/')) return res.writeHead(404).end();
    const file = resolve(root, '.' + path);
    if (!file.startsWith(root + sep) || !/\.(?:mjs|js)$/.test(file)) return res.writeHead(404).end();
    res.setHeader('Content-Type', 'text/javascript');
    return res.end(readFileSync(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen));
const origin = 'http://127.0.0.1:' + server.address().port;

async function runTrial(args) {
  const appStart = performance.now();
  const { readerCount, arm, token, directory } = args;
  const n = args.fixtureRows;
  if (!Number.isSafeInteger(n) || n <= 0) throw new Error('invalid fixture row count');

  function assert(condition, message = 'assertion failed') {
    if (!condition) throw new Error(message);
  }
  assert.equal = (actual, expected, message = 'values differ') => {
    if (!Object.is(actual, expected)) throw new Error(message + ': expected ' + String(expected) + ', received ' + String(actual));
  };
  function equalValue(actual, expected) {
    if (Object.is(actual, expected)) return true;
    if (typeof actual !== 'object' || actual === null || typeof expected !== 'object' || expected === null) return false;
    if (Array.isArray(actual) !== Array.isArray(expected)) return false;
    const actualKeys = Object.keys(actual).sort();
    const expectedKeys = Object.keys(expected).sort();
    if (actualKeys.length !== expectedKeys.length) return false;
    return actualKeys.every((key, index) => key === expectedKeys[index] && equalValue(actual[key], expected[key]));
  }
  assert.deepEqual = (actual, expected, message = 'values differ') => {
    if (!equalValue(actual, expected)) throw new Error(message + ': structures differ');
  };
  function median(values) {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }
  function maximum(values) { return values.length ? Math.max(...values) : null; }

  const mode = 'schema-mixed-packed-column-bulk-direct-row-occupancy32-fieldwise-proof';
  const { configureMemory } = await import('/dist/shared.js');
  const { createSharedSession } = await import('/dist/worker.js');
  const { build, edit, patchScalars, arenaUsage } = await import(directory + '/schema-lane-runtime.mjs');
  const { mixedMatches, validateMixed, bounds, digest } = await import(directory + '/lane-fixture.mjs');

  if (!crossOriginIsolated || typeof SharedArrayBuffer === 'undefined') {
    throw new Error('copy proof still requires the shared-WASM engine capability');
  }
  configureMemory({ maximumBytes: 512 * 1024 * 1024 });

  const fetchStarted = performance.now();
  const response = await fetch('/road-fixture.json');
  if (!response.ok) throw new Error('road fixture unavailable');
  const rows = await response.json();
  const parsedAt = performance.now();
  if (!Array.isArray(rows) || rows.length !== n) throw new Error('road fixture size mismatch');
  for (let i = 0; i < n; i++) {
    const row = rows[i];
    if (row.id !== i || !validateMixed(row)[3] || row.speedLimit !== null ||
        row.connections !== null || row.reviewed !== false) {
      throw new Error('road fixture validation failed at ' + i);
    }
  }
  const validatedAt = performance.now();

  const buildStarted = performance.now();
  let owner = build(mode, rows);
  const buildMs = performance.now() - buildStarted;
  const initialUsage = arenaUsage(owner, mode);
  const initialUsedBytes = initialUsage.reduce((sum, arena) => sum + arena.used, 0);
  const initialCapacityBytes = initialUsage.reduce((sum, arena) => sum + arena.capacity, 0);
  const rootValue = snapshot => ({ index: snapshot.index, ...snapshot.columns });
  const session = createSharedSession(rootValue(owner), {
    copy: true,
    delivery: 'all',
    channel: 'columnar-sharedworker-copy-proof',
    timeoutMs: 120000,
  });

  const ports = [];
  const sendMetrics = [];
  const seenBuffers = new Set();
  let nextRequest = 0;
  let fatalError;

  function createPort(index) {
    const shared = new SharedWorker(directory + '/schema-sharedworker-copy-reader.mjs?run=' + encodeURIComponent(token), {
      type: 'module',
      name: token,
    });
    const port = shared.port;
    port.start();
    const metrics = [];
    sendMetrics[index] = metrics;
    const versionWaiters = new Map();
    const requests = new Map();
    let readyResolve, readyReject;
    const ready = new Promise((resolveReady, rejectReady) => {
      readyResolve = resolveReady;
      readyReject = rejectReady;
    });
    const versions = new Map();
    const endpoint = {
      postMessage(...messageArgs) {
        const message = messageArgs[0];
        if (message?.protocol === 'zerocopy/session' && message.kind === 'snapshot') {
          const arenas = message.data?.arenas ?? [];
          if (!arenas.length || arenas.some(arena => !arena.copy || arena.memory)) {
            throw new Error('copy-mode snapshot did not contain independent byte copies');
          }
          const buffers = arenas.map(arena => arena.copy.buffer);
          if (new Set(buffers).size !== buffers.length) throw new Error('duplicate arena buffer in one peer snapshot');
          for (const buffer of buffers) {
            if (seenBuffers.has(buffer)) throw new Error('arena copy buffer reused across peers or revisions');
            seenBuffers.add(buffer);
            if (buffer.byteLength === 0) throw new Error('copy buffer unexpectedly detached before send');
          }
          const transferList = messageArgs[1] ?? [];
          if (arm === 'transfer') {
            if (messageArgs.length !== 2 || transferList.length !== buffers.length ||
                buffers.some((buffer, i) => transferList[i] !== buffer)) {
              throw new Error('transferCopies did not transfer exactly the per-peer arena buffers');
            }
          } else if (messageArgs.length !== 1) {
            throw new Error('baseline copy unexpectedly used a transfer list');
          }
          const before = performance.now();
          const result = port.postMessage.apply(port, messageArgs);
          const postMessageMs = performance.now() - before;
          const detached = buffers.every(buffer => buffer.byteLength === 0);
          if (arm === 'transfer' && !detached) throw new Error('transferred buffers were not detached');
          if (arm !== 'transfer' && detached) throw new Error('structured-clone buffers were detached');
          metrics.push({
            reader: index,
            sequence: message.sequence,
            arenaCount: arenas.length,
            bytes: arenas.reduce((sum, arena) => sum + arena.used, 0),
            transfer: arm === 'transfer',
            detached,
            postMessageMs,
          });
          return result;
        }
        return port.postMessage.apply(port, messageArgs);
      },
      addEventListener: port.addEventListener.bind(port),
      removeEventListener: port.removeEventListener.bind(port),
      start: port.start.bind(port),
    };
    port.addEventListener('message', event => {
      const message = event.data;
      if (!message || typeof message.type !== 'string') return;
      if (message.type === 'ready') {
        if (message.sharedMemoryAttached !== true) {
          fatalError = new Error('SharedWorker did not attach its copied snapshot to shared WASM memory');
          readyReject(fatalError);
          return;
        }
        readyResolve(message);
      } else if (message.type === 'version') {
        versions.set(message.version, message);
        const waiters = versionWaiters.get(message.version);
        if (waiters) {
          versionWaiters.delete(message.version);
          for (const resolveVersion of waiters) resolveVersion(message);
        }
      } else if (message.type === 'proof-result' || message.type === 'proof-verified' ||
                 message.type === 'proof-pong' || message.type === 'proof-error') {
        const pending = requests.get(message.id);
        if (pending) {
          requests.delete(message.id);
          clearTimeout(pending.timer);
          const roundTripMs = performance.now() - pending.startedAt;
          if (message.type === 'proof-error') pending.reject(new Error(message.message));
          else pending.resolve({ ...message, roundTripMs });
        }
      } else if (message.type === 'reader-error') {
        fatalError = new Error(message.message);
        readyReject(fatalError);
        for (const pending of requests.values()) {
          clearTimeout(pending.timer);
          pending.reject(fatalError);
        }
        requests.clear();
      }
    });
    const waitVersion = version => {
      if (fatalError) return Promise.reject(fatalError);
      if (versions.has(version)) return Promise.resolve(versions.get(version));
      return new Promise((resolveVersion, rejectVersion) => {
        const timer = setTimeout(() => {
          const waiters = versionWaiters.get(version);
          if (waiters) {
            const remaining = waiters.filter(item => item !== finish);
            if (remaining.length) versionWaiters.set(version, remaining);
            else versionWaiters.delete(version);
          }
          rejectVersion(new Error('reader ' + index + ' missing version ' + version));
        }, 120000);
        const finish = value => {
          clearTimeout(timer);
          resolveVersion(value);
        };
        const waiters = versionWaiters.get(version) ?? [];
        waiters.push(finish);
        versionWaiters.set(version, waiters);
      });
    };
    const request = (type, fields = {}) => {
      if (fatalError) return Promise.reject(fatalError);
      const id = token + ':' + index + ':' + (++nextRequest);
      return new Promise((resolveRequest, rejectRequest) => {
        const startedAt = performance.now();
        const timer = setTimeout(() => {
          requests.delete(id);
          rejectRequest(new Error('reader ' + index + ' timed out on ' + type));
        }, 120000);
        requests.set(id, { resolve: resolveRequest, reject: rejectRequest, timer, startedAt });
        try {
          port.postMessage({ type, id, ...fields });
        } catch (error) {
          clearTimeout(timer);
          requests.delete(id);
          rejectRequest(error);
        }
      });
    };
    return {
      shared, port, endpoint, ready, waitVersion, request, metrics, versions,
      pendingRequestCount: () => requests.size,
      pendingVersionWaiterCount: () => versionWaiters.size,
    };
  }

  const workerCreateStarted = performance.now();
  for (let i = 0; i < readerCount; i++) ports.push(createPort(i));
  const workerCreateMs = performance.now() - workerCreateStarted;
  const connectStarted = performance.now();
  const [connectResult, workerCapabilities] = await Promise.all([
    session.connect(ports.map(reader => reader.endpoint), { transferCopies: arm === 'transfer' }),
    Promise.all(ports.map(reader => reader.ready)),
  ]);
  void connectResult;
  const connectMs = performance.now() - connectStarted;

  let oracleRows = rows;
  const oracleSnapshots = [rows];
  const queryStarted = performance.now();

  function queryFor(readerIndex, revision, dense) {
    if (dense) {
      return {
        left: -1e9, bottom: -1e9, right: 1e9, top: 1e9,
        kind: readerIndex % 4, reviewedOnly: false, minimumSpeed: 0,
      };
    }
    const id = revision === 1
      ? (revisionOneIds[readerIndex % revisionOneIds.length])
      : ((readerIndex * 9973 + 1234) % n);
    const anchor = oracleRows[id];
    return {
      left: anchor.left - 500,
      bottom: anchor.bottom - 500,
      right: anchor.right + 500,
      top: anchor.top + 500,
      kind: anchor.kind,
      reviewedOnly: false,
      minimumSpeed: 0,
    };
  }

  async function hashText(value) {
    const bytes = new TextEncoder().encode(value);
    const result = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(result), byte => byte.toString(16).padStart(2, '0')).join('');
  }
  function expectedVisible(source, query) {
    const result = [];
    for (const row of source) if (mixedMatches(row, query)) result.push(validateMixed(row));
    result.sort((a, b) => a[0] - b[0]);
    return result;
  }
  function expectedPoints(source, ids) {
    return ids.map(id => ({
      id: source[id].id,
      roadName: source[id].roadName,
      speedLimit: source[id].speedLimit,
      reviewed: source[id].reviewed,
      kind: source[id].kind,
    }));
  }
  async function queryAll(revision, dense) {
    const started = performance.now();
    const results = await Promise.all(ports.map(async (reader, readerIndex) => {
      const query = queryFor(readerIndex, revision, dense);
      const selectedId = dense ? readerIndex * 9973 % n : (revision === 1 ? revisionOneIds[readerIndex % revisionOneIds.length] : (readerIndex * 9973 + 1234) % n);
      const ids = [selectedId, (selectedId + 1) % n, (selectedId + 17) % n, (selectedId + 31) % n];
      const response = await reader.request('query', { revision, query, ids, selectedId });
      assert(Number.isFinite(response.roundTripMs) && response.roundTripMs >= 0, 'finite reader round-trip timing');
      assert(Number.isFinite(response.serviceMs) && response.serviceMs >= 0, 'finite reader service timing');
      const expected = expectedVisible(oracleRows, query);
      const expectedHash = await hashText(JSON.stringify(expected));
      assert.equal(response.revision, revision, 'reader revision');
      assert.equal(response.visibleCount, expected.length, 'visible count');
      assert.equal(response.visibleHash, expectedHash, 'full query result');
      assert.deepEqual(response.points, expectedPoints(oracleRows, ids), 'selective metadata');
      assert.deepEqual(response.selected, oracleRows[selectedId], 'selected full row');
      if (dense && expected.length === 0) throw new Error('dense query returned no rows');
      return {
        reader: readerIndex,
        roundTripMs: response.roundTripMs,
        serviceMs: response.serviceMs,
        visibleCount: response.visibleCount,
        blocksVisited: response.blocksVisited,
        scratchBytes: response.scratchBytes,
      };
    }));
    return {
      allReadersMs: performance.now() - started,
      readerRoundTripMs: results.map(result => result.roundTripMs),
      readerServiceMs: results.map(result => result.serviceMs),
      medianReaderMs: median(results.map(result => result.roundTripMs)),
      maxReaderMs: maximum(results.map(result => result.roundTripMs)),
      medianServiceMs: median(results.map(result => result.serviceMs)),
      maxServiceMs: maximum(results.map(result => result.serviceMs)),
      visibleCounts: results.map(result => result.visibleCount),
      blocksVisited: results.map(result => result.blocksVisited),
      scratchBytes: results.map(result => result.scratchBytes),
    };
  }

  const initialQuery = await queryAll(0, false);
  const firstAllReadersUsefulMs = performance.now() - queryStarted;
  const timeToAllReadersActionableMs = performance.now() - appStart;

  const revisionOneIds = Array.from({ length: 25 }, (_, index) => (index * 3973 + 17) % n);
  const sparseBatch = {
    remove: [],
    upsert: revisionOneIds.map(id => {
      const row = oracleRows[id];
      const xy = row.xy.slice();
      xy[0] += 1.25;
      xy[1] -= 0.75;
      return [id, { ...row, xy, ...bounds(xy) }];
    }),
  };
  const sparseStarted = performance.now();
  owner = edit(mode, owner, sparseBatch);
  oracleRows = oracleRows.slice();
  for (const [id, row] of sparseBatch.upsert) oracleRows[id] = row;
  oracleSnapshots[1] = oracleRows;
  const sparseEditMs = performance.now() - sparseStarted;
  const sparsePublishStarted = performance.now();
  const sparseVersion = session.publish(rootValue(owner));
  const sparsePublishMs = performance.now() - sparsePublishStarted;
  assert.equal(sparseVersion, 1);
  const sparseReadyStarted = performance.now();
  await Promise.all(ports.map(reader => reader.waitVersion(1)));
  const sparseReadyMs = performance.now() - sparseReadyStarted;
  const sparseQuery = await queryAll(1, false);

  const denseCount = 10000;
  const denseEntries = Array.from({ length: denseCount }, (_, index) => {
    const id = (index * 7919 + 23) % n;
    const row = oracleRows[id];
    return [id, { reviewed: !row.reviewed, speedLimit: row.speedLimit === null ? 40 : null }];
  });
  const denseStarted = performance.now();
  owner = patchScalars(mode, owner, denseEntries);
  oracleRows = oracleRows.slice();
  for (const [id, patch] of denseEntries) oracleRows[id] = { ...oracleRows[id], ...patch };
  oracleSnapshots[2] = oracleRows;
  const denseEditMs = performance.now() - denseStarted;
  const densePublishStarted = performance.now();
  const denseVersion = session.publish(rootValue(owner));
  const densePublishMs = performance.now() - densePublishStarted;
  assert.equal(denseVersion, 2);
  const denseReadyStarted = performance.now();
  await Promise.all(ports.map(reader => reader.waitVersion(2)));
  const denseReadyMs = performance.now() - denseReadyStarted;
  const denseQuery = await queryAll(2, true);

  const verifyStarted = performance.now();
  const expectedDigests = [];
  for (let revision = 0; revision < oracleSnapshots.length; revision++) {
    const value = await digest(n, id => oracleSnapshots[revision][id]);
    expectedDigests.push({ revision, size: value.size, hash: value.hash });
  }
  const verified = await Promise.all(ports.map(reader => reader.request('verify', {
    size: n,
    revisions: [0, 1, 2],
  })));
  for (const response of verified) {
    assert.deepEqual(response.digests, expectedDigests, 'every retained root');
    assert.equal(response.readOnly, true, 'reader immutability');
  }
  const retainedVerificationMs = performance.now() - verifyStarted;
  assert(ports.every(reader => reader.pendingRequestCount() === 0), 'no pending reader requests');
  assert(ports.every(reader => reader.pendingVersionWaiterCount() === 0), 'no pending version waiters');

  const sendByVersion = new Map();
  for (const metrics of sendMetrics) for (const item of metrics) {
    const entries = sendByVersion.get(item.sequence) ?? [];
    entries.push(item);
    sendByVersion.set(item.sequence, entries);
  }
  const copyByVersion = [];
  for (const revision of [0, 1, 2]) {
    const entries = sendByVersion.get(revision) ?? [];
    assert.equal(entries.length, readerCount, 'one full snapshot per reader and revision');
    const bytes = entries.map(entry => entry.bytes);
    const arenaCounts = entries.map(entry => entry.arenaCount);
    assert.equal(new Set(bytes).size, 1, 'same copied bytes for each peer');
    assert.equal(new Set(arenaCounts).size, 1, 'same arena count for each peer');
    assert(entries.every(entry => entry.transfer === (arm === 'transfer')));
    assert(entries.every(entry => entry.detached === (arm === 'transfer')));
    copyByVersion.push({
      revision,
      arenasPerPeer: arenaCounts[0],
      bytesPerPeer: bytes[0],
      totalPeerBytes: bytes[0] * readerCount,
      postMessageMs: entries.map(entry => entry.postMessageMs),
      medianPostMessageMs: median(entries.map(entry => entry.postMessageMs)),
      maxPostMessageMs: maximum(entries.map(entry => entry.postMessageMs)),
    });
  }

  const result = {
    engine: args.engine,
    browserVersion: args.browserVersion,
    readerCount,
    arm,
    token,
    crossOriginIsolated: true,
    sharedWorkerBoundary: true,
    transferCopies: arm === 'transfer',
    fixtureRows: n,
    fixtureBytes: args.fixtureBytes,
    fixtureSha256: args.fixtureSha256,
    fetchMs: parsedAt - fetchStarted,
    parseAndValidateMs: validatedAt - parsedAt,
    buildMs,
    workerCreateMs,
    connectMs,
    firstAllReadersUsefulMs,
    timeToAllReadersActionableMs,
    timingScope: 'from page.evaluate entry after navigation; includes fixture fetch, parse, validation, column build, SharedWorker creation/connection and the first all-reader query; excludes browser launch and navigation',
    sharedWorkerInstances: 1,
    readerPorts: readerCount,
    sharedWorkerCapabilities: workerCapabilities.map(({ crossOriginIsolated, sharedArrayBuffer, sharedMemoryAttached }) => ({
      crossOriginIsolated, sharedArrayBuffer, sharedMemoryAttached,
    })),
    initialArenaCount: initialUsage.length,
    initialUsedBytes: initialUsedBytes,
    initialCapacityBytes: initialCapacityBytes,
    initialQuery,
    sparse: {
      changedRows: sparseBatch.upsert.length,
      editMs: sparseEditMs,
      publishSyncMs: sparsePublishMs,
      allReadersReadyMs: sparseReadyMs,
      query: sparseQuery,
    },
    dense: {
      changedRows: denseEntries.length,
      editMs: denseEditMs,
      publishSyncMs: densePublishMs,
      allReadersReadyMs: denseReadyMs,
      query: denseQuery,
    },
    retainedVerificationMs,
    retainedSnapshotsPerReader: oracleSnapshots.length,
    retainedRootsVerified: verified.length * oracleSnapshots.length,
    copyByVersion,
    queryRowsVerified: initialQuery.visibleCounts.reduce((sum, count) => sum + count, 0) +
      sparseQuery.visibleCounts.reduce((sum, count) => sum + count, 0) +
      denseQuery.visibleCounts.reduce((sum, count) => sum + count, 0),
    verified: true,
  };

  session.dispose();
  for (const reader of ports) {
    try { reader.port.close(); } catch {}
  }
  return result;
}

const report = {
  version: 1,
  engine,
  node: process.version,
  cpu: cpus()[0]?.model,
  fixture: {
    rows: n,
    bytes: fixture.byteLength,
    sha256: fixtureHash,
    source: 'pinned 2025 TIGER/Line Los Angeles County road centerlines',
  },
  sourceBase: '494b40b38110071c8e22d29f6ee4d317c76a50b5',
  transport: 'one SharedWorker instance with multiple MessagePort reader connections; copy vs transferCopies',
  modes: [
    { readerCount: 4, arms: ['copy', 'transfer'], measuredRounds: 1, warmup: 'copy and transfer' },
    { readerCount: 8, arms: ['copy', 'aa', 'transfer'], measuredRounds: 2, warmup: 'each arm' },
  ],
  rows: [],
};
const orders = {
  4: [['copy', 'transfer']],
  8: [['copy', 'transfer', 'aa'], ['aa', 'transfer', 'copy']],
};
try {
  for (const readerCount of [4, 8]) {
    const arms = readerCount === 4 ? ['copy', 'transfer'] : ['copy', 'aa', 'transfer'];
    for (const arm of arms) {
      const browser = await launcher.launch({ headless: true });
      const page = await browser.newPage();
      try {
        const browserVersion = browser.version();
        await page.goto(origin);
        const stop = startTreeSampler(100);
        let result;
        let memory;
        try {
          result = await page.evaluate(runTrial, {
            engine,
            browserVersion,
            readerCount,
            arm,
            token: 'zc-copy-' + engine + '-' + readerCount + '-' + arm + '-warm',
            directory: dir,
            fixtureRows: n,
            fixtureBytes: fixture.byteLength,
            fixtureSha256: fixtureHash,
          });
        } finally {
          memory = await stop();
        }
        report.rows.push({
          ...result,
          round: -1,
          memory: {
            peakSampledPssKiB: memory.peakSampledPssKiB,
            completeSamples: memory.completeSamples,
            incompleteSamples: memory.incompleteSamples,
          },
        });
        writeFileSync(output, JSON.stringify(report, null, 2));
        await page.close();
      } catch (error) {
        throw error;
      } finally {
        await browser.close();
      }
    }
    if (readerCount === 4) {
      for (const arm of ['copy', 'transfer']) {
        const browser = await launcher.launch({ headless: true });
        const page = await browser.newPage();
        try {
          const browserVersion = browser.version();
          await page.goto(origin);
          const stop = startTreeSampler(100);
          let result;
          let memory;
          try {
            result = await page.evaluate(runTrial, {
              engine,
              browserVersion,
              readerCount,
              arm,
              token: 'zc-copy-' + engine + '-' + readerCount + '-' + arm + '-measured',
              directory: dir,
            fixtureRows: n,
              fixtureBytes: fixture.byteLength,
              fixtureSha256: fixtureHash,
            });
          } finally {
            memory = await stop();
          }
          report.rows.push({
            ...result,
            round: 0,
            memory: {
              peakSampledPssKiB: memory.peakSampledPssKiB,
              completeSamples: memory.completeSamples,
              incompleteSamples: memory.incompleteSamples,
            },
          });
          writeFileSync(output, JSON.stringify(report, null, 2));
          await page.close();
        } finally {
          await browser.close();
        }
      }
    } else {
      for (const order of orders[8]) {
        const round = report.rows.filter(row => row.readerCount === 8 && row.round >= 0).length / 3;
        for (const arm of order) {
          const browser = await launcher.launch({ headless: true });
          const page = await browser.newPage();
          try {
            const browserVersion = browser.version();
            await page.goto(origin);
            const stop = startTreeSampler(100);
            let result;
            let memory;
            try {
              result = await page.evaluate(runTrial, {
                engine,
                browserVersion,
                readerCount,
                arm,
                token: 'zc-copy-' + engine + '-' + readerCount + '-' + arm + '-round-' + round,
                directory: dir,
            fixtureRows: n,
                fixtureBytes: fixture.byteLength,
                fixtureSha256: fixtureHash,
              });
            } finally {
              memory = await stop();
            }
            report.rows.push({
              ...result,
              round,
              memory: {
                peakSampledPssKiB: memory.peakSampledPssKiB,
                completeSamples: memory.completeSamples,
                incompleteSamples: memory.incompleteSamples,
              },
            });
            writeFileSync(output, JSON.stringify(report, null, 2));
            await page.close();
          } finally {
            await browser.close();
          }
        }
      }
    }
  }
  const summary = report.rows.map(row => ({
    readerCount: row.readerCount,
    arm: row.arm,
    round: row.round,
    timeToAllReadersActionableMs: row.timeToAllReadersActionableMs,
    initialQueryMaxReaderMs: row.initialQuery.maxReaderMs,
    sparseReadyMs: row.sparse.allReadersReadyMs,
    sparseQueryMaxReaderMs: row.sparse.query.maxReaderMs,
    denseReadyMs: row.dense.allReadersReadyMs,
    denseQueryMaxReaderMs: row.dense.query.maxReaderMs,
    copiedBytesPerPeer: row.copyByVersion.map(item => item.bytesPerPeer),
    peakSampledPssMiB: row.memory.peakSampledPssKiB / 1024,
    verified: row.verified,
  }));
  console.log('Z ' + JSON.stringify({ engine, summary }));
} catch (error) {
  report.failure = { message: String(error), stack: error.stack };
  writeFileSync(output, JSON.stringify(report, null, 2));
  throw error;
} finally {
  server.close();
}
