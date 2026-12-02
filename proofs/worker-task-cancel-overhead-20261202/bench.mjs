import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { performance } from 'node:perf_hooks';
import { SharedMap } from '../../dist/shared.js';
import { createSharedState, connect } from '../../dist/worker.js';

const ENTRY = new URL('../../dist/worker.js', import.meta.url).href;
const PING_SAMPLES = 200;
const SCAN_SAMPLES = 24;
const SCAN_LIMIT = 200_000;
const CANCEL_LIMIT = 2_000_000;
const CANCEL_WORKERS = 4;
const CANCEL_TIMEOUT_MS = 1_000;
const ROUNDS = 6;

function workerSource() {
  return [
    'const { parentPort } = require("node:worker_threads");',
    'import(' + JSON.stringify(ENTRY) + ').then(({ serve, defineTasks }) => {',
    '  let last = { iterations: 0, cancelled: false };',
    '  const tasks = defineTasks()({',
    '    ping({ state }) { return state.map.get("lane"); },',
    '    scan({ signal, isCancelled }, input) {',
    '      const cancelled = () => isCancelled?.() ?? signal.aborted;',
    '      let iterations = 0;',
    '      while (iterations < input.limit && !cancelled()) {',
    '        iterations++;',
    '        if (input.gate && iterations === 1) {',
    '          parentPort.postMessage({ kind: "started", id: input.id });',
    '          Atomics.wait(new Int32Array(input.gate), 0, 0);',
    '        }',
    '      }',
    '      last = { iterations, cancelled: cancelled() };',
    '      return last;',
    '    },',
    '    scanBlocks({ signal, isCancelled }, input) {',
    '      const cancelled = () => isCancelled?.() ?? signal.aborted;',
    '      if (!Number.isSafeInteger(input.blockSize) || input.blockSize < 1) {',
    '        throw new RangeError("blockSize must be a positive integer");',
    '      }',
    '      let iterations = 0;',
    '      while (iterations < input.limit) {',
    '        if (cancelled()) break;',
    '        const end = Math.min(input.limit, iterations + input.blockSize);',
    '        while (iterations < end) iterations++;',
    '      }',
    '      last = { iterations, cancelled: cancelled() };',
    '      return last;',
    '    },'
    '      const cancelled = () => isCancelled?.() ?? signal.aborted;',
    '      let iterations = 0;',
    '      while (iterations < input.limit && !cancelled()) {',
    '        iterations++;',
    '        if (input.gate && iterations === 1) {',
    '          parentPort.postMessage({ kind: "started", id: input.id });',
    '          Atomics.wait(new Int32Array(input.gate), 0, 0);',
    '        }',
    '      }',
    '      last = { iterations, cancelled: cancelled() };',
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
  if (mode === 'signalTimeout') {
    return { signal: new AbortController().signal, timeoutMs: 60_000 };
  }
  throw new Error('Unknown mode: ' + mode);
}

function median(values) {
  assert.ok(values.length > 0, 'cannot calculate median of an empty sample');
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function p95(values) {
  assert.ok(values.length > 0, 'cannot calculate p95 of an empty sample');
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * 0.95) - 1];
}

function summarize(values) {
  return { medianMs: median(values), p95Ms: p95(values), samples: values.length };
}

async function runLatencyMode(state, mode) {
  const worker = makeWorker();
  let executor;
  try {
    const connectStart = performance.now();
    executor = await connect(worker, { state, memory: 'share' });
    const connectMs = performance.now() - connectStart;

    const firstStart = performance.now();
    const first = await executor.run.ping(undefined, optionsFor(mode));
    const firstReplyMs = performance.now() - firstStart;
    assert.equal(first, 1);

    const pingMs = [];
    for (let i = 0; i < PING_SAMPLES; i++) {
      const start = performance.now();
      const result = await executor.run.ping(undefined, optionsFor(mode));
      pingMs.push(performance.now() - start);
      assert.equal(result, 1);
    }

    const scanMs = [];
    const scan256Ms = [];
    const scan1024Ms = [];
    for (let i = 0; i < SCAN_SAMPLES; i++) {
      const start = performance.now();
      const result = await executor.run.scan({ limit: SCAN_LIMIT }, optionsFor(mode));
      scanMs.push(performance.now() - start);
      assert.deepEqual(result, { iterations: SCAN_LIMIT, cancelled: false });
    }

    for (const [blockSize, samples] of [[256, scan256Ms], [1024, scan1024Ms]]) {
      for (let i = 0; i < SCAN_SAMPLES; i++) {
        const start = performance.now();
        const result = await executor.run.scanBlocks({ limit: SCAN_LIMIT, blockSize }, optionsFor(mode));
        samples.push(performance.now() - start);
        assert.deepEqual(result, { iterations: SCAN_LIMIT, cancelled: false });
      }
    }

    return {
      connectMs,
      firstReplyMs,
      coldFirstMs: connectMs + firstReplyMs,
      ping: summarize(pingMs),
      scan: summarize(scanMs),
      scan256: summarize(scan256Ms),
      scan1024: summarize(scan1024Ms),
    };
  } finally {
    executor?.dispose();
    await worker.terminate();
  }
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
        reject(new Error('worker did not start cancellation case ' + id));
      }, 10_000);
      waiters.set(id, () => {
        clearTimeout(timer);
        resolve();
      });
    });
  };
}

async function runCancellationBurst(state, arm, round) {
  const workers = [];
  const executors = [];
  const inboxes = [];
  try {
    for (let i = 0; i < CANCEL_WORKERS; i++) {
      const worker = makeWorker();
      workers.push(worker);
      inboxes.push(startInbox(worker));
      executors.push(await connect(worker, { state, memory: 'share' }));
    }

    const samples = { signal: [], timeout: [] };
    for (let batch = 0; batch < 4; batch++) {
      const mode = batch % 2 === 0 ? 'signal' : 'timeout';
      const idPrefix = String(round) + '-' + String(batch) + '-';
      const gates = Array.from({ length: CANCEL_WORKERS }, () => new SharedArrayBuffer(4));
      const controllers = Array.from({ length: CANCEL_WORKERS }, () => new AbortController());
      const ids = Array.from({ length: CANCEL_WORKERS }, (_, i) => idPrefix + String(i));
      const started = ids.map((id, i) => inboxes[i](id));
      const pending = executors.map((executor, i) => executor.run.scan(
        { id: ids[i], gate: gates[i], limit: CANCEL_LIMIT },
        mode === 'signal'
          ? { signal: controllers[i].signal }
          : { timeoutMs: CANCEL_TIMEOUT_MS },
      ));
      for (const call of pending) {
        assert.equal(typeof call.settled?.then, 'function', 'remote task must expose actual settlement');
      }
      await Promise.all(started);

      const cancelAt = new Array(CANCEL_WORKERS);
      if (mode === 'signal') {
        const at = performance.now();
        controllers.forEach(controller => controller.abort(new Error('cancel burst')));
        cancelAt.fill(at);
        await Promise.all(pending.map(call => assert.rejects(call, /cancel burst/)));
      } else {
        await Promise.all(pending.map(async (call, i) => {
          await assert.rejects(call, /timed out/);
          cancelAt[i] = performance.now();
        }));
      }

      for (const gate of gates) {
        const view = new Int32Array(gate);
        Atomics.store(view, 0, 1);
        Atomics.notify(view, 0);
      }

      const settleMs = await Promise.all(pending.map(async (call, i) => {
        await call.settled;
        return performance.now() - cancelAt[i];
      }));
      const stats = await Promise.all(executors.map(executor => executor.run.stats()));
      for (let i = 0; i < CANCEL_WORKERS; i++) {
        const interrupted = arm === 'candidate';
        assert.equal(stats[i].cancelled, interrupted, mode + ' cancellation state for worker ' + i);
        assert.equal(stats[i].iterations, interrupted ? 1 : CANCEL_LIMIT,
          mode + ' iteration count for worker ' + i);
        samples[mode].push({
          settleMs: settleMs[i],
          iterations: stats[i].iterations,
          cancelled: stats[i].cancelled,
          timeoutMs: mode === 'timeout' ? CANCEL_TIMEOUT_MS : null,
        });
      }
    }
    assert.equal(samples.signal.length, 8);
    assert.equal(samples.timeout.length, 8);
    return samples;
  } finally {
    for (let i = 0; i < executors.length; i++) executors[i].dispose();
    await Promise.all(workers.map(worker => worker.terminate()));
  }
}

async function runTrial() {
  const arm = process.env.BENCH_ARM;
  const round = Number(process.env.BENCH_ROUND);
  const replica = Number(process.env.BENCH_REPLICA);
  assert.ok(arm === 'baseline' || arm === 'candidate');
  assert.ok(Number.isInteger(round) && round >= 0 && round < ROUNDS);
  assert.ok(replica === 0 || replica === 1);

  const state = createSharedState({
    map: new SharedMap('number').set('lane', 1),
  });
  try {
    const modes = {};
    for (const mode of ['none', 'signal', 'timeout', 'signalTimeout']) {
      modes[mode] = await runLatencyMode(state, mode);
    }
    const cancellation = await runCancellationBurst(state, arm, round);
    const record = {
      schemaVersion: 1,
      arm,
      round,
      replica,
      commit: process.env.BENCH_COMMIT ?? 'unknown',
      runtime: process.version,
      platform: process.platform,
      arch: process.arch,
      modes,
      cancellation,
    };
    console.log(JSON.stringify(record));
  } finally {
    state.dispose();
  }
}

function metricValue(record, key) {
  if (key.startsWith('cancel.')) {
    const [, mode, metric] = key.split('.');
    const values = record.cancellation[mode].map(sample => sample.settleMs);
    return metric === 'medianMs' ? median(values) : p95(values);
  }
  const [mode, metric, field] = key.split('.');
  if (metric === 'coldFirstMs') return record.modes[mode].coldFirstMs;
  if (metric === 'connectMs') return record.modes[mode].connectMs;
  if (metric === 'firstReplyMs') return record.modes[mode].firstReplyMs;
  return record.modes[mode][metric][field];
}

function pairedSummary(records, key) {
  const byKey = new Map(records.map(record => [
    record.arm + ':' + record.round + ':' + record.replica,
    record,
  ]));
  const baseline = [], candidate = [], ratios = [], baselineAA = [], candidateAA = [];
  for (let round = 0; round < ROUNDS; round++) {
    for (let replica = 0; replica < 2; replica++) {
      const b = byKey.get('baseline:' + round + ':' + replica);
      const c = byKey.get('candidate:' + round + ':' + replica);
      assert.ok(b && c, 'missing paired record for round ' + round + ' replica ' + replica);
      const bValue = metricValue(b, key);
      const cValue = metricValue(c, key);
      baseline.push(bValue);
      candidate.push(cValue);
      ratios.push(cValue / Math.max(Number.EPSILON, bValue));
    }
    const b0 = byKey.get('baseline:' + round + ':0');
    const b1 = byKey.get('baseline:' + round + ':1');
    const c0 = byKey.get('candidate:' + round + ':0');
    const c1 = byKey.get('candidate:' + round + ':1');
    baselineAA.push(metricValue(b1, key) / Math.max(Number.EPSILON, metricValue(b0, key)));
    candidateAA.push(metricValue(c1, key) / Math.max(Number.EPSILON, metricValue(c0, key)));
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

function analyze(path, outputPath) {
  const records = readFileSync(path, 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
  assert.equal(records.length, ROUNDS * 4, 'expected six rounds with two replicas for both arms');
  for (const record of records) {
    assert.equal(record.schemaVersion, 1);
    for (const mode of ['none', 'signal', 'timeout', 'signalTimeout']) {
      assert.equal(record.modes[mode].ping.samples, PING_SAMPLES);
      assert.equal(record.modes[mode].scan.samples, SCAN_SAMPLES);
    }
    for (const mode of ['signal', 'timeout']) {
      assert.equal(record.cancellation[mode].length, 8);
      for (const sample of record.cancellation[mode]) {
        const interrupted = record.arm === 'candidate';
        assert.equal(sample.cancelled, interrupted);
        assert.equal(sample.iterations, interrupted ? 1 : CANCEL_LIMIT);
      }
    }
  }

  const keys = [];
  for (const mode of ['none', 'signal', 'timeout', 'signalTimeout']) {
    keys.push(
      mode + '.coldFirstMs',
      mode + '.connectMs',
      mode + '.firstReplyMs',
      mode + '.ping.medianMs',
      mode + '.ping.p95Ms',
      mode + '.scan.medianMs',
      mode + '.scan.p95Ms',
      mode + '.scan256.medianMs',
      mode + '.scan256.p95Ms',
      mode + '.scan1024.medianMs',
      mode + '.scan1024.p95Ms',
    );
  }
  keys.push('cancel.signal.medianMs', 'cancel.signal.p95Ms', 'cancel.timeout.medianMs', 'cancel.timeout.p95Ms');
  const summary = {
    baselineCommit: '84ad23a76ee197f45cbc7316017f28b5bbe93d6c',
    candidateRuntimeCommit: '2112db30dedda5741d68f8cb8d1f2f0050ba79bc',
    records: records.length,
    samplesPerArm: records.length / 2,
    metrics: keys.map(key => pairedSummary(records, key)),
    cancellationCounts: {
      baseline: {
        signalInterrupted: records.filter(r => r.arm === 'baseline').flatMap(r => r.cancellation.signal).filter(s => s.cancelled).length,
        timeoutInterrupted: records.filter(r => r.arm === 'baseline').flatMap(r => r.cancellation.timeout).filter(s => s.cancelled).length,
      },
      candidate: {
        signalInterrupted: records.filter(r => r.arm === 'candidate').flatMap(r => r.cancellation.signal).filter(s => s.cancelled).length,
        timeoutInterrupted: records.filter(r => r.arm === 'candidate').flatMap(r => r.cancellation.timeout).filter(s => s.cancelled).length,
      },
    },
  };
  if (outputPath) writeFileSync(outputPath, JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify(summary, null, 2));
}

if (process.argv[2] === '--analyze') analyze(process.argv[3], process.argv[4]);
else await runTrial();
