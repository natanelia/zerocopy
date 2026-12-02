// Proof-only: account for actual arena backing generations retained by session readers.
// Uses the public createSharedSession/connectSharedSession path and dedicated Node workers.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { Worker, MessageChannel, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { configureMemory, arenaOf } from '../../dist/shared.js';
import { createSharedSession, connectSharedSession } from '../../dist/worker.js';
import { build, edit, get, size } from './schema-lane-runtime.mjs';
import { bounds, validateMixed } from './lane-fixture.mjs';

const SCHEMA_MODE = 'schema-mixed-packed-column-bulk-range-direct-row-occupancy32-fieldwise-proof';
const PAGE_BYTES = 65536;
const MEMORY_LIMIT = 512 * 1024 * 1024;
const ROAD_SHA256 = 'f4ea04346be80ced7957d982ee7d891c0b18284a670bfc269aa9c8feb22654c7';
const memoryTokens = new WeakMap();
let nextMemoryToken = 0;

function tokenFor(memory) {
  let token = memoryTokens.get(memory);
  if (token === undefined) {
    token = ++nextMemoryToken;
    memoryTokens.set(memory, token);
  }
  return token;
}
function roundCopyCapacity(bytes) {
  return Math.max(2, Math.ceil(bytes / PAGE_BYTES)) * PAGE_BYTES;
}
function ownerState(owner) {
  return { index: owner.index, ...owner.columns };
}
function readerState(snapshot) {
  const { index, ...columns } = snapshot;
  return { index, columns };
}

// Count backing stores, not just arena IDs. A reader snapshot can contain
// different Arena objects with the same writer ID after selective root reuse.
// Follow the attachment registry because it strongly retains sibling arenas.
function arenaGraph(snapshot) {
  const stack = Object.values(snapshot).map(value => arenaOf(value));
  const seen = new Set();
  while (stack.length) {
    const arena = stack.pop();
    if (seen.has(arena)) continue;
    seen.add(arena);
    for (const dependency of arena.transportDependencies.values()) stack.push(dependency);
    for (const member of arena.sharedDependencyMembers ?? []) stack.push(member);
  }
  return [...seen];
}
function memoryStats(snapshot) {
  const byMemory = new Map();
  for (const arena of arenaGraph(snapshot)) {
    let entry = byMemory.get(arena.memory);
    if (!entry) {
      entry = {
        token: tokenFor(arena.memory),
        arenaIds: new Set(),
        used: 0,
        capacity: arena.memory.buffer.byteLength,
        arenaObjects: 0
      };
      byMemory.set(arena.memory, entry);
    }
    entry.arenaIds.add(arena.id);
    entry.used = Math.max(entry.used, arena.used);
    entry.arenaObjects++;
  }
  return [...byMemory.values()].map(entry => ({
    token: entry.token,
    arenaIds: [...entry.arenaIds].sort(),
    used: entry.used,
    capacity: entry.capacity,
    arenaObjects: entry.arenaObjects
  })).sort((a, b) => a.token - b.token);
}
function backingSummary(snapshots) {
  const unique = new Map();
  for (const snapshot of snapshots) {
    for (const backing of snapshot.arenas) {
      const key = backing.token;
      const previous = unique.get(key);
      if (!previous) unique.set(key, { ...backing });
      else {
        previous.used = Math.max(previous.used, backing.used);
        previous.arenaObjects = Math.max(previous.arenaObjects, backing.arenaObjects);
      }
    }
  }
  const values = [...unique.values()];
  const byArenaId = new Map();
  for (const backing of values) {
    for (const id of backing.arenaIds) {
      let set = byArenaId.get(id);
      if (!set) byArenaId.set(id, set = new Set());
      set.add(backing.token);
    }
  }
  return {
    uniqueBackingCount: values.length,
    retainedUsedBytes: values.reduce((sum, item) => sum + item.used, 0),
    retainedCapacityBytes: values.reduce((sum, item) => sum + item.capacity, 0),
    generationsByArenaId: Object.fromEntries([...byArenaId].map(([id, tokens]) => [id, tokens.size]))
  };
}
function rowDigest(ids, getRow) {
  const chunkHashes = [];
  for (let start = 0; start < ids.length; start += 512) {
    const lines = [];
    for (let i = start; i < Math.min(ids.length, start + 512); i++) {
      const row = getRow(ids[i]);
      assert(row, 'missing row ' + ids[i]);
      lines.push(JSON.stringify([
        row.id, row.kind, row.active, row.left, row.bottom, row.right, row.top,
        row.xy, row.roadName, row.speedLimit, row.reviewed, row.connections
      ]));
    }
    chunkHashes.push(createHash('sha256').update(lines.join('\n')).digest());
  }
  return createHash('sha256').update(Buffer.concat(chunkHashes)).digest('hex');
}
function sampleMemory() {
  const rssKiB = Math.round(process.memoryUsage().rss / 1024);
  try {
    const text = readFileSync('/proc/self/smaps_rollup', 'utf8');
    const read = name => {
      const match = text.match(new RegExp('^' + name + ':\\s+(\\d+) kB$', 'm'));
      return match ? Number(match[1]) : null;
    };
    return {
      rssKiB,
      pssKiB: read('Pss'),
      privateDirtyKiB: read('Private_Dirty'),
      sharedDirtyKiB: read('Shared_Dirty')
    };
  } catch {
    return { rssKiB, pssKiB: null, privateDirtyKiB: null, sharedDirtyKiB: null };
  }
}
function sum(values) {
  return values.reduce((total, value) => total + value, 0);
}
function inboxFor(worker) {
  const queue = [], waiters = [];
  let failure;
  worker.on('message', message => {
    if (message?.kind === 'worker-error') {
      failure = new Error(message.error + '\n' + (message.stack ?? ''));
      for (const waiter of waiters.splice(0)) {
        clearTimeout(waiter.timer);
        waiter.reject(failure);
      }
      return;
    }
    const index = waiters.findIndex(waiter => waiter.predicate(message));
    if (index >= 0) {
      const [waiter] = waiters.splice(index, 1);
      clearTimeout(waiter.timer);
      waiter.resolve(message);
    } else queue.push(message);
  });
  worker.on('error', error => { failure = error; });
  worker.on('exit', code => {
    if (code !== 0) failure = new Error('reader worker exited with code ' + code);
  });
  return {
    next(predicate, label, timeoutMs = 120000) {
      if (failure) return Promise.reject(failure);
      const index = queue.findIndex(predicate);
      if (index >= 0) return Promise.resolve(queue.splice(index, 1)[0]);
      return new Promise((resolve, reject) => {
        const waiter = { predicate, resolve, reject, timer: undefined };
        waiter.timer = setTimeout(() => {
          const at = waiters.indexOf(waiter);
          if (at >= 0) waiters.splice(at, 1);
          reject(new Error('timed out waiting for ' + label));
        }, timeoutMs);
        waiters.push(waiter);
      });
    }
  };
}
function endpointMetrics(port, allMetrics, transferExpected) {
  const metrics = {
    snapshots: [],
    acknowledgements: [],
    inflight: new Map(),
    ackWaiters: new Map(),
    totalCopyBytes: 0,
    totalTransferBytes: 0,
    peakInflightBytes: 0
  };
  const refresh = () => {
    const current = sum(allMetrics.map(item => sum([...item.inflight.values()])));
    metrics.peakInflightBytes = Math.max(metrics.peakInflightBytes, sum([...metrics.inflight.values()]));
    globalPeakInflightBytes = Math.max(globalPeakInflightBytes, current);
  };
  port.on('message', message => {
    if (message?.kind !== 'ack') return;
    metrics.acknowledgements.push(message.sequence);
    metrics.inflight.delete(message.sequence);
    const waiter = metrics.ackWaiters.get(message.sequence);
    if (waiter) {
      clearTimeout(waiter.timer);
      metrics.ackWaiters.delete(message.sequence);
      waiter.resolve();
    }
    refresh();
  });
  const endpoint = {
    postMessage(message, transferList) {
      let record;
      if (message?.kind === 'snapshot') {
        const arenas = message.data?.arenas ?? [];
        const copyBytes = sum(arenas.map(arena => arena.copy?.byteLength ?? 0));
        const transferBytes = sum((transferList ?? []).map(buffer => buffer.byteLength));
        record = {
          sequence: message.sequence,
          arenaCount: arenas.length,
          copyCount: arenas.filter(arena => arena.copy).length,
          memoryCount: arenas.filter(arena => arena.memory).length,
          idOnlyCount: arenas.filter(arena => !arena.copy && !arena.memory).length,
          copyBytes,
          memoryCapacityBytes: sum(arenas.map(arena => arena.memory?.buffer.byteLength ?? 0)),
          transferCount: transferList?.length ?? 0,
          transferBytes,
          detachedCopyCount: 0
        };
        metrics.snapshots.push(record);
        metrics.totalCopyBytes += copyBytes;
        metrics.totalTransferBytes += transferBytes;
        metrics.inflight.set(message.sequence, copyBytes);
        refresh();
      }
      if (transferList?.length) port.postMessage(message, transferList);
      else port.postMessage(message);
      if (record && transferList?.length) {
        record.detachedCopyCount = (message.data?.arenas ?? []).filter(arena => arena.copy?.byteLength === 0).length;
      }
      if (record && transferExpected) {
        assert.equal(record.transferCount, record.arenaCount);
        assert.equal(record.transferBytes, record.copyBytes);
        assert.equal(record.detachedCopyCount, record.copyCount);
      }
    },
    on: port.on.bind(port),
    off: port.off.bind(port),
    start: port.start.bind(port)
  };
  metrics.waitForAck = (sequence, timeoutMs = 120000) => {
    if (metrics.acknowledgements.includes(sequence)) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        metrics.ackWaiters.delete(sequence);
        reject(new Error('timed out waiting for reader acknowledgement ' + sequence));
      }, timeoutMs);
      metrics.ackWaiters.set(sequence, { resolve, reject, timer });
    });
  };
  allMetrics.push(metrics);
  return { endpoint, metrics };
}
let globalPeakInflightBytes = 0;

function sparseBatch(expected, ids) {
  const upsert = [];
  for (let i = 0; i < 1000; i++) {
    const id = Math.floor(i * ids.length / 1000);
    const old = expected.get(id);
    const xy = old.xy.slice();
    xy[0] += 0.25;
    const next = { ...old, xy, ...bounds(xy), reviewed: !old.reviewed };
    upsert.push([id, next]);
  }
  return { remove: [], upsert };
}
function variableBatch(expected, ids) {
  const remove = [1234, 12345, 23456, 34567, 45678, 56789, 67890, 78901];
  const removed = new Set(remove);
  const upsert = [];
  for (let i = 0; i < 32; i++) {
    const id = Math.floor(i * ids.length / 32);
    if (removed.has(id)) continue;
    const old = expected.get(id);
    const xy = old.xy.slice();
    xy.splice(2, 0, (xy[0] + xy[2]) / 2, (xy[1] + xy[3]) / 2);
    upsert.push([id, { ...old, xy, ...bounds(xy) }]);
  }
  for (let i = 0; i < remove.length; i++) {
    const old = expected.get(remove[i]);
    const id = ids.length + i;
    upsert.push([id, { ...old, id, reviewed: !old.reviewed }]);
  }
  return { remove, upsert };
}
function denseMetadataBatch(expected, ids) {
  const upsert = [];
  for (let i = 0; i < 10000; i++) {
    const id = ids[Math.floor(i * ids.length / 10000)];
    const old = expected.get(id);
    const speedLimit = old.speedLimit === null ? 30 : old.speedLimit === 30 ? 40 : 30;
    upsert.push([id, { ...old, reviewed: !old.reviewed, speedLimit }]);
  }
  return { remove: [], upsert };
}
function applyExpected(expected, ids, batch) {
  for (const id of batch.remove) expected.delete(id);
  for (const [id, row] of batch.upsert) expected.set(id, row);
  const nextIds = [...expected.keys()].sort((a, b) => a - b);
  return nextIds;
}
function assertValidRoads(rows) {
  assert.equal(rows.length, 100000);
  for (let i = 0; i < rows.length; i++) {
    assert.equal(rows[i].id, i);
    assert.equal(validateMixed(rows[i])[3], true, 'invalid source road ' + i);
  }
}
function phase(name, samples) {
  return { name, ...sampleMemory(), atMs: Math.round(performance.now()) };
}

async function runWorker() {
  const { port, readerId, channel, n } = workerData;
  let holdNextAck = false, pendingAck;
  const incoming = new Map();
  const held = new Map();
  const history = [];
  let lastStats;
  const observeIncoming = message => {
    if (message?.kind !== 'snapshot') return;
    incoming.set(message.sequence, (message.data?.arenas ?? []).map(arena => ({
      id: arena.id,
      copyBytes: arena.copy?.byteLength ?? 0,
      memoryBytes: arena.memory?.buffer.byteLength ?? 0,
      idOnly: !arena.copy && !arena.memory
    })));
  };
  port.on('message', observeIncoming);
  const endpoint = {
    postMessage(message, transferList) {
      if (message?.kind === 'ack' && holdNextAck) {
        holdNextAck = false;
        pendingAck = message;
        parentPort.postMessage({ kind: 'ack-held', readerId, sequence: message.sequence });
        return;
      }
      if (transferList?.length) port.postMessage(message, transferList);
      else port.postMessage(message);
    },
    on: port.on.bind(port),
    off: port.off.bind(port),
    start: port.start.bind(port)
  };
  const reader = await connectSharedSession({
    endpoint,
    channel,
    timeoutMs: 120000,
    onError: error => parentPort.postMessage({ kind: 'worker-error', readerId, error: String(error), stack: error.stack })
  });
  held.set(reader.version, reader.current);
  lastStats = memoryStats(reader.current);
  const initialDescriptors = incoming.get(reader.version);
  assert(initialDescriptors, 'missing initial snapshot transport metrics');
  assert.equal(initialDescriptors.length, lastStats.length,
    'initial transport descriptors must match the retained arena graph');
  // The initial snapshot is attached before subscribe() is installed, so account
  // for its copied bytes explicitly; later revisions are recorded by the listener.
  history.push({
    version: reader.version,
    stats: lastStats,
    incoming: initialDescriptors,
    retainedCopyBytes: sum(initialDescriptors.map(item => item.copyBytes)),
    discardedCopyBytes: 0,
    discardedCopyCapacityBytes: 0
  });
  holdNextAck = true;
  reader.subscribe((snapshot, version) => {
    try {
      const stats = memoryStats(snapshot);
      const descriptors = incoming.get(version) ?? [];
      let retainedCopyBytes = 0, discardedCopyBytes = 0, discardedCopyCapacityBytes = 0;
      for (const descriptor of descriptors) {
        if (!descriptor.copyBytes) continue;
        const oldTokens = new Set((lastStats ?? []).filter(item => item.arenaIds.includes(descriptor.id)).map(item => item.token));
        const newBacking = stats.some(item => item.arenaIds.includes(descriptor.id) && !oldTokens.has(item.token));
        if (newBacking) retainedCopyBytes += descriptor.copyBytes;
        else {
          discardedCopyBytes += descriptor.copyBytes;
          discardedCopyCapacityBytes += roundCopyCapacity(descriptor.copyBytes);
        }
      }
      held.set(version, snapshot);
      const record = {
        version,
        stats,
        incoming: descriptors,
        retainedCopyBytes,
        discardedCopyBytes,
        discardedCopyCapacityBytes
      };
      history.push(record);
      lastStats = stats;
      parentPort.postMessage({ kind: 'snapshot', readerId, version, stats, incoming: descriptors,
        retainedCopyBytes, discardedCopyBytes, discardedCopyCapacityBytes });
    } catch (error) {
      parentPort.postMessage({ kind: 'worker-error', readerId, error: String(error), stack: error.stack });
    }
  });
  parentPort.postMessage({ kind: 'ready', readerId, version: reader.version, stats: lastStats });
  parentPort.on('message', async message => {
    try {
      if (message?.kind === 'releaseAck') {
        assert(pendingAck, 'no held acknowledgement');
        const ack = pendingAck;
        pendingAck = undefined;
        port.postMessage(ack);
        parentPort.postMessage({ kind: 'ack-released', readerId, sequence: ack.sequence });
      } else if (message?.kind === 'collect') {
        const snapshots = [];
        for (const [version, snapshot] of [...held].sort((a, b) => a[0] - b[0])) {
          const ids = message.idsByVersion[String(version)];
          assert(Array.isArray(ids), 'missing expected IDs for version ' + version);
          const state = readerState(snapshot);
          assert.equal(size(SCHEMA_MODE, state), ids.length);
          const digest = rowDigest(ids, id => get(SCHEMA_MODE, state, id));
          snapshots.push({ version, digest, size: ids.length, arenas: memoryStats(snapshot) });
        }
        const retained = backingSummary(snapshots.map(snapshot => ({ arenas: snapshot.arenas })));
        parentPort.postMessage({ kind: 'collected', readerId, snapshots, retained, history });
      } else if (message?.kind === 'release') {
        held.clear();
        reader.dispose();
        port.close();
        parentPort.postMessage({ kind: 'released', readerId });
      }
    } catch (error) {
      parentPort.postMessage({ kind: 'worker-error', readerId, error: String(error), stack: error.stack });
    }
  });
}

async function runTrial(mode, readers, round, n) {
  assert(['shared', 'copy', 'transfer'].includes(mode));
  assert([4, 8].includes(readers));
  assert.equal(n, 100000);
  configureMemory({ maximumBytes: MEMORY_LIMIT });
  const inputPath = 'road-input/roads-' + n + '.json';
  const inputBytes = readFileSync(inputPath);
  assert.equal(createHash('sha256').update(inputBytes).digest('hex'), ROAD_SHA256);
  const rows = JSON.parse(inputBytes.toString('utf8'));
  assertValidRoads(rows);
  const expected = new Map(rows.map(row => [row.id, row]));
  let ids = rows.map(row => row.id);
  const buildStart = performance.now();
  let owner = build(SCHEMA_MODE, rows);
  const buildMs = performance.now() - buildStart;
  const ownerRoots = [owner];
  const initialDigest = rowDigest(ids, id => expected.get(id));
  assert.equal(rowDigest(ids, id => get(SCHEMA_MODE, owner, id)), initialDigest);
  const ownerStateValue = ownerState(owner);
  const ownerInitialStats = memoryStats(ownerStateValue);
  const sessionErrors = [];
  const session = createSharedSession(ownerStateValue, {
    channel: 'arena-generation-budget-' + process.pid + '-' + round + '-' + readers + '-' + mode,
    copy: mode !== 'shared',
    delivery: 'all',
    maxPending: 2,
    timeoutMs: 120000,
    onError: error => sessionErrors.push(String(error))
  });
  const allMetrics = [];
  globalPeakInflightBytes = 0;
  const workers = [];
  const inboxes = [];
  const connectPromises = [];
  for (let i = 0; i < readers; i++) {
    const channel = 'arena-generation-budget-' + process.pid + '-' + round + '-' + readers + '-' + mode;
    const { port1, port2 } = new MessageChannel();
    const worker = new Worker(new URL(import.meta.url), {
      workerData: { port: port2, readerId: i, channel, n },
      transferList: [port2]
    });
    const inbox = inboxFor(worker);
    const { endpoint, metrics } = endpointMetrics(port1, allMetrics, mode === 'transfer');
    workers.push({ worker, port1, metrics });
    inboxes.push(inbox);
    connectPromises.push(session.connect(endpoint, { transferCopies: mode === 'transfer' }));
  }
  const samples = [];
  const phases = [];
  const sampler = setInterval(() => {
    const sample = sampleMemory();
    samples.push(sample);
  }, 10);
  sampler.unref();
  const connectStart = performance.now();
  try {
    await Promise.all(connectPromises);
    const ready = await Promise.all(inboxes.map(inbox => inbox.next(message => message.kind === 'ready', 'reader ready')));
    const initialVersion = ready[0].version;
    assert(ready.every(message => message.version === initialVersion));
    const idsByVersion = { [initialVersion]: ids.slice() };
    const expectedByVersion = new Map([[initialVersion, initialDigest]]);
    const ownerStatsByVersion = new Map([[initialVersion, ownerInitialStats]]);
    phases.push(phase('after-initial-connect', samples));
    const connectMs = performance.now() - connectStart;

    function publish(batch) {
      const editStart = performance.now();
      const nextOwner = edit(SCHEMA_MODE, owner, batch);
      const editMs = performance.now() - editStart;
      owner = nextOwner;
      ownerRoots.push(owner);
      ids = applyExpected(expected, ids, batch);
      const expectedDigest = rowDigest(ids, id => expected.get(id));
      assert.equal(rowDigest(ids, id => get(SCHEMA_MODE, owner, id)), expectedDigest);
      const state = ownerState(owner);
      const setChanged = session.set(state);
      assert.equal(setChanged, true, 'published root must change');
      const flushStart = performance.now();
      const sequence = session.flush();
      const flushMs = performance.now() - flushStart;
      idsByVersion[String(sequence)] = ids.slice();
      expectedByVersion.set(sequence, expectedDigest);
      ownerStatsByVersion.set(sequence, memoryStats(state));
      return { sequence, editMs, flushMs, digest: expectedDigest, ids: ids.slice() };
    }

    const firstBatch = sparseBatch(expected, ids);
    const first = publish(firstBatch);
    await Promise.all(inboxes.map(inbox => inbox.next(message =>
      message.kind === 'ack-held' && message.sequence === first.sequence, 'held first update acknowledgement')));
    await Promise.all(inboxes.map(inbox => inbox.next(message =>
      message.kind === 'snapshot' && message.version === first.sequence, 'first update snapshot')));
    phases.push(phase('first-update-ack-held', samples));

    const second = publish(variableBatch(expected, ids));
    const third = publish(denseMetadataBatch(expected, ids));
    const totalFrames = 4; // initial snapshot plus three revisions
    const blocked = allMetrics.map(metrics => ({
      sentSnapshots: metrics.snapshots.length,
      acknowledgements: metrics.acknowledgements.length,
      inFlightCount: metrics.inflight.size,
      inFlightBytes: sum([...metrics.inflight.values()]),
      pendingFrames: totalFrames - metrics.snapshots.length,
      wireCopyBytes: metrics.totalCopyBytes
    }));
    for (const item of blocked) {
      assert.equal(item.sentSnapshots, 2, 'only initial and first update may be in flight/sent');
      assert.equal(item.acknowledgements, 1, 'first update acknowledgement must remain held');
      assert.equal(item.inFlightCount, 1, 'exactly one snapshot may be in flight');
      assert.equal(item.pendingFrames, 2, 'two frames should be queued behind the held acknowledgement');
    }
    const blockedWireCopyBytes = sum(blocked.map(item => item.wireCopyBytes));
    phases.push(phase('two-pending-frames', samples));

    const releaseStart = performance.now();
    for (const { worker } of workers) worker.postMessage({ kind: 'releaseAck' });
    await Promise.all(inboxes.map(inbox => inbox.next(message =>
      message.kind === 'ack-released' && message.sequence === first.sequence, 'first acknowledgement release')));
    await Promise.all(allMetrics.map(metrics => metrics.waitForAck(first.sequence)));
    await Promise.all(inboxes.map(inbox => inbox.next(message =>
      message.kind === 'snapshot' && message.version === second.sequence, 'second update snapshot')));
    await Promise.all(allMetrics.map(metrics => metrics.waitForAck(second.sequence)));
    const secondDrainMs = performance.now() - releaseStart;
    const thirdStart = performance.now();
    await Promise.all(inboxes.map(inbox => inbox.next(message =>
      message.kind === 'snapshot' && message.version === third.sequence, 'third update snapshot')));
    await Promise.all(allMetrics.map(metrics => metrics.waitForAck(third.sequence)));
    const thirdDrainMs = performance.now() - thirdStart;
    phases.push(phase('all-revisions-acknowledged', samples));

    for (const sequence of [initialVersion, first.sequence, second.sequence, third.sequence]) {
      const expectedDigest = expectedByVersion.get(sequence);
      assert(expectedDigest);
      const rootIndex = [initialVersion, first.sequence, second.sequence, third.sequence].indexOf(sequence);
      assert.equal(rowDigest(idsByVersion[String(sequence)], id => get(SCHEMA_MODE, ownerRoots[rootIndex], id)), expectedDigest,
        'owner retained root mismatch at sequence ' + sequence);
    }
    const collected = await Promise.all(inboxes.map(async inbox => {
      const worker = workers[inboxes.indexOf(inbox)].worker;
      worker.postMessage({ kind: 'collect', idsByVersion });
      return inbox.next(message => message.kind === 'collected', 'retained root digests');
    }));
    for (const result of collected) {
      assert.equal(result.snapshots.length, 4);
      for (const snapshot of result.snapshots) {
        assert.equal(snapshot.digest, expectedByVersion.get(snapshot.version),
          'reader retained root mismatch at sequence ' + snapshot.version);
      }
    }
    assert(sessionErrors.length === 0, 'session errors: ' + sessionErrors.join('; '));

    const ownerRetained = backingSummary(ownerRoots.map(root => ({ arenas: memoryStats(ownerState(root)) })));
    const readerRetained = collected.map(result => result.retained);
    const aggregateReaderReferencedCapacity = sum(readerRetained.map(result => result.retainedCapacityBytes));
    const aggregateReaderReferencedUsed = sum(readerRetained.map(result => result.retainedUsedBytes));
    const totalRetainedBackingCapacity = ownerRetained.retainedCapacityBytes +
      (mode === 'shared' ? 0 : aggregateReaderReferencedCapacity);
    const totalRetainedBackingUsed = ownerRetained.retainedUsedBytes +
      (mode === 'shared' ? 0 : aggregateReaderReferencedUsed);
    if (mode === 'shared') {
      assert.equal(readerRetained.length, readers);
      for (const retained of readerRetained) {
        assert.equal(retained.retainedCapacityBytes, ownerRetained.retainedCapacityBytes,
          'each shared reader must reference the owner backing capacity');
        assert.equal(retained.retainedUsedBytes, ownerRetained.retainedUsedBytes,
          'each shared reader must reference the owner used prefix');
      }
    }
    const allSnapshotMessages = allMetrics.flatMap(metrics => metrics.snapshots);
    const totalWireCopyBytes = sum(allMetrics.map(metrics => metrics.totalCopyBytes));
    const totalTransferBytes = sum(allMetrics.map(metrics => metrics.totalTransferBytes));
    const maxAggregateInflightWireBytes = globalPeakInflightBytes;
    const currentSample = sampleMemory();
    phases.push(phase('after-retained-root-verification', samples));

    const expectedArenaCount = ownerInitialStats.length;
    for (const metrics of allMetrics) {
      assert.equal(metrics.snapshots.length, 4);
      assert.equal(metrics.acknowledgements.length, 4);
      assert.equal(metrics.inflight.size, 0);
      for (const message of metrics.snapshots) {
        assert.equal(message.arenaCount, expectedArenaCount);
        if (mode === 'shared') {
          assert.equal(message.copyCount, 0);
          assert.equal(message.transferCount, 0);
        } else {
          assert.equal(message.copyCount, expectedArenaCount);
          assert.equal(message.memoryCount, 0);
          if (mode === 'transfer') assert.equal(message.detachedCopyCount, expectedArenaCount);
          else assert.equal(message.transferCount, 0);
        }
      }
    }
    if (mode === 'shared') {
      assert.equal(totalWireCopyBytes, 0);
      assert.equal(totalTransferBytes, 0);
      assert.equal(aggregateReaderReferencedCapacity, ownerRetained.retainedCapacityBytes * readers, 'shared readers reference the same owner backing; count it once in unique retained capacity');
      assert.equal(aggregateReaderReferencedUsed, ownerRetained.retainedUsedBytes * readers, 'shared readers reference the same owner used prefix');
    } else {
      assert(totalWireCopyBytes > 0);
      if (mode === 'transfer') assert.equal(totalTransferBytes, totalWireCopyBytes);
      else assert.equal(totalTransferBytes, 0);
    }

    const history = collected.flatMap(result => result.history);
    const retainedCopyBytes = sum(history.map(item => item.retainedCopyBytes));
    const discardedCopyBytes = sum(history.map(item => item.discardedCopyBytes));
    const discardedCopyCapacityBytes = sum(history.map(item => item.discardedCopyCapacityBytes));
    const readerCurrentBacking = collected.map(result => {
      const last = result.snapshots.at(-1);
      return { readerId: result.readerId, currentBackingCount: last.arenas.length };
    });
    const peakSampledPssKiB = Math.max(...samples.map(item => item.pssKiB ?? 0), currentSample.pssKiB ?? 0);
    const peakSampledRssKiB = Math.max(...samples.map(item => item.rssKiB ?? 0), currentSample.rssKiB);
    const result = {
      mode, readers, round, n,
      buildMs, connectMs,
      revisions: [
        { sequence: first.sequence, editMs: first.editMs, flushMs: first.flushMs, changedRows: firstBatch.upsert.length, kind: 'sparse-same-length-geometry' },
        { sequence: second.sequence, editMs: second.editMs, flushMs: second.flushMs, changedRows: second.ids.length, kind: 'variable-length-plus-delete-append' },
        { sequence: third.sequence, editMs: third.editMs, flushMs: third.flushMs, changedRows: 10000, kind: 'dense-metadata' }
      ],
      secondDrainMs, thirdDrainMs,
      ownerRetained,
      readerRetained,
      readerCurrentBacking,
      aggregateReaderReferencedCapacityBytes: aggregateReaderReferencedCapacity,
      aggregateReaderReferencedUsedBytes: aggregateReaderReferencedUsed,
      totalRetainedBackingCapacityBytes: totalRetainedBackingCapacity,
      totalRetainedBackingUsedBytes: totalRetainedBackingUsed,
      totalWireCopyBytes,
      totalTransferBytes,
      retainedCopyBytes,
      discardedCopyBytes,
      discardedCopyCapacityBytes,
      maxAggregateInflightWireBytes,
      blocked: {
        perReader: blocked,
        totalPendingFrames: sum(blocked.map(item => item.pendingFrames)),
        aggregateWireCopyBytesWhileBlocked: blockedWireCopyBytes
      },
      snapshotMessages: allSnapshotMessages,
      phaseSamples: phases,
      peakSampledPssKiB,
      peakSampledRssKiB,
      pssSampleCount: samples.length,
      pssSampleIntervalMs: 10,
      pssMetric: 'Pss from /proc/self/smaps_rollup; sampled, not exact peak',
      rssMetric: 'process.memoryUsage().rss; process-wide for worker_threads',
      backingMetric: 'unique WebAssembly.Memory objects reachable from retained Arena roots and transport dependency registries, counted once per isolate',
      readerBackingMetric: 'per-reader backing references; shared-mode readers must match owner capacity and are not added again to physical retained totals',
      usedMetric: 'maximum Arena.used per unique backing object',
      capacityMetric: 'WebAssembly.Memory.buffer.byteLength per unique backing object',
      verified: true,
      verifiedOwnerRoots: 4,
      verifiedReaderRoots: collected.reduce((count, item) => count + item.snapshots.length, 0),
      sessionErrors
    };
    for (const { worker } of workers) worker.postMessage({ kind: 'release' });
    await Promise.all(inboxes.map(inbox => inbox.next(message => message.kind === 'released', 'reader release')));
    session.dispose();
    await Promise.all(workers.map(({ worker }) => worker.terminate()));
    ownerRoots.length = 0;
    phases.push(phase('after-reader-release', samples));
    result.phaseSamples = phases;
    result.finalSample = sampleMemory();
    result.peakSampledPssKiB = Math.max(result.peakSampledPssKiB, ...samples.map(item => item.pssKiB ?? 0));
    result.peakSampledRssKiB = Math.max(result.peakSampledRssKiB, ...samples.map(item => item.rssKiB ?? 0));
    return result;
  } finally {
    clearInterval(sampler);
    session.dispose();
    for (const { worker } of workers) {
      try { worker.postMessage({ kind: 'release' }); } catch {}
    }
    await Promise.all(workers.map(({ worker }) => worker.terminate()));
  }
}

function median(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
async function orchestrate(output, n) {
  const modes = ['shared', 'copy', 'transfer'];
  const configurations = [{ readers: 4, rounds: 4 }, { readers: 8, rounds: 3 }];
  const orders = [
    ['shared', 'copy', 'transfer'],
    ['copy', 'transfer', 'shared'],
    ['transfer', 'shared', 'copy'],
    ['shared', 'transfer', 'copy']
  ];
  const report = {
    baseCommit: '6508e2a759923ded158389aa032e20bbf256c64a',
    roadInputSha256: ROAD_SHA256,
    node: process.version,
    datasetRows: n,
    modes,
    configurations,
    trials: [],
    summaries: []
  };
  writeFileSync(output, JSON.stringify(report, null, 2));
  for (const config of configurations) {
    for (let round = 0; round < config.rounds; round++) {
      for (const mode of orders[round].filter(item => modes.includes(item))) {
        const child = spawnSync(process.execPath, [
          fileURLToPath(import.meta.url), 'trial', mode, String(config.readers), String(round), String(n)
        ], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 15 * 60 * 1000 });
        if (child.status !== 0) {
          report.failure = {
            mode, readers: config.readers, round,
            status: child.status, signal: child.signal,
            error: String(child.error ?? ''), stderr: child.stderr.slice(-12000)
          };
          writeFileSync(output, JSON.stringify(report, null, 2));
          throw new Error(JSON.stringify(report.failure));
        }
        const line = child.stdout.trim().split('\n').filter(Boolean).at(-1);
        const trial = JSON.parse(line);
        assert.equal(trial.verified, true);
        report.trials.push(trial);
        writeFileSync(output, JSON.stringify(report, null, 2));
        console.log(JSON.stringify({
          mode: trial.mode, readers: trial.readers, round: trial.round,
          buildMs: trial.buildMs, connectMs: trial.connectMs,
          retainedCapacity: trial.totalRetainedBackingCapacityBytes,
          wireCopyBytes: trial.totalWireCopyBytes,
          discardedCopyBytes: trial.discardedCopyBytes,
          peakPssKiB: trial.peakSampledPssKiB
        }));
      }
    }
  }
  for (const config of configurations) {
    for (const mode of modes) {
      const rows = report.trials.filter(item => item.readers === config.readers && item.mode === mode);
      const metrics = [
        'buildMs', 'connectMs', 'secondDrainMs', 'thirdDrainMs',
        'totalRetainedBackingCapacityBytes', 'totalRetainedBackingUsedBytes',
        'aggregateReaderReferencedCapacityBytes', 'aggregateReaderReferencedUsedBytes',
        'totalWireCopyBytes', 'totalTransferBytes',
        'retainedCopyBytes', 'discardedCopyBytes', 'discardedCopyCapacityBytes',
        'maxAggregateInflightWireBytes', 'peakSampledPssKiB', 'peakSampledRssKiB'
      ];
      report.summaries.push({
        readers: config.readers, mode, trials: rows.length,
        medians: Object.fromEntries(metrics.map(key => [key, median(rows.map(item => item[key]))]))
      });
    }
  }
  writeFileSync(output, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ complete: true, summaries: report.summaries }));
}

if (!isMainThread) {
  await runWorker();
} else if (process.argv[2] === 'trial') {
  const [, , , mode, readersText, roundText, countText] = process.argv;
  const result = await runTrial(mode, Number(readersText), Number(roundText), Number(countText));
  console.log(JSON.stringify(result));
} else {
  const output = process.argv[2] ?? 'arena-generation-budget-results.json';
  const count = Number(process.argv[3] ?? 100000);
  assert.equal(count, 100000);
  await orchestrate(output, count);
}
