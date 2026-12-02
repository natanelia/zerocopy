import { SharedMap, configureMemory } from '../../dist/shared.js';
import { spawn } from '../../dist/worker.js';
import {
  buildRoadColumns,
  edit,
  get,
  payload,
  size,
} from '../persistent-columnar-table-20261127/schema-lane-runtime.mjs';
import { mixedMatches, validateMixed, digest as digestSnapshot } from '../persistent-columnar-table-20261127/lane-fixture.mjs';
import { decodeRoads } from '../persistent-columnar-table-20261127/road-binary-input.mjs';

const CHANNEL = 'task-api-schema-road-cancel-proof';
const MODE = 'schema-mixed-packed-column-bulk-direct-row-occupancy32-fieldwise-proof';
const ROWS = 100000;
const BLOCK_ROWS = 256;
const ARMS = ['drain', 'drain-aa', 'poll', 'cancel'];

function hashRows(rows) {
  const bytes = new TextEncoder().encode(JSON.stringify(rows));
  return crypto.subtle.digest('SHA-256', bytes).then(hash =>
    Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, '0')).join(''));
}

function queryForAnchor(row) {
  return {
    kind: row.kind,
    left: row.left - 5,
    bottom: row.bottom - 5,
    right: row.right + 5,
    top: row.top + 5,
    reviewedOnly: false,
    minimumSpeed: 0,
  };
}

function broadQuery(kind) {
  return {
    kind,
    left: -1e9,
    bottom: -1e9,
    right: 1e9,
    top: 1e9,
    reviewedOnly: false,
    minimumSpeed: 0,
  };
}

async function expectedDigest(rows, query) {
  const values = rows.filter(row => mixedMatches(row, query))
    .map(validateMixed)
    .sort((a, b) => a[0] - b[0]);
  return { count: values.length, digest: await hashRows(values) };
}

function waitFor(worker, kind, id) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      worker.removeEventListener('message', receive);
      reject(new Error('worker did not emit ' + kind + ' for ' + id));
    }, 15000);
    function receive(event) {
      if (event.data?.kind !== kind || event.data.id !== id) return;
      clearTimeout(timer);
      worker.removeEventListener('message', receive);
      resolve(performance.now());
    }
    worker.addEventListener('message', receive);
  });
}

function median(values) {
  const sorted = values.filter(Number.isFinite).slice().sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function quantile(values, q) {
  const sorted = values.filter(Number.isFinite).slice().sort((a, b) => a - b);
  if (!sorted.length) return null;
  return sorted[Math.max(0, Math.ceil(sorted.length * q) - 1)];
}

async function runArm(readers, fixtureRows, packedColumns, anchors, arm, round, bursts) {
  const armStart = performance.now();
  const workers = Array.from({ length: readers }, () =>
    new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' }));
  const states = workers.map(() => new SharedMap('number'));
  let executors = [];
  const ownerBuildStart = performance.now();
  let owner = buildRoadColumns(ROWS, packedColumns);
  const ownerBuildMs = performance.now() - ownerBuildStart;
  let rows = fixtureRows.map(row => ({ ...row, xy: row.xy.slice(),
    connections: row.connections === null ? null : row.connections.slice() }));
  let revision = 0;
  const initialDigest = await digestSnapshot(ROWS, i => rows[i]);
  const initialOwnerDigest = await digestSnapshot(ROWS, i => get(MODE, owner, i));
  if (initialOwnerDigest !== initialDigest) throw new Error('initial schema root differs from JSON oracle');
  const initialPayload = payload(MODE, owner);
  const setupStart = performance.now();

  try {
    executors = await Promise.all(workers.map((worker, i) =>
      spawn(() => worker, { state: states[i], channel: CHANNEL, memory: 'share' })));
    await Promise.all(executors.map(executor =>
      executor.run.install({ mode: MODE, revision: 0, wire: initialPayload.wire })));
    const workerStartMs = performance.now() - setupStart;
    const initialQueries = workers.map((_, i) => queryForAnchor(anchors[i % 4]));
    const initialExpected = await Promise.all(initialQueries.map(query => expectedDigest(rows, query)));
    const initialIds = workers.map((_, i) => 'initial-' + arm + '-' + round + '-' + i);
    const initialPromises = executors.map((executor, i) =>
      executor.run.scan({
        id: initialIds[i],
        revision: 0,
        generation: 0,
        query: initialQueries[i],
        cancelMode: 'none',
      }).then(value => ({ value, at: performance.now() })));
    const initialRecords = await Promise.all(initialPromises);
    for (let i = 0; i < readers; i++) {
      const value = initialRecords[i].value;
      if (value.cancelled || value.visited !== ROWS ||
          value.revision !== 0 || value.count !== initialExpected[i].count ||
          value.digest !== initialExpected[i].digest) {
        throw new Error('initial actionable query differs from independent JSON oracle');
      }
    }
    const initialQueryMs = Math.max(...initialRecords.map(record => record.at)) -
      (setupStart + workerStartMs);
    const firstActionableMs = Math.max(...initialRecords.map(record => record.at)) - armStart;
    const samples = [];

    for (let burst = 0; burst < bursts; burst++) {
      const burstStart = performance.now();
      const nextRevision = revision + 1;
      const nextActive = nextRevision % 2 === 1 ? false : true;
      const nextRows = rows.slice();
      const upsert = anchors.map(anchor => {
        const row = { ...rows[anchor.id], active: nextActive };
        nextRows[anchor.id] = row;
        return [anchor.id, row];
      });
      const editStart = performance.now();
      const nextOwner = edit(MODE, owner, { remove: [], upsert });
      const nextPayload = payload(MODE, nextOwner);
      const ownerEditMs = performance.now() - editStart;
      const nextDigest = await digestSnapshot(ROWS, i => nextRows[i]);
      const expectedOld = await Promise.all(workers.map((_, i) =>
        expectedDigest(rows, broadQuery(i % 4))));
      const expectedFinal = await Promise.all(workers.map((_, i) =>
        expectedDigest(nextRows, queryForAnchor(anchors[i % 4]))));

      const controllers = workers.map(() => new AbortController());
      const gates = workers.map(() =>
        new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT)));
      const oldIds = workers.map((_, i) => arm + '-' + round + '-' + burst + '-' + i + '-old');
      const finalIds = workers.map((_, i) => arm + '-' + round + '-' + burst + '-' + i + '-new');
      const generations = workers.map((_, i) => (round + 1) * 1000 + burst * 16 + i);
      const oldStarted = workers.map((worker, i) => waitFor(worker, 'scan-started', oldIds[i]));
      const oldProgress = workers.map((worker, i) => waitFor(worker, 'scan-progress', oldIds[i]));
      const oldCalls = executors.map((executor, i) => {
        const promise = executor.run.scan({
          id: oldIds[i],
          revision,
          generation: generations[i],
          query: broadQuery(i % 4),
          cancelMode: arm === 'drain' || arm === 'drain-aa' ? 'signal' : 'flag',
          barrier: gates[i].buffer,
        }, { signal: controllers[i].signal });
        const outcome = promise.then(
          value => ({ ok: true, value }),
          error => ({ ok: false, message: error?.message || String(error) }),
        );
        const settled = promise.settled.then(() => performance.now());
        return { promise, outcome, settled };
      });

      const startedAt = await Promise.all(oldStarted);
      const progressAt = await Promise.all(oldProgress);
      const requestStart = performance.now();
      let abortAt = null;
      if (arm !== 'poll') {
        abortAt = performance.now();
        for (const controller of controllers) {
          controller.abort(new Error('superseded by newer viewport'));
        }
      }

      const installCalls = executors.map(executor =>
        executor.run.install({ mode: MODE, revision: nextRevision, wire: nextPayload.wire })
          .then(value => ({ value, at: performance.now() })));
      const finalPromises = executors.map((executor, i) =>
        executor.run.scan({
          id: finalIds[i],
          revision: nextRevision,
          generation: generations[i],
          query: queryForAnchor(anchors[i % 4]),
          cancelMode: 'none',
        }).then(value => ({ value, at: performance.now() })));

      // Every reader is paused after exactly one 256-row block. Release all
      // readers only after cancellation flags and the newer publication exist.
      for (const gate of gates) {
        Atomics.store(gate, 0, 1);
        Atomics.notify(gate, 0);
      }

      const [installResults, finalRecords, oldSettledAt, oldOutcomes] = await Promise.all([
        Promise.all(installCalls),
        Promise.all(finalPromises),
        Promise.all(oldCalls.map(item => item.settled)),
        Promise.all(oldCalls.map(item => item.outcome)),
      ]);
      const oldStats = await Promise.all(executors.map((executor, i) =>
        executor.run.stats({ id: oldIds[i] })));

      for (let i = 0; i < readers; i++) {
        if (installResults[i].value.revision !== nextRevision ||
            installResults[i].value.rows !== ROWS) {
          throw new Error('reader did not install the newer schema publication');
        }
        const stat = oldStats[i];
        if (stat.revision !== revision || stat.generation !== generations[i]) {
          throw new Error('obsolete scan used the wrong revision or generation');
        }
        if (arm === 'cancel') {
          if (!stat.cancelled || stat.visited !== BLOCK_ROWS || stat.count !== 0 ||
              stat.digest !== null || oldOutcomes[i].ok) {
            throw new Error('atomic cancellation did not stop after one schema block: ' +
              JSON.stringify({ visited: stat.visited, cancelled: stat.cancelled,
                count: stat.count, outcomeOk: oldOutcomes[i].ok }));
          }
        } else {
          if (stat.cancelled || stat.visited !== ROWS ||
              stat.count !== expectedOld[i].count || stat.digest !== expectedOld[i].digest) {
            throw new Error('completed obsolete scan differs from independent JSON oracle');
          }
          if (arm === 'poll') {
            if (!oldOutcomes[i].ok || oldOutcomes[i].value.digest !== expectedOld[i].digest) {
              throw new Error('poll-only result was not delivered correctly');
            }
          } else if (oldOutcomes[i].ok ||
              oldOutcomes[i].message !== 'superseded by newer viewport') {
            throw new Error('drain control did not preserve caller cancellation');
          }
        }

        const final = finalRecords[i].value;
        if (final.cancelled || final.visited !== ROWS ||
            final.revision !== nextRevision || final.generation !== generations[i] ||
            final.count !== expectedFinal[i].count || final.digest !== expectedFinal[i].digest) {
          throw new Error('newest viewport result differs from independent JSON oracle');
        }
      }

      const verifiedRoots = await Promise.all(executors.map(executor =>
        executor.run.verify({ rows: ROWS, revision: nextRevision })));
      for (const value of verifiedRoots) {
        if (value.rows !== ROWS || value.revision !== nextRevision ||
            value.initialDigest !== initialDigest || value.currentDigest !== nextDigest) {
          throw new Error('retained initial/current schema roots differ from JSON oracle');
        }
      }

      const finalTimes = finalRecords.map(record => record.at);
      const installTimes = installResults.map(record => record.at);
      const settledMs = Math.max(...finalTimes, ...oldSettledAt, ...installTimes) - requestStart;
      samples.push({
        oldStartMs: Math.max(...startedAt) - burstStart,
        oldFirstBlockMs: Math.max(...progressAt) - burstStart,
        firstUsefulMs: Math.min(...finalTimes) - requestStart,
        allUsefulMs: Math.max(...finalTimes) - requestStart,
        installMs: Math.max(...installTimes) - requestStart,
        settlementMs: settledMs,
        cancelToSettledMs: abortAt === null ? null : Math.max(...oldSettledAt) - abortAt,
        ownerEditMs,
        oldServiceMs: median(oldStats.map(item => item.scanMs)),
        oldHashMs: median(oldStats.map(item => item.hashMs)),
        finalServiceMs: median(finalRecords.map(item => item.value.scanMs)),
        finalHashMs: median(finalRecords.map(item => item.value.hashMs)),
        obsoleteRowsVisited: oldStats.reduce((sum, item) => sum + item.visited, 0),
        finalRowsVisited: finalRecords.reduce((sum, item) => sum + item.value.visited, 0),
        totalRowsVisited: oldStats.reduce((sum, item) => sum + item.visited, 0) +
          finalRecords.reduce((sum, item) => sum + item.value.visited, 0),
        cancelledReaders: oldStats.filter(item => item.cancelled).length,
        completedObsoleteReaders: oldStats.filter(item => !item.cancelled).length,
        finalResults: finalRecords.length,
        retainedRootChecks: verifiedRoots.length * 2,
        arenaUsedBytes: nextPayload.memory.used,
      });

      owner = nextOwner;
      rows = nextRows;
      revision = nextRevision;
    }

    return { arm, round, ownerBuildMs, workerStartMs, initialQueryMs, firstActionableMs,
      retainedRootChecks: readers * 2, bursts: samples };
  } finally {
    for (const executor of executors) executor.dispose();
    for (const state of states) {
      try { state.dispose?.(); } catch {}
    }
  }
}

export async function run(readers, rounds = 6, bursts = 4) {
  if (!crossOriginIsolated || typeof SharedArrayBuffer !== 'function') {
    throw new Error('schema task cancellation proof requires cross-origin isolation');
  }
  if (readers !== 4 && readers !== 8) throw new RangeError('expected four or eight DedicatedWorkers');
  if (!Number.isInteger(rounds) || rounds < 4 || rounds > 8) throw new RangeError('rounds must be 4..8');
  if (!Number.isInteger(bursts) || bursts < 3 || bursts > 8) throw new RangeError('bursts must be 3..8');

  configureMemory({ maximumBytes: 512 * 1024 * 1024 });
  const appStart = performance.now();
  const fixtureLoadStart = performance.now();
  const [jsonResponse, binaryResponse] = await Promise.all([
    fetch('/road-fixture.json'),
    fetch('/road-fixture.bin'),
  ]);
  if (!jsonResponse.ok || !binaryResponse.ok) throw new Error('pinned road fixture unavailable');
  const fixtureRows = await jsonResponse.json();
  if (!Array.isArray(fixtureRows) || fixtureRows.length !== ROWS) throw new Error('road JSON row count');
  const binary = await binaryResponse.arrayBuffer();
  const decodeStart = performance.now();
  const packed = decodeRoads(binary, ROWS);
  const decodeMs = performance.now() - decodeStart;
  const fixtureLoadMs = performance.now() - fixtureLoadStart;
  const anchors = [0, 1, 2, 3].map(kind => {
    const row = fixtureRows.find(value => value.kind === kind && value.active);
    if (!row) throw new Error('missing active road kind ' + kind);
    return row;
  });
  const results = [];
  const armOrders = [];
  for (let round = -1; round < rounds; round++) {
    const offset = (round + 1) % ARMS.length;
    let order = ARMS.slice(offset).concat(ARMS.slice(0, offset));
    if (round >= 0 && round % 2 === 1) order = order.reverse();
    armOrders.push({ round, order });
    for (const arm of order) {
      const result = await runArm(readers, fixtureRows, packed.columns, anchors, arm,
        round, round < 0 ? 1 : bursts);
      if (round >= 0) results.push(result);
    }
  }
  return {
    rows: ROWS,
    readers,
    blockRows: BLOCK_ROWS,
    measuredRounds: rounds,
    burstsPerRound: bursts,
    initialLoadMs: performance.now() - appStart,
    fixtureLoadMs,
    decodeMs,
    armOrders,
    results,
    verified: results.length === rounds * ARMS.length,
  };
}
