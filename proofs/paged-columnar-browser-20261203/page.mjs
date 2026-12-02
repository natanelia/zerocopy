import { configureMemory, SharedList, getWorkerData } from '/dist/shared.js';
import { ColumnTable, openPublisher } from '/proofs/persistent-columnar-table-20261127/table-paged-runs.mjs';

const FIELD_NAMES = ['left', 'bottom', 'right', 'top', 'kind', 'active'];
const SCHEMA = {
  left: 'float64',
  bottom: 'float64',
  right: 'float64',
  top: 'float64',
  kind: 'uint8',
  active: 'boolean',
};
const ROWS = 100000;
let nextRequestId = 0;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function same(actual, expected, label) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(label + ' mismatch: ' + JSON.stringify(actual).slice(0, 500) + ' != ' + JSON.stringify(expected).slice(0, 500));
  }
}

function stateFromRows(rows) {
  const state = {
    left: new Float64Array(rows.length),
    bottom: new Float64Array(rows.length),
    right: new Float64Array(rows.length),
    top: new Float64Array(rows.length),
    kind: new Uint8Array(rows.length),
    active: new Uint8Array(rows.length),
  };
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    assert(row.id === i, 'fixture IDs must be dense and ordered');
    for (const field of ['left', 'bottom', 'right', 'top']) {
      assert(Number.isFinite(row[field]), 'invalid ' + field + ' at row ' + i);
      state[field][i] = row[field];
    }
    assert(Number.isInteger(row.kind) && row.kind >= 0 && row.kind <= 3, 'invalid kind at row ' + i);
    assert(typeof row.active === 'boolean', 'invalid active at row ' + i);
    assert(row.left <= row.right && row.bottom <= row.top, 'invalid bounds at row ' + i);
    state.kind[i] = row.kind;
    state.active[i] = row.active ? 1 : 0;
  }
  return state;
}

function cloneState(state) {
  return {
    left: state.left.slice(),
    bottom: state.bottom.slice(),
    right: state.right.slice(),
    top: state.top.slice(),
    kind: state.kind.slice(),
    active: state.active.slice(),
  };
}

function makeEdits(revision, state) {
  const edits = [];
  if (revision === 1) {
    const index = 17;
    edits.push([index, { kind: (state.kind[index] + 1) % 4 }]);
  } else if (revision === 2) {
    for (const index of [123, 456]) edits.push([index, { active: state.active[index] === 0 }]);
  } else if (revision === 3) {
    for (let j = 0; j < 25; j++) {
      const index = 5000 + j;
      const delta = (j % 5 + 1) * 0.25;
      edits.push([index, { left: state.left[index] + delta, right: state.right[index] + delta }]);
    }
  } else if (revision === 4) {
    for (let j = 0; j < 25; j++) {
      const index = (j * 7919 + 37) % ROWS;
      const delta = (j % 5 + 1) * 0.125;
      edits.push([index, { bottom: state.bottom[index] + delta, top: state.top[index] + delta }]);
    }
  } else if (revision === 5) {
    for (let j = 0; j < ROWS / 100; j++) {
      const index = (j * 7919 + 13) % ROWS;
      edits.push([index, { kind: (state.kind[index] + 1) % 4 }]);
    }
  } else if (revision === 6) {
    for (let j = 0; j < ROWS / 10; j++) {
      const index = (j * 7919 + 19) % ROWS;
      edits.push([index, { active: state.active[index] === 0 }]);
    }
  } else {
    throw new Error('unknown revision ' + revision);
  }
  return edits;
}

function applyExpected(state, edits) {
  const next = cloneState(state);
  for (const [index, patch] of edits) {
    for (const [field, value] of Object.entries(patch)) {
      next[field][index] = field === 'active' ? (value ? 1 : 0) : value;
    }
  }
  return next;
}

function buildSharedLists(rows) {
  return {
    left: new SharedList('number').pushMany(rows.map(row => row.left)),
    bottom: new SharedList('number').pushMany(rows.map(row => row.bottom)),
    right: new SharedList('number').pushMany(rows.map(row => row.right)),
    top: new SharedList('number').pushMany(rows.map(row => row.top)),
    kind: new SharedList('number').pushMany(rows.map(row => row.kind)),
    active: new SharedList('boolean').pushMany(rows.map(row => row.active)),
  };
}

function editSharedLists(owner, edits) {
  const next = { ...owner };
  for (const field of FIELD_NAMES) {
    const entries = [];
    for (const [index, patch] of edits) {
      if (Object.hasOwn(patch, field)) entries.push([index, patch[field]]);
    }
    if (entries.length) next[field] = next[field].setMany(entries);
  }
  return next;
}

function getExtent(state) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < ROWS; i++) {
    minX = Math.min(minX, state.left[i]);
    minY = Math.min(minY, state.bottom[i]);
    maxX = Math.max(maxX, state.right[i]);
    maxY = Math.max(maxY, state.top[i]);
  }
  return { minX: minX - 1, minY: minY - 1, maxX: maxX + 1, maxY: maxY + 1 };
}

function makeQueries(state, workerIndex, readerCount, extent) {
  const { minX, minY, maxX, maxY } = extent;
  const spanX = maxX - minX, spanY = maxY - minY;
  const anchor = Math.floor((workerIndex + 1) * ROWS / (readerCount + 1));
  const centerX = (state.left[anchor] + state.right[anchor]) / 2;
  const centerY = (state.bottom[anchor] + state.top[anchor]) / 2;
  const widthX = spanX * 0.08, widthY = spanY * 0.08;
  const common = { globalMinLeft: minX, globalMinBottom: minY, globalMaxRight: maxX, globalMaxTop: maxY };
  return [
    { ...common, minX, maxX, minY, maxY, kind: null },
    {
      ...common,
      minX: Math.max(minX, centerX - widthX / 2),
      maxX: Math.min(maxX, centerX + widthX / 2),
      minY: Math.max(minY, centerY - widthY / 2),
      maxY: Math.min(maxY, centerY + widthY / 2),
      kind: workerIndex % 4,
    },
  ];
}

function pointIndices(workerIndex) {
  return Array.from({ length: 128 }, (_, j) => (j * 7919 + workerIndex * 104729 + 7) % ROWS);
}

function expectedQuery(state, q) {
  let count = 0, total = 0;
  for (let i = 0; i < ROWS; i++) {
    const left = state.left[i], bottom = state.bottom[i], right = state.right[i], top = state.top[i];
    const kind = state.kind[i];
    if (!state.active[i] || (q.kind !== null && kind !== q.kind)) continue;
    if (right < q.minX || left > q.maxX || top < q.minY || bottom > q.maxY) continue;
    count++;
    total += kind;
  }
  return { count, total };
}

function expectedPoints(state, indices) {
  return indices.map(index => [
    index, state.left[index], state.bottom[index], state.right[index], state.top[index],
    state.kind[index], state.active[index] !== 0,
  ]);
}

async function digestState(state) {
  const bytes = new Uint8Array(ROWS * 34);
  const view = new DataView(bytes.buffer);
  for (let i = 0, offset = 0; i < ROWS; i++, offset += 34) {
    view.setFloat64(offset, state.left[i], true);
    view.setFloat64(offset + 8, state.bottom[i], true);
    view.setFloat64(offset + 16, state.right[i], true);
    view.setFloat64(offset + 24, state.top[i], true);
    view.setUint8(offset + 32, state.kind[i]);
    view.setUint8(offset + 33, state.active[i]);
  }
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
}

function ask(worker, message, timeoutMs = 90000) {
  const id = ++nextRequestId;
  const sent = performance.now();
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('worker request timed out: ' + message.type));
    }, timeoutMs);
    const onMessage = event => {
      if (event.data?.id !== id) return;
      cleanup();
      if (event.data.error) reject(new Error(event.data.error));
      else resolve({ ...event.data, roundTripMs: performance.now() - sent });
    };
    const onError = event => {
      cleanup();
      reject(new Error(event.message || 'worker failed'));
    };
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    try {
      worker.postMessage({ ...message, id });
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

function verifyWork(state, results, queries, points, revision) {
  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    assert(result.revision === revision, 'reader ' + i + ' revision mismatch');
    assert(result.size === ROWS, 'reader ' + i + ' size mismatch');
    same(result.queries, queries[i].map(q => expectedQuery(state, q)), 'reader ' + i + ' query');
    same(result.points, expectedPoints(state, points[i]), 'reader ' + i + ' points');
  }
}

function arenaStats(mode, owner, wire) {
  if (mode === 'paged') {
    return {
      usedBytes: owner.allocatedBytes,
      snapshotUsedBytes: owner.usedBytes,
      capacityBytes: owner.capacityBytes,
    };
  }
  return {
    usedBytes: wire.arenas.reduce((sum, arena) => sum + arena.used, 0),
    snapshotUsedBytes: wire.arenas.reduce((sum, arena) => sum + arena.used, 0),
    capacityBytes: wire.arenas.reduce((sum, arena) => sum + (arena.memory?.buffer.byteLength ?? arena.copy?.byteLength ?? 0), 0),
  };
}

window.runTrial = async ({ arm, readerCount }) => {
  assert(crossOriginIsolated, 'browser context is not cross-origin isolated');
  assert(['shared', 'paged'].includes(arm), 'unknown arm');
  assert([4, 8].includes(readerCount), 'invalid reader count');
  configureMemory({ maximumBytes: 512 * 1024 * 1024 });

  const trialStart = performance.now();
  const fetchStart = performance.now();
  const response = await fetch('/road-input/roads-100000.json', { cache: 'no-store' });
  assert(response.ok, 'road fixture request failed');
  let rows = await response.json();
  assert(rows.length === ROWS, 'road fixture row count mismatch');
  let state = stateFromRows(rows);
  const inputPreparationMs = performance.now() - fetchStart;
  const ownerBuildStart = performance.now();
  let owner = arm === 'paged'
    ? ColumnTable.fromRows(SCHEMA, rows, { blockRows: 256, maximumBytes: 256 * 1024 * 1024 })
    : buildSharedLists(rows);
  const ownerBuildMs = performance.now() - ownerBuildStart;
  rows = null;

  const publisher = arm === 'paged' ? openPublisher(owner) : null;
  let wire = arm === 'paged' ? publisher.initial() : getWorkerData(owner, { copy: false });
  const initialArena = arenaStats(arm, owner, wire);
  const extent = getExtent(state);
  const queries = Array.from({ length: readerCount }, (_, i) => makeQueries(state, i, readerCount, extent));
  const points = Array.from({ length: readerCount }, (_, i) => pointIndices(i));

  const workerStart = performance.now();
  const workers = Array.from({ length: readerCount }, () => new Worker('/proofs/paged-columnar-browser-20261203/worker.mjs', { type: 'module' }));
  const workerCreateMs = performance.now() - workerStart;
  const workerStartOffsetMs = workerStart - trialStart;
  let firstReaderActionableMs = null;
  const initialSent = performance.now();
  const initialPromises = workers.map((worker, i) => ask(worker, {
    type: 'init', mode: arm, wire, queries: queries[i], pointIndices: points[i],
  }).then(result => {
    if (firstReaderActionableMs === null) firstReaderActionableMs = performance.now() - trialStart;
    return result;
  }));
  const initialResults = await Promise.all(initialPromises);
  const initialAllReadersMs = performance.now() - initialSent;
  const firstAllReadersActionableMs = performance.now() - trialStart;
  const workerReadyMs = performance.now() - workerStart;
  verifyWork(state, initialResults, queries, points, 0);
  const expectedDigests = [await digestState(state)];

  const revisions = [];
  let lastWire = wire;
  try {
    for (let revision = 1; revision <= 6; revision++) {
      const edits = makeEdits(revision, state);
      const mutationStart = performance.now();
      owner = arm === 'paged' ? owner.editMany(edits) : editSharedLists(owner, edits);
      const ownerMutationMs = performance.now() - mutationStart;

      const payloadStart = performance.now();
      wire = arm === 'paged' ? publisher.publish(owner) : getWorkerData(owner, { copy: false });
      const payloadMs = performance.now() - payloadStart;
      const sendStart = performance.now();
      let firstReaderMs = null;
      const promises = workers.map((worker, i) => ask(worker, {
        type: 'publish', revision, wire, queries: queries[i], pointIndices: points[i],
      }).then(result => {
        if (firstReaderMs === null) firstReaderMs = performance.now() - sendStart;
        return result;
      }));
      const results = await Promise.all(promises);
      const groupWallMs = performance.now() - sendStart;

      state = applyExpected(state, edits);
      verifyWork(state, results, queries, points, revision);
      expectedDigests.push(await digestState(state));
      revisions.push({
        revision,
        editCount: edits.length,
        ownerMutationMs,
        payloadMs,
        firstReaderMs,
        groupWallMs,
        readerRoundTripMs: results.map(result => result.roundTripMs ?? null),
        readerServiceMs: results.map(result => result.serviceMs),
      });
      lastWire = wire;
    }

    const negative = await Promise.all(workers.map(worker => ask(worker, {
      type: 'negative', revision: 6, wire: lastWire,
    })));
    for (let i = 0; i < negative.length; i++) {
      assert(negative[i].revision === 6, 'negative probe changed current revision');
      assert(negative[i].rejected === (arm === 'paged' ? 2 : 1), 'negative probe count mismatch');
      assert(negative[i].currentDigest === expectedDigests[6], 'negative probe changed current snapshot');
    }

    const verified = await Promise.all(workers.map(worker => ask(worker, { type: 'verify' })));
    for (let i = 0; i < verified.length; i++) {
      assert(verified[i].revision === 6, 'final reader revision mismatch');
      assert(verified[i].retainedRoots === 7, 'reader did not retain all seven roots');
      same(verified[i].digests, expectedDigests.map((digest, revision) => [revision, digest]), 'reader ' + i + ' retained roots');
    }

    const finalArena = arenaStats(arm, owner, lastWire);
    return {
      arm,
      readerCount,
      inputPreparationMs,
      ownerBuildMs,
      workerCreateMs,
      firstReaderActionableMs,
      firstAllReadersActionableMs,
      workerStartOffsetMs,
      workerReadyMs,
      initialAllReadersMs,
      initialReaderRoundTripMs: initialResults.map(result => result.roundTripMs),
      initialReaderServiceMs: initialResults.map(result => result.serviceMs),
      initialArena,
      finalArena,
      revisions,
      verified: true,
      verifiedSnapshots: verified.length * 7,
      negativeChecks: negative.reduce((sum, result) => sum + result.rejected, 0),
    };
  } finally {
    for (const worker of workers) worker.terminate();
  }
};
