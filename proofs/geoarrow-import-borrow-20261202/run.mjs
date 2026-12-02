import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { cpus } from 'node:os';
import { createHash } from 'node:crypto';
import { configureMemory, SharedList } from '../../dist/shared.js';
import { packLineStringsXY } from '../../dist/geoarrow.js';

const output = process.argv[2] ?? 'geoarrow-import-results.json';
const rowCount = 100000;
const inputPath = 'road-input/roads-100000.json';
let inputBytes = readFileSync(inputPath);
const inputByteLength = inputBytes.byteLength;
let rows = JSON.parse(inputBytes.toString('utf8'));
assert.equal(rows.length, rowCount, 'pinned road row count');

configureMemory({ maximumBytes: 512 * 1024 * 1024 });
const packStarted = performance.now();
const packed = packLineStringsXY((function* () {
  for (const row of rows) {
    if (!Array.isArray(row.xy) || row.xy.length < 4 || (row.xy.length & 1) !== 0) {
      throw new Error('invalid road geometry at row ' + row.id);
    }
    yield new SharedList('number').pushMany(row.xy);
  }
})());
const packMs = performance.now() - packStarted;
assert.equal(packed.offsets.length, rowCount + 1);
assert.equal(packed.validity, null, 'pinned road fixture has no null geometry rows');

let vertexCount = 0;
for (let row = 0; row < rowCount; row++) {
  const xy = rows[row].xy;
  assert.equal(packed.offsets[row], vertexCount);
  for (let i = 0; i < xy.length; i++) {
    if (packed.coordinates[vertexCount * 2 + i] !== xy[i]) {
      throw new Error('packed coordinate mismatch at row ' + row + ', coordinate ' + i);
    }
  }
  vertexCount += xy.length / 2;
  assert.equal(packed.offsets[row + 1], vertexCount);
}
assert.equal(packed.coordinates.length, vertexCount * 2);
rows = null;
inputBytes = null;
const hashView = view => createHash('sha256')
  .update(new Uint8Array(view.buffer, view.byteOffset, view.byteLength)).digest('hex');

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
function percentile(values, q) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)];
}
function waitFor(worker, expected) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      worker.off('message', onMessage);
      worker.off('error', onError);
    };
    const onMessage = message => {
      if (message.type === 'fatal') {
        cleanup();
        reject(new Error(message.message + '\n' + (message.stack ?? '')));
      } else if (message.type === expected) {
        cleanup();
        resolve(message);
      }
    };
    const onError = error => {
      cleanup();
      reject(error);
    };
    worker.on('message', onMessage);
    worker.on('error', onError);
  });
}
async function send(worker, message, expected) {
  const pending = waitFor(worker, expected);
  worker.postMessage(message);
  return pending;
}

async function runGroup(readerCount) {
  const workerData = {
    offsets: packed.offsets.buffer,
    coordinates: packed.coordinates.buffer,
    offsetLength: packed.offsets.length,
    coordinateLength: packed.coordinates.length,
  };
  const workers = [];
  const readyPromises = [];
  for (let index = 0; index < readerCount; index++) {
    const worker = new Worker(new URL('./worker.mjs', import.meta.url), { workerData });
    workers.push(worker);
    readyPromises.push(waitFor(worker, 'ready'));
  }
  const started = performance.now();
  try {
    const ready = await Promise.all(readyPromises);
    const startupWallMs = performance.now() - started;

    const coldFirst = await Promise.all(workers.map((worker, index) => {
      const arm = index % 2 === 0 ? 'baseline' : 'candidate';
      return send(worker, { type: 'run', arm, retain: false }, 'result');
    }));
    const coldSecond = await Promise.all(workers.map((worker, index) => {
      const arm = index % 2 === 0 ? 'candidate' : 'baseline';
      return send(worker, { type: 'run', arm, retain: false }, 'result');
    }));

    // Excluded warmups; the measured order alternates to control JIT and drift.
    await Promise.all(workers.map(worker => send(worker, {
      type: 'run', arm: 'baseline', retain: false,
    }, 'result')));
    await Promise.all(workers.map(worker => send(worker, {
      type: 'run', arm: 'candidate', retain: false,
    }, 'result')));

    const trials = [];
    const forward = ['baseline', 'baseline-aa', 'candidate', 'candidate-aa'];
    const reverse = ['candidate-aa', 'candidate', 'baseline-aa', 'baseline'];
    for (let round = 0; round < 20; round++) {
      for (const arm of (round % 2 === 0 ? forward : reverse)) {
        const groupStarted = performance.now();
        const results = await Promise.all(workers.map(worker => send(worker, {
          type: 'run', arm, retain: false,
        }, 'result')));
        trials.push({
          round,
          arm,
          groupWallMs: performance.now() - groupStarted,
          workerImportMs: results.map(result => result.importMs),
          copiedOffsetBytesPerWorker: results.map(result => result.copiedOffsetBytes),
        });
      }
    }

    // Retain one baseline and one candidate root per reader, then recheck both.
    await Promise.all(workers.map(worker => send(worker, {
      type: 'run', arm: 'baseline-retained', retain: true,
    }, 'result')));
    await Promise.all(workers.map(worker => send(worker, {
      type: 'run', arm: 'candidate-retained', retain: true,
    }, 'result')));
    const retained = await Promise.all(workers.map(worker =>
      send(worker, { type: 'verify' }, 'verified')));

    const byArm = arm => trials.filter(trial => trial.arm === arm);
    const samples = arm => byArm(arm).flatMap(trial => trial.workerImportMs);
    const groupSamples = arm => byArm(arm).map(trial => trial.groupWallMs);
    const paired = (left, right, selector) => {
      const ratios = [];
      for (let round = 0; round < 20; round++) {
        const a = byArm(left).find(item => item.round === round);
        const b = byArm(right).find(item => item.round === round);
        const av = selector(a), bv = selector(b);
        ratios.push(av / bv);
      }
      return { median: median(ratios), wins: ratios.filter(value => value < 1).length, ratios };
    };
    const metric = arm => ({
      workerImportMedianMs: median(samples(arm)),
      workerImportP95Ms: percentile(samples(arm), 0.95),
      groupWallMedianMs: median(groupSamples(arm)),
      groupWallP95Ms: percentile(groupSamples(arm), 0.95),
      samples: samples(arm).length,
    });
    const perRoundWorkerMedian = trial => median(trial.workerImportMs);
    const perRoundWall = trial => trial.groupWallMs;

    return {
      readerCount,
      startupWallMs,
      workerTableBuildMedianMs: median(ready.map(item => item.tableBuildMs)),
      coldFirstImportMedianMs: median(coldFirst.map(item => item.importMs)),
      coldSecondImportMedianMs: median(coldSecond.map(item => item.importMs)),
      metrics: {
        baseline: metric('baseline'),
        baselineAA: metric('baseline-aa'),
        candidate: metric('candidate'),
        candidateAA: metric('candidate-aa'),
      },
      pairedRatios: {
        candidateOverBaselineWorkerMedian: paired('candidate', 'baseline', perRoundWorkerMedian),
        baselineAAOverBaselineWorkerMedian: paired('baseline-aa', 'baseline', perRoundWorkerMedian),
        candidateAAOverCandidateWorkerMedian: paired('candidate-aa', 'candidate', perRoundWorkerMedian),
        candidateOverBaselineGroupWall: paired('candidate', 'baseline', perRoundWall),
      },
      retained: {
        rootsPerReader: retained.map(item => item.retainedRoots),
        extraBackingBytesPerReader: retained.map(item => item.retainedExtraBackingBytes),
        totalExtraBackingBytes: retained.reduce((sum, item) => sum + item.retainedExtraBackingBytes, 0),
        offsetCopiesPerReader: retained.map(item => item.retainedOffsetCopies),
      },
      trials,
    };
  } finally {
    await Promise.all(workers.map(worker => worker.terminate()));
  }
}

const memoryBefore = process.memoryUsage();
const result = {
  version: 1,
  candidate: 'borrow canonical shared Int32 offsets and optional validity when the full batch is zero-based, unsliced, contiguous, and null rows own no child span',
  baseline: 'fromGeoArrowTable(copy:false) on the same table',
  fixture: {
    path: inputPath,
    rows: rowCount,
    vertices: vertexCount,
    inputBytes: inputByteLength,
    offsetsBytes: packed.offsets.byteLength,
    coordinatesBytes: packed.coordinates.byteLength,
    validityBytes: packed.validity?.byteLength ?? 0,
    offsetsSha256: hashView(packed.offsets),
    coordinatesSha256: hashView(packed.coordinates),
  },
  packMs,
  runtime: process.version,
  cpu: cpus()[0]?.model,
  groups: [],
  memoryBefore,
};
for (const readerCount of [4, 8]) result.groups.push(await runGroup(readerCount));
result.memoryAfter = process.memoryUsage();
writeFileSync(output, JSON.stringify(result, null, 2));
console.log(JSON.stringify({
  output,
  packMs,
  vertices: vertexCount,
  groups: result.groups.map(group => ({
    readers: group.readerCount,
    startupWallMs: group.startupWallMs,
    tableBuildMedianMs: group.workerTableBuildMedianMs,
    baseline: group.metrics.baseline,
    candidate: group.metrics.candidate,
    candidateOverBaseline: group.pairedRatios.candidateOverBaselineWorkerMedian.median,
    baselineAA: group.pairedRatios.baselineAAOverBaselineWorkerMedian.median,
    candidateAA: group.pairedRatios.candidateAAOverCandidateWorkerMedian.median,
    retainedExtraBytes: group.retained.totalExtraBackingBytes,
  })),
  memoryBefore: result.memoryBefore,
  memoryAfter: result.memoryAfter,
}, null, 2));
