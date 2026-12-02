import { SharedList } from '../../dist/shared.js';
import { packLineStringsXY } from '../../dist/geometry.js';

const rowCount = 100000;
const output = document.querySelector('#result');
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const percentile = (values, q) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)];
};

let requestId = 0;
function send(worker, message, expected) {
  const id = ++requestId;
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
    };
    const onMessage = event => {
      if (event.data.requestId !== id) return;
      cleanup();
      if (event.data.type === 'fatal') {
        reject(new Error(event.data.message + '\n' + (event.data.stack ?? '')));
      } else if (event.data.type !== expected) {
        reject(new Error('expected ' + expected + ', received ' + event.data.type));
      } else {
        resolve(event.data);
      }
    };
    const onError = event => {
      cleanup();
      reject(new Error(event.message || 'worker error'));
    };
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    worker.postMessage({ ...message, requestId: id });
  });
}

async function runGroup(readerCount, packed, revised) {
  const workers = [];
  const startupStarted = performance.now();
  try {
    for (let i = 0; i < readerCount; i++) {
      workers.push(new Worker(new URL('/proofs/geoarrow-import-borrow-20261202/browser-worker.mjs', location.origin), { type: 'module' }));
    }
    const ready = await Promise.all(workers.map(worker => send(worker, {
      type: 'init',
      offsets: packed.offsets.buffer,
      offsetLength: packed.offsets.length,
      coordinates: packed.coordinates.buffer,
      coordinateLength: packed.coordinates.length,
    }, 'ready')));
    const startupWallMs = performance.now() - startupStarted;

    async function runArm(arm, retain = false) {
      const started = performance.now();
      const results = await Promise.all(workers.map(worker => send(worker, {
        type: 'run', arm, retain, queryRow: Math.floor(rowCount / 2),
      }, 'result')));
      return {
        round: null,
        arm,
        groupWallMs: performance.now() - started,
        workerImportMs: results.map(result => result.importMs),
        workerQueryMs: results.map(result => result.queryMs),
      };
    }

    const queryRow = Math.floor(rowCount / 2);
    const coldFirst = await Promise.all(workers.map((worker, index) => send(worker, {
      type: 'run', arm: index % 2 === 0 ? 'baseline' : 'candidate', queryRow,
    }, 'result')));
    const coldSecond = await Promise.all(workers.map((worker, index) => send(worker, {
      type: 'run', arm: index % 2 === 0 ? 'candidate' : 'baseline', queryRow,
    }, 'result')));

    await runArm('baseline');
    await runArm('candidate');

    const trials = [];
    const forward = ['baseline', 'baseline-aa', 'candidate', 'candidate-aa'];
    const reverse = [...forward].reverse();
    for (let round = 0; round < 20; round++) {
      for (const arm of round % 2 === 0 ? forward : reverse) {
        const trial = await runArm(arm);
        trials.push({ ...trial, round });
      }
    }

    await Promise.all(workers.map(worker => send(worker, {
      type: 'run', arm: 'baseline-retained', retain: true, queryRow,
    }, 'result')));
    await Promise.all(workers.map(worker => send(worker, {
      type: 'run', arm: 'candidate-retained', retain: true, queryRow,
    }, 'result')));
    const retainedBeforeRevision = await Promise.all(workers.map(worker =>
      send(worker, { type: 'verify' }, 'verified')));

    const revision = await Promise.all(workers.map(worker => send(worker, {
      type: 'revise',
      offsets: revised.offsets.buffer,
      offsetLength: revised.offsets.length,
      coordinates: revised.coordinates.buffer,
      coordinateLength: revised.coordinates.length,
      oldFirstCoordinate: packed.coordinates[0],
      newFirstCoordinate: revised.coordinates[0],
    }, 'revised')));
    const retainedAfterRevision = await Promise.all(workers.map(worker =>
      send(worker, { type: 'verify' }, 'verified')));

    const byArm = arm => trials.filter(trial => trial.arm === arm);
    const samples = arm => byArm(arm).flatMap(trial => trial.workerImportMs);
    const groupSamples = arm => byArm(arm).map(trial => trial.groupWallMs);
    const paired = (numerator, denominator, select) => {
      const ratios = [];
      for (let round = 0; round < 20; round++) {
        const a = byArm(numerator).find(trial => trial.round === round);
        const b = byArm(denominator).find(trial => trial.round === round);
        ratios.push(select(a) / select(b));
      }
      return { median: median(ratios), wins: ratios.filter(ratio => ratio < 1).length, ratios };
    };
    const metric = arm => ({
      workerImportMedianMs: median(samples(arm)),
      workerImportP95Ms: percentile(samples(arm), 0.95),
      workerQueryMedianMs: median(byArm(arm).flatMap(trial => trial.workerQueryMs)),
      workerQueryP95Ms: percentile(byArm(arm).flatMap(trial => trial.workerQueryMs), 0.95),
      groupWallMedianMs: median(groupSamples(arm)),
      groupWallP95Ms: percentile(groupSamples(arm), 0.95),
      workerSamples: samples(arm).length,
      groupSamples: groupSamples(arm).length,
    });

    return {
      readerCount,
      startupWallMs,
      workerTableBuildMedianMs: median(ready.map(item => item.tableBuildMs)),
      coldFirstImportMedianMs: median(coldFirst.map(item => item.importMs)),
      coldSecondImportMedianMs: median(coldSecond.map(item => item.importMs)),
      coldFirstQueryMedianMs: median(coldFirst.map(item => item.queryMs)),
      coldSecondQueryMedianMs: median(coldSecond.map(item => item.queryMs)),
      metrics: {
        baseline: metric('baseline'),
        baselineAA: metric('baseline-aa'),
        candidate: metric('candidate'),
        candidateAA: metric('candidate-aa'),
      },
      pairedRatios: {
        candidateOverBaselineWorkerMedian: paired('candidate', 'baseline', trial => median(trial.workerImportMs)),
        candidateOverBaselineQueryMedian: paired('candidate', 'baseline', trial => median(trial.workerQueryMs)),
        baselineAAOverBaselineWorkerMedian: paired('baseline-aa', 'baseline', trial => median(trial.workerImportMs)),
        candidateAAOverCandidateWorkerMedian: paired('candidate-aa', 'candidate', trial => median(trial.workerImportMs)),
        candidateOverBaselineGroupWall: paired('candidate', 'baseline', trial => trial.groupWallMs),
      },
      retainedBeforeRevision: {
        rootsPerWorker: retainedBeforeRevision.map(item => item.retainedRoots),
        extraBackingBytesPerWorker: retainedBeforeRevision.map(item => item.retainedExtraBackingBytes),
        totalExtraBackingBytes: retainedBeforeRevision.reduce((sum, item) => sum + item.retainedExtraBackingBytes, 0),
      },
      revision: {
        imports: revision,
        retainedAfter: retainedAfterRevision.map(item => ({
          roots: item.retainedRoots,
          extraBackingBytes: item.retainedExtraBackingBytes,
        })),
      },
      trials,
    };
  } finally {
    for (const worker of workers) worker.terminate();
  }
}

async function main() {
  assert(crossOriginIsolated, 'browser page is not cross-origin isolated');
  assert(typeof SharedArrayBuffer === 'function', 'SharedArrayBuffer is unavailable');
  const response = await fetch('/road-input/roads-100000.json', { cache: 'no-store' });
  assert(response.ok, 'pinned road fixture request failed: ' + response.status);
  let rows = await response.json();
  assert(rows.length === rowCount, 'pinned road row count');

  const paths = rows.map((row, index) => {
    if (!Array.isArray(row.xy) || row.xy.length < 4 || (row.xy.length & 1) !== 0) {
      throw new Error('invalid road geometry at row ' + index);
    }
    return new SharedList('number').pushMany(row.xy);
  });
  const packStarted = performance.now();
  const packed = packLineStringsXY(paths);
  const packMs = performance.now() - packStarted;
  assert(packed.offsets.length === rowCount + 1, 'packed offset length');
  assert(packed.validity === null, 'pinned road fixture must not contain null geometries');

  let vertices = 0;
  for (let row = 0; row < rowCount; row++) {
    const xy = rows[row].xy;
    assert(packed.offsets[row] === vertices, 'packed offset mismatch at row ' + row);
    for (let i = 0; i < xy.length; i++) {
      if (packed.coordinates[vertices * 2 + i] !== xy[i]) {
        throw new Error('packed coordinate mismatch at row ' + row + ', coordinate ' + i);
      }
    }
    vertices += xy.length / 2;
    assert(packed.offsets[row + 1] === vertices, 'packed row end mismatch at row ' + row);
  }
  assert(packed.coordinates.length === vertices * 2, 'packed coordinate length');

  const oldFirstCoordinate = packed.coordinates[0];
  const newFirstCoordinate = oldFirstCoordinate + 1;
  assert(newFirstCoordinate !== oldFirstCoordinate, 'first coordinate cannot be changed exactly');
  const editedFirst = paths[0].set(0, newFirstCoordinate);
  const revisedPaths = paths.slice();
  revisedPaths[0] = editedFirst;
  const revisionStarted = performance.now();
  const revised = packLineStringsXY(revisedPaths);
  const revisionPackMs = performance.now() - revisionStarted;
  assert(revised.offsets.length === packed.offsets.length, 'revision offset length');
  for (let i = 0; i < packed.offsets.length; i++) {
    assert(revised.offsets[i] === packed.offsets[i], 'revision changed row offsets at ' + i);
  }
  assert(revised.coordinates[0] === newFirstCoordinate, 'revision coordinate');
  assert(packed.coordinates[0] === oldFirstCoordinate, 'original coordinate changed');
  paths.length = 0;
  revisedPaths.length = 0;

  const fixture = {
    rows: rowCount,
    vertices,
    inputBytes: Number(response.headers.get('content-length')) || null,
    offsetBytes: packed.offsets.byteLength,
    coordinateBytes: packed.coordinates.byteLength,
    validityBytes: packed.validity?.byteLength ?? 0,
    oldFirstCoordinate,
    newFirstCoordinate,
  };
  rows = null;

  const groups = [];
  for (const readerCount of [4, 8]) groups.push(await runGroup(readerCount, packed, revised));
  return {
    version: 1,
    browser: navigator.userAgent,
    crossOriginIsolated,
    fixture,
    packMs,
    revisionPackMs,
    groups,
  };
}

main().then(result => {
  globalThis.__geoarrowProofResult = result;
  globalThis.__geoarrowProofDone = true;
  output.textContent = JSON.stringify(result, null, 2);
}).catch(error => {
  globalThis.__geoarrowProofResult = { error: String(error), stack: error?.stack };
  globalThis.__geoarrowProofDone = true;
  output.textContent = JSON.stringify(globalThis.__geoarrowProofResult, null, 2);
});
