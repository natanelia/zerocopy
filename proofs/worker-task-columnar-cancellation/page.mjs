import { SharedList } from '../../dist/shared.js';
import { createSharedState, spawn } from '../../dist/worker.js';

const CHANNEL = 'columnar-task-cancel-proof';
const ROWS = 100000;
const BLOCK_ROWS = 256;
const BURSTS = 12;
const ROUNDS = 6;
const ARMS = ['drain', 'drain-aa', 'poll', 'cancel'];

function hashIds(ids) {
  let hash = 2166136261;
  for (const id of ids) hash = Math.imul(hash ^ id, 16777619) >>> 0;
  return hash;
}

function equalIds(actual, expected, label) {
  if (!Array.isArray(actual) || actual.length !== expected.length) {
    throw new Error(label + ': result length mismatch');
  }
  for (let i = 0; i < expected.length; i++) {
    if (actual[i] !== expected[i]) throw new Error(label + ': mismatch at index ' + i);
  }
}

function makeData() {
  const left = new Float64Array(ROWS);
  const bottom = new Float64Array(ROWS);
  const right = new Float64Array(ROWS);
  const top = new Float64Array(ROWS);
  const kind = new Float64Array(ROWS);
  const active = new Float64Array(ROWS);
  const start = new Float64Array(ROWS);
  const count = new Float64Array(ROWS);
  const xy = new Float64Array(ROWS * 2);
  const full = Array.from({ length: 4 }, () => []);
  const viewport = Array.from({ length: 4 }, () => []);

  for (let i = 0; i < ROWS; i++) {
    const x = i % 1000;
    const y = Math.floor(i / 1000);
    const rowKind = i % 4;
    const isActive = i % 17 === 0 ? 0 : 1;
    left[i] = x;
    bottom[i] = y;
    right[i] = x + 4;
    top[i] = y + 1;
    kind[i] = rowKind;
    active[i] = isActive;
    start[i] = i * 2;
    count[i] = 2;
    xy[i * 2] = x + 1;
    xy[i * 2 + 1] = y + 0.5;

    if (isActive) {
      full[rowKind].push(i);
      if (x <= 250) viewport[rowKind].push(i);
    }
  }

  const state = createSharedState({
    left: new SharedList('number').pushMany(left),
    bottom: new SharedList('number').pushMany(bottom),
    right: new SharedList('number').pushMany(right),
    top: new SharedList('number').pushMany(top),
    kind: new SharedList('number').pushMany(kind),
    active: new SharedList('number').pushMany(active),
    start: new SharedList('number').pushMany(start),
    count: new SharedList('number').pushMany(count),
    xy: new SharedList('number').pushMany(xy),
    revision: new SharedList('number').pushMany(Float64Array.of(0)),
  });

  return { state, expected: { full, viewport } };
}

function query(kind, viewport) {
  return viewport
    ? { kind, left: 0, bottom: 0, right: 250, top: 100 }
    : { kind, left: 0, bottom: 0, right: 1004, top: 100 };
}

function waitStarted(worker, id) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      worker.removeEventListener('message', receive);
      reject(new Error('worker did not start scan ' + id));
    }, 10000);
    function receive(event) {
      if (event.data?.kind !== 'scan-started' || event.data.id !== id) return;
      clearTimeout(timer);
      worker.removeEventListener('message', receive);
      resolve(performance.now());
    }
    worker.addEventListener('message', receive);
  });
}

function waitProgress(worker, id) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      worker.removeEventListener('message', receive);
      reject(new Error('worker did not reach scan barrier ' + id));
    }, 10000);
    function receive(event) {
      if (event.data?.kind !== 'scan-progress' || event.data.id !== id) return;
      clearTimeout(timer);
      worker.removeEventListener('message', receive);
      resolve(performance.now());
    }
    worker.addEventListener('message', receive);
  });
}

function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

async function runArm(state, expected, readers, arm, round, bursts, version) {
  const workers = Array.from({ length: readers }, () =>
    new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' }));
  const setupStart = performance.now();
  let executors;
  try {
    executors = await Promise.all(workers.map(worker =>
      spawn(() => worker, { state, channel: CHANNEL, memory: 'share' })));
    const setupMs = performance.now() - setupStart;
    const samples = [];

    for (let burst = 0; burst < bursts; burst++) {
      const burstStart = performance.now();
      const oldRevision = ++version.value;
      state.update('revision', current => current.set(0, oldRevision));

      const controllers = workers.map(() => new AbortController());
      const gates = workers.map(() => new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT)));
      const oldIds = workers.map((_, i) => arm + '-' + round + '-' + burst + '-' + i + '-old');
      const oldKinds = workers.map((_, i) => (i + 1) % 4);
      const oldStarted = workers.map((worker, i) => waitStarted(worker, oldIds[i]));
      const oldProgress = workers.map((worker, i) => waitProgress(worker, oldIds[i]));
      const taskName = arm === 'poll' ? 'scanPoll' : arm === 'cancel' ? 'scanCooperative' : 'scanDrain';
      const oldCalls = executors.map((executor, i) => {
        const promise = executor.run[taskName]({
          id: oldIds[i],
          revision: oldRevision,
          generation: (round + 1) * 1000 + burst,
          ...query(oldKinds[i], false),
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
      await Promise.all(oldProgress);
      const abortAt = performance.now();
      if (arm !== 'poll') {
        for (const controller of controllers) {
          controller.abort(new Error('superseded by newer viewport'));
        }
      }
      // Every worker is paused after exactly one block. Set cancellation flags
      // before releasing any worker, so all readers observe the same boundary.
      for (const gate of gates) {
        Atomics.store(gate, 0, 1);
        Atomics.notify(gate, 0);
      }

      const newRevision = ++version.value;
      state.update('revision', current => current.set(0, newRevision));
      const finalIds = workers.map((_, i) => arm + '-' + round + '-' + burst + '-' + i + '-new');
      const finalKinds = workers.map((_, i) => i % 4);
      const finalPromises = executors.map((executor, i) =>
        executor.run.scanFinal({
          id: finalIds[i],
          revision: newRevision,
          generation: (round + 1) * 1000 + burst,
          ...query(finalKinds[i], true),
        }).then(value => ({ value, at: performance.now() })));
      const finalRecords = await Promise.all(finalPromises);
      const oldSettledAt = await Promise.all(oldCalls.map(item => item.settled));
      const oldOutcomes = await Promise.all(oldCalls.map(item => item.outcome));
      const oldStats = await Promise.all(executors.map((executor, i) =>
        executor.run.stats({ id: oldIds[i] })));

      for (let i = 0; i < readers; i++) {
        const stat = oldStats[i];
        if (stat.revision !== oldRevision || stat.generation !== (round + 1) * 1000 + burst) {
          throw new Error('obsolete task used the wrong revision or generation');
        }
        if (arm === 'cancel') {
          if (!stat.cancelled || stat.visited !== BLOCK_ROWS || stat.ids !== undefined || oldOutcomes[i].ok) {
            throw new Error('cooperative cancellation did not stop after the first bounded block: ' +
              JSON.stringify({ visited: stat.visited, cancelled: stat.cancelled, returnedIds: stat.ids !== undefined, outcomeOk: oldOutcomes[i].ok }));
          }
        } else {
          if (stat.cancelled || stat.visited !== ROWS || stat.count !== expected.full[oldKinds[i]].length) {
            throw new Error('control scan did not complete its full result');
          }
          if (stat.digest !== hashIds(expected.full[oldKinds[i]])) {
            throw new Error('control scan digest mismatch');
          }
          equalIds(stat.ids, expected.full[oldKinds[i]], 'obsolete control output');
          if (arm === 'poll') {
            if (!oldOutcomes[i].ok) throw new Error('poll-only task unexpectedly rejected');
            equalIds(oldOutcomes[i].value.ids, expected.full[oldKinds[i]], 'poll-only returned output');
          } else if (oldOutcomes[i].ok || oldOutcomes[i].message !== 'superseded by newer viewport') {
            throw new Error('drain task did not preserve caller cancellation');
          }
        }

        const final = finalRecords[i].value;
        if (final.cancelled || final.visited !== ROWS ||
            final.revision !== newRevision || final.generation !== (round + 1) * 1000 + burst) {
          throw new Error('newest query did not complete on its requested revision');
        }
        equalIds(final.ids, expected.viewport[finalKinds[i]], 'newest viewport output');
      }

      const finalTimes = finalRecords.map(record => record.at);
      const settledMs = Math.max(...finalTimes, ...oldSettledAt) - burstStart;
      samples.push({
        oldStartMs: Math.max(...startedAt) - burstStart,
        firstUsefulMs: Math.min(...finalTimes) - burstStart,
        allUsefulMs: Math.max(...finalTimes) - burstStart,
        settlementMs: settledMs,
        cancelToSettledMs: arm === 'poll' ? null : Math.max(...oldSettledAt) - abortAt,
        oldServiceMs: median(oldStats.map(item => item.serviceMs)),
        finalServiceMs: median(finalRecords.map(item => item.value.serviceMs)),
        obsoleteRowsVisited: oldStats.reduce((sum, item) => sum + item.visited, 0),
        finalRowsVisited: finalRecords.reduce((sum, item) => sum + item.value.visited, 0),
        totalRowsVisited: oldStats.reduce((sum, item) => sum + item.visited, 0) +
          finalRecords.reduce((sum, item) => sum + item.value.visited, 0),
        cancelledReaders: oldStats.filter(item => item.cancelled).length,
        completedObsoleteReaders: oldStats.filter(item => !item.cancelled).length,
        finalResults: finalRecords.length,
        verifiedOutputs: readers + (arm === 'poll' ? readers : 0),
      });
    }

    return { arm, round, setupMs, bursts: samples };
  } finally {
    for (const executor of executors || []) executor.dispose();
    await Promise.all(workers.map(worker => worker.terminate()));
  }
}

export async function run(readers, rounds = ROUNDS) {
  if (!crossOriginIsolated || typeof SharedArrayBuffer !== 'function') {
    throw new Error('columnar worker proof requires cross-origin isolation');
  }
  if (readers !== 4 && readers !== 8) throw new RangeError('expected four or eight DedicatedWorkers');

  const built = makeData();
  const version = { value: 0 };
  const results = [];
  const armOrders = [];

  let failure = null;
  try {
    for (let round = -1; round < rounds; round++) {
      const offset = (round + 1) % ARMS.length;
      let order = ARMS.slice(offset).concat(ARMS.slice(0, offset));
      if (round % 2 === 1) order = order.reverse();
      armOrders.push({ round, order });
      const bursts = round < 0 ? 2 : BURSTS;
      for (const arm of order) {
        try {
          const result = await runArm(built.state, built.expected, readers, arm, round, bursts, version);
          if (round >= 0) results.push(result);
        } catch (error) {
          failure = { round, arm, message: String(error), stack: error?.stack ?? null };
          break;
        }
      }
      if (failure) break;
    }
  } finally {
    built.state.dispose();
  }
  return {
    rows: ROWS,
    readers,
    blockRows: BLOCK_ROWS,
    warmupBurstsPerArm: 2,
    measuredRounds: rounds,
    burstsPerRound: BURSTS,
    armOrders,
    results,
    failure,
    verified: failure === null && results.length === rounds * ARMS.length,
  };
}
