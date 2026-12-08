import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { performance } from 'node:perf_hooks';
import { SharedList } from '../../dist/shared.js';
import { createSharedState, connect } from '../../dist/worker.js';

const ENTRY = new URL('../../dist/worker.js', import.meta.url).href;
const ROWS = 100_000;
const WORKERS = 4;
const SCAN_REPS = 8;
const ROUNDS = 6;
const REPLICAS = 2;
const BLOCK_ROWS = [256, 1024];
const MODES = ['none', 'signal', 'timeout', 'both'];
const CANCEL_TIMEOUT_MS = 1_000;

function median(values) {
  assert.ok(values.length, 'cannot calculate median of empty samples');
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function p95(values) {
  assert.ok(values.length, 'cannot calculate p95 of empty samples');
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * 0.95) - 1];
}

function summarize(values) {
  return { medianMs: median(values), p95Ms: p95(values), samples: values.length };
}

function makeValues() {
  const values = new Float64Array(ROWS);
  for (let i = 0; i < ROWS; i++) values[i] = ((i * 31) % 997) + 0.125;
  return values;
}

function sumRange(values, start, end) {
  let sum = 0;
  for (let i = start; i < end; i++) sum += values[i];
  return sum;
}

function partitions() {
  return Array.from({ length: WORKERS }, (_, i) => ({
    start: Math.floor(ROWS * i / WORKERS),
    end: Math.floor(ROWS * (i + 1) / WORKERS),
  }));
}

function workerSource() {
  return [
    'const { parentPort } = require("node:worker_threads");',
    'import(' + JSON.stringify(ENTRY) + ').then(({ serve, defineTasks }) => {',
    '  let last = { sum: 0, count: 0, cancelled: false };',
    '  const tasks = defineTasks()({',
    '    scan({ state, signal, isCancelled }, input) {',
    '      const cancelled = () => isCancelled?.() ?? signal.aborted;',
    '      let sum = 0, count = 0;',
    '      for (let first = input.start; first < input.end; first += input.pollRows) {',
    '        if (cancelled()) { last = { sum, count, cancelled: true }; return last; }',
    '        const end = Math.min(input.end, first + input.pollRows);',
    '        for (let i = first; i < end; i++) { sum += state.values.get(i); count++; }',
    '        if (input.gate && count >= input.pollRows) {',
    '          parentPort.postMessage({ kind: "started", id: input.id, count });',
    '          Atomics.wait(new Int32Array(input.gate), 0, 0);',
    '        }',
    '      }',
    '      last = { sum, count, cancelled: false };',
    '      return last;',
    '    },',
    '    stats() { return last; },',
    '  });',
    '  return serve(tasks, { endpoint: parentPort });',
    '}).catch(error => { throw error; });',
  ].join('\n');
}

function makeWorker() {
  return new Worker(workerSource(), { eval: true });
}

function optionsFor(mode) {
  if (mode === 'none') return undefined;
  if (mode === 'signal') return { signal: new AbortController().signal };
  if (mode === 'timeout') return { timeoutMs: 60_000 };
  if (mode === 'both') return { signal: new AbortController().signal, timeoutMs: 60_000 };
  throw new Error('Unknown mode: ' + mode);
}

function startInbox(worker) {
  const waiters = new Map();
  const seen = new Set();
  worker.on('message', message => {
    if (message?.kind !== 'started') return;
    const resolve = waiters.get(message.id);
    if (resolve) {
      waiters.delete(message.id);
      resolve();
    } else {
      seen.add(message.id);
    }
  });
  return id => {
    if (seen.delete(id)) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiters.delete(id);
        reject(new Error('worker did not reach its first block: ' + id));
      }, 10_000);
      waiters.set(id, () => {
        clearTimeout(timer);
        resolve();
      });
    });
  };
}

function assertScan(result, values, range, where) {
  assert.deepEqual(result, {
    sum: sumRange(values, range.start, range.end),
    count: range.end - range.start,
    cancelled: false,
  }, where);
}

async function runMode(executors, inputs, values, mode) {
  const groupWallMs = [];
  const workerLatencyMs = [];
  for (let sample = 0; sample < SCAN_REPS; sample++) {
    const groupStart = performance.now();
    const results = await Promise.all(executors.map(async (executor, index) => {
      const start = performance.now();
      const result = await executor.run.scan(inputs[index], optionsFor(mode));
      return { result, elapsedMs: performance.now() - start };
    }));
    groupWallMs.push(performance.now() - groupStart);
    for (let i = 0; i < WORKERS; i++) {
      assertScan(results[i].result, values, inputs[i], mode + ' worker ' + i);
      workerLatencyMs.push(results[i].elapsedMs);
    }
  }
  return {
    groupWallMs,
    workerLatencyMs,
    group: summarize(groupWallMs),
    worker: summarize(workerLatencyMs),
  };
}

async function runCancellation(executors, inboxes, inputs, values, pollRows, mode, arm, round, replica) {
  const gates = Array.from({ length: WORKERS }, () => new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));
  const controllers = Array.from({ length: WORKERS }, () => new AbortController());
  const ids = Array.from({ length: WORKERS }, (_, i) => 'r' + round + '-p' + replica + '-b' + pollRows + '-' + mode + '-w' + i);
  const started = ids.map((id, i) => inboxes[i](id));
  const pending = executors.map((executor, i) => executor.run.scan({
    ...inputs[i],
    pollRows,
    gate: gates[i],
    id: ids[i],
  }, mode === 'signal' ? { signal: controllers[i].signal } : { timeoutMs: CANCEL_TIMEOUT_MS }));

  await Promise.all(started);
  const cancelledAt = new Array(WORKERS);
  if (mode === 'signal') {
    const at = performance.now();
    controllers.forEach(controller => controller.abort(new Error('cancel burst')));
    cancelledAt.fill(at);
    await Promise.all(pending.map(call => assert.rejects(call, /cancel burst/)));
  } else {
    await Promise.all(pending.map(async (call, i) => {
      await assert.rejects(call, /timed out/);
      cancelledAt[i] = performance.now();
    }));
  }

  for (const gate of gates) {
    const view = new Int32Array(gate);
    Atomics.store(view, 0, 1);
    Atomics.notify(view, 0);
  }

  const settleMs = await Promise.all(pending.map(async (call, i) => {
    assert.equal(typeof call.settled?.then, 'function', 'remote task must expose actual handler settlement');
    await call.settled;
    return performance.now() - cancelledAt[i];
  }));
  const stats = await Promise.all(executors.map(executor => executor.run.stats()));
  const interrupted = arm === 'candidate';
  for (let i = 0; i < WORKERS; i++) {
    const expectedCount = interrupted ? pollRows : inputs[i].end - inputs[i].start;
    const expectedEnd = inputs[i].start + expectedCount;
    assert.deepEqual(stats[i], {
      sum: sumRange(values, inputs[i].start, expectedEnd),
      count: expectedCount,
      cancelled: interrupted,
    }, mode + ' post-cancel worker ' + i);
  }
  return {
    settleMs,
    rowsVisited: stats.reduce((total, value) => total + value.count, 0),
    workerCounts: stats.map(value => value.count),
    verified: true,
  };
}

async function runBlock(state, values, pollRows, arm, round, replica) {
  const workers = Array.from({ length: WORKERS }, makeWorker);
  const inboxes = workers.map(startInbox);
  const executors = [];
  const ranges = partitions();
  const inputs = ranges.map(range => ({ ...range, pollRows }));
  try {
    const connectStart = performance.now();
    executors.push(...await Promise.all(workers.map(worker => connect(worker, { state, memory: 'share' }))));
    const connectMs = performance.now() - connectStart;

    const firstStart = performance.now();
    const firstResults = await Promise.all(executors.map((executor, i) =>
      executor.run.scan(inputs[i], undefined)));
    const firstUsefulMs = performance.now() - firstStart;
    for (let i = 0; i < WORKERS; i++) assertScan(firstResults[i], values, inputs[i], 'first useful result');

    const modeOrder = (round + replica) % 2 === 0 ? MODES : [...MODES].reverse();
    const modes = {};
    for (const mode of modeOrder) modes[mode] = await runMode(executors, inputs, values, mode);

    const cancelOrder = (round + replica) % 2 === 0 ? ['signal', 'timeout'] : ['timeout', 'signal'];
    const cancellation = {};
    for (const mode of cancelOrder) {
      cancellation[mode] = await runCancellation(
        executors, inboxes, inputs, values, pollRows, mode, arm, round, replica,
      );
    }
    return {
      pollRows,
      connectMs,
      firstUsefulMs,
      coldFirstMs: connectMs + firstUsefulMs,
      modes,
      cancellation,
    };
  } finally {
    for (const executor of executors) executor.dispose();
    await Promise.all(workers.map(worker => worker.terminate()));
  }
}

async function runTrial() {
  const arm = process.env.BENCH_ARM;
  const round = Number(process.env.BENCH_ROUND);
  const replica = Number(process.env.BENCH_REPLICA);
  assert.ok(arm === 'baseline' || arm === 'candidate');
  assert.ok(Number.isInteger(round) && round >= 0 && round < ROUNDS);
  assert.ok(Number.isInteger(replica) && replica >= 0 && replica < REPLICAS);

  const values = makeValues();
  const list = new SharedList('number').pushMany(values);
  const state = createSharedState({ values: list });
  try {
    const order = (round + replica) % 2 === 0 ? BLOCK_ROWS : [...BLOCK_ROWS].reverse();
    const blocks = [];
    for (const pollRows of order) {
      blocks.push(await runBlock(state, values, pollRows, arm, round, replica));
    }
    const record = {
      schemaVersion: 1,
      arm,
      round,
      replica,
      commit: process.env.BENCH_COMMIT ?? 'unknown',
      runtime: process.version,
      platform: process.platform,
      arch: process.arch,
      rows: ROWS,
      workers: WORKERS,
      scanReps: SCAN_REPS,
      verified: true,
      blocks,
    };
    console.log(JSON.stringify(record));
  } finally {
    state.dispose();
  }
}

function metricValue(record, pollRows, key) {
  const block = record.blocks.find(value => value.pollRows === pollRows);
  assert.ok(block, 'missing block size ' + pollRows);
  if (key === 'connectMs' || key === 'firstUsefulMs' || key === 'coldFirstMs') return block[key];
  const parts = key.split('.');
  if (parts[0] === 'mode') {
    const value = block.modes[parts[1]];
    if (parts[2] === 'groupMedianMs') return value.group.medianMs;
    if (parts[2] === 'groupP95Ms') return value.group.p95Ms;
    if (parts[2] === 'workerMedianMs') return value.worker.medianMs;
    if (parts[2] === 'workerP95Ms') return value.worker.p95Ms;
  }
  if (parts[0] === 'cancel') {
    const samples = block.cancellation[parts[1]].settleMs;
    return parts[2] === 'medianMs' ? median(samples) : p95(samples);
  }
  throw new Error('Unknown metric: ' + key);
}

function pairedSummary(records, pollRows, key) {
  const byKey = new Map(records.map(record => [
    record.arm + ':' + record.round + ':' + record.replica,
    record,
  ]));
  const baseline = [], candidate = [], ratios = [], baselineAA = [], candidateAA = [];
  for (let round = 0; round < ROUNDS; round++) {
    for (let replica = 0; replica < REPLICAS; replica++) {
      const b = byKey.get('baseline:' + round + ':' + replica);
      const c = byKey.get('candidate:' + round + ':' + replica);
      assert.ok(b && c, 'missing paired record for round ' + round + ' replica ' + replica);
      const bValue = metricValue(b, pollRows, key);
      const cValue = metricValue(c, pollRows, key);
      baseline.push(bValue);
      candidate.push(cValue);
      ratios.push(cValue / Math.max(Number.EPSILON, bValue));
    }
    const b0 = byKey.get('baseline:' + round + ':0');
    const b1 = byKey.get('baseline:' + round + ':1');
    const c0 = byKey.get('candidate:' + round + ':0');
    const c1 = byKey.get('candidate:' + round + ':1');
    baselineAA.push(metricValue(b1, pollRows, key) / Math.max(Number.EPSILON, metricValue(b0, pollRows, key)));
    candidateAA.push(metricValue(c1, pollRows, key) / Math.max(Number.EPSILON, metricValue(c0, pollRows, key)));
  }
  return {
    metric: key,
    baselineMedian: median(baseline),
    candidateMedian: median(candidate),
    pairedRatioMedian: median(ratios),
    pairedWins: ratios.filter(value => value < 1).length,
    pairs: ratios.length,
    baselineAARatioMedian: median(baselineAA),
    candidateAARatioMedian: median(candidateAA),
    pairedRatios: ratios,
  };
}

function pooledGroupP95(records, arm, pollRows, mode) {
  return p95(records.filter(record => record.arm === arm).flatMap(record =>
    record.blocks.find(block => block.pollRows === pollRows).modes[mode].groupWallMs));
}

function analyze(path, outputPath) {
  const records = readFileSync(path, 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
  assert.equal(records.length, ROUNDS * REPLICAS * 2, 'expected six rounds and two replicas for both arms');
  const keys = ['connectMs', 'firstUsefulMs', 'coldFirstMs'];
  for (const mode of MODES) {
    keys.push(
      'mode.' + mode + '.groupMedianMs',
      'mode.' + mode + '.groupP95Ms',
      'mode.' + mode + '.workerMedianMs',
      'mode.' + mode + '.workerP95Ms',
    );
  }
  keys.push('cancel.signal.medianMs', 'cancel.signal.p95Ms', 'cancel.timeout.medianMs', 'cancel.timeout.p95Ms');
  for (const record of records) {
    assert.ok(record.arm === 'baseline' || record.arm === 'candidate', 'unknown benchmark arm');
    const expectedCommit = record.arm === 'baseline'
      ? '8992df3af782c0ab3c5cd8925ba1e6b1dcef0aec'
      : '65eb4d892de6cbd1ccbb1d19c94a626efcc0552c';
    assert.equal(record.commit, expectedCommit, record.arm + ' commit provenance');
    assert.equal(record.schemaVersion, 1);
    assert.equal(record.rows, ROWS);
    assert.equal(record.workers, WORKERS);
    assert.equal(record.scanReps, SCAN_REPS);
    assert.equal(record.verified, true);
    assert.equal(record.blocks.length, BLOCK_ROWS.length);
    for (const pollRows of BLOCK_ROWS) {
      const block = record.blocks.find(value => value.pollRows === pollRows);
      assert.ok(block);
      for (const mode of MODES) {
        assert.equal(block.modes[mode].groupWallMs.length, SCAN_REPS);
        assert.equal(block.modes[mode].workerLatencyMs.length, SCAN_REPS * WORKERS);
      }
      for (const mode of ['signal', 'timeout']) {
        assert.equal(block.cancellation[mode].settleMs.length, WORKERS);
        assert.equal(block.cancellation[mode].verified, true);
      }
    }
  }

  const summary = {
    baselineCommit: '8992df3af782c0ab3c5cd8925ba1e6b1dcef0aec',
    candidateCommit: '65eb4d892de6cbd1ccbb1d19c94a626efcc0552c',
    records: records.length,
    samplesPerArm: records.length / 2,
    rows: ROWS,
    workers: WORKERS,
    scanRepsPerMode: SCAN_REPS,
    blocks: BLOCK_ROWS.map(pollRows => ({
      pollRows,
      metrics: keys.map(key => pairedSummary(records, pollRows, key)),
      pooledGroupP95Ms: Object.fromEntries(MODES.map(mode => [
        mode,
        {
          baseline: pooledGroupP95(records, 'baseline', pollRows, mode),
          candidate: pooledGroupP95(records, 'candidate', pollRows, mode),
          ratio: pooledGroupP95(records, 'candidate', pollRows, mode) /
            Math.max(Number.EPSILON, pooledGroupP95(records, 'baseline', pollRows, mode)),
        },
      ])),
      cancellationRowsVisited: Object.fromEntries(['signal', 'timeout'].map(mode => [
        mode,
        {
          baseline: median(records.filter(record => record.arm === 'baseline').flatMap(record =>
            record.blocks.find(block => block.pollRows === pollRows).cancellation[mode].workerCounts)),
          candidate: median(records.filter(record => record.arm === 'candidate').flatMap(record =>
            record.blocks.find(block => block.pollRows === pollRows).cancellation[mode].workerCounts)),
        },
      ])),
    })),
  };
  if (outputPath) writeFileSync(outputPath, JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify(summary, null, 2));
}

if (process.argv[2] === '--analyze') analyze(process.argv[3], process.argv[4]);
else await runTrial();
