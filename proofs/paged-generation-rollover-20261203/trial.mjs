import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { ColumnTable, openPublisher } from '../persistent-columnar-table-20261127/table-paged-runs.mjs';

const [arm, readerArg, revisionArg, editArg] = process.argv.slice(2);
const readerCount = Number(readerArg);
const revisionCount = Number(revisionArg);
const editsPerRevision = Number(editArg);
const ROWS = 100000;
const BLOCK_ROWS = 256;
const MAXIMUM_BYTES = 256 * 1024 * 1024;
const SCHEMA = {
  left: 'float64',
  bottom: 'float64',
  right: 'float64',
  top: 'float64',
  kind: 'uint8',
  active: 'boolean',
};
const FILTERS = [{ column: 'active', eq: true }, { column: 'kind', eq: 2 }];

assert(['control', 'rollover'].includes(arm), 'invalid arm');
assert([4, 8].includes(readerCount), 'reader count must be 4 or 8');
assert(Number.isSafeInteger(revisionCount) && revisionCount >= 1, 'invalid revision count');
assert(Number.isSafeInteger(editsPerRevision) && editsPerRevision >= 1, 'invalid edit count');
assert.equal(typeof global.gc, 'function', 'run with --expose-gc');

let fixtureBytes = readFileSync('road-input/roads-100000.json');
const fixtureSha256 = createHash('sha256').update(fixtureBytes).digest('hex');
const rows = JSON.parse(fixtureBytes.toString('utf8'));
fixtureBytes = null;
assert(Array.isArray(rows) && rows.length === ROWS, 'wrong road fixture size');

for (let i = 0; i < rows.length; i++) {
  const row = rows[i];
  assert.equal(row.id, i, 'fixture IDs must be dense and ordered');
  for (const field of ['left', 'bottom', 'right', 'top']) {
    assert(Number.isFinite(row[field]), 'invalid ' + field + ' at row ' + i);
  }
  assert(Number.isInteger(row.kind) && row.kind >= 0 && row.kind <= 3, 'invalid kind at row ' + i);
  assert.equal(typeof row.active, 'boolean', 'invalid active at row ' + i);
  assert(row.left <= row.right && row.bottom <= row.top, 'invalid bounds at row ' + i);
}
global.gc();

function digestRows(values) {
  const hash = createHash('sha256');
  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    hash.update(
      String(i) + '\t' +
      String(row.left) + '\t' +
      String(row.bottom) + '\t' +
      String(row.right) + '\t' +
      String(row.top) + '\t' +
      String(row.kind) + '\t' +
      (row.active ? '1' : '0') + '\n',
    );
  }
  return hash.digest('hex');
}

function digestTable(table) {
  const hash = createHash('sha256');
  for (let i = 0; i < table.size; i++) {
    const row = table.rowDirect(i);
    hash.update(
      String(i) + '\t' +
      String(row.left) + '\t' +
      String(row.bottom) + '\t' +
      String(row.right) + '\t' +
      String(row.top) + '\t' +
      String(row.kind) + '\t' +
      (row.active ? '1' : '0') + '\n',
    );
  }
  return hash.digest('hex');
}

function projectRow(row) {
  return {
    left: row.left,
    bottom: row.bottom,
    right: row.right,
    top: row.top,
    kind: row.kind,
    active: row.active,
  };
}

function expectedAggregate(values) {
  let count = 0;
  let total = 0;
  for (const row of values) {
    if (row.active && row.kind === 2) {
      count++;
      total += row.left;
    }
  }
  return { count, total };
}

const WIDTHS = {
  float64: 8,
  float32: 4,
  int32: 4,
  uint32: 4,
  uint16: 2,
  uint8: 1,
  boolean: 1,
};

function reachableBytes(table) {
  const descriptor = table.descriptor();
  const fields = Object.entries(descriptor.schema);
  const blocks = Math.ceil(descriptor.rows / descriptor.blockRows);
  const slots = blocks * fields.length;
  const topLength = Math.ceil(slots / 64);
  const buffer = descriptor.memory.buffer;
  const top = new Uint32Array(buffer, descriptor.root, topLength);
  const ranges = new Map();
  const add = (address, bytes) => ranges.set(String(address) + ':' + String(bytes), bytes);

  add(descriptor.root, topLength * 4);
  const pages = top.map((address, pageIndex) => {
    const length = Math.min(64, slots - pageIndex * 64);
    add(address, length * 4);
    return new Uint32Array(buffer, address, length);
  });

  for (let column = 0; column < fields.length; column++) {
    const width = WIDTHS[fields[column][1]];
    for (let block = 0; block < blocks; block++) {
      const slot = column * blocks + block;
      const page = pages[slot >>> 6];
      const address = page[slot & 63];
      const count = Math.min(descriptor.blockRows, descriptor.rows - block * descriptor.blockRows);
      add(address, count * width);
    }
  }
  return [...ranges.values()].reduce((sum, bytes) => sum + bytes, 0);
}

function arenaStats(table) {
  const allocatedBytes = table.allocatedBytes;
  const reachable = reachableBytes(table);
  assert(allocatedBytes >= reachable, 'reachable ranges exceed allocated prefix');
  return {
    rootUsedBytes: table.usedBytes,
    allocatedBytes,
    capacityBytes: table.capacityBytes,
    rootReachableBytes: reachable,
    unreachableUsedPrefixBytes: allocatedBytes - reachable,
    capacitySlackBytes: table.capacityBytes - allocatedBytes,
  };
}

async function memoryNow() {
  const [text, usage] = await Promise.all([
    readFile('/proc/self/smaps_rollup', 'utf8'),
    Promise.resolve(process.memoryUsage()),
  ]);
  const pss = /^Pss:\s+(\d+)\s+kB$/m.exec(text);
  const rss = /^Rss:\s+(\d+)\s+kB$/m.exec(text);
  assert(pss && rss, 'smaps_rollup did not expose PSS and RSS');
  return {
    elapsedMs: performance.now(),
    pssKiB: Number(pss[1]),
    rssKiB: Number(rss[1]),
    nodeRssBytes: usage.rss,
    heapUsedBytes: usage.heapUsed,
  };
}

function startMemorySampler(intervalMs = 50) {
  const samples = [];
  let stopped = false;
  let busy = false;
  const tick = async () => {
    if (stopped || busy) return;
    busy = true;
    try {
      samples.push(await memoryNow());
    } catch (error) {
      samples.push({ elapsedMs: performance.now(), error: String(error) });
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(() => { void tick(); }, intervalMs);
  void tick();
  return async () => {
    clearInterval(timer);
    stopped = true;
    while (busy) await new Promise(resolve => setTimeout(resolve, 1));
    samples.push(await memoryNow());
    return samples;
  };
}

async function forceGC() {
  for (let i = 0; i < 3; i++) {
    global.gc();
    await new Promise(resolve => setImmediate(resolve));
  }
}

function createClient(index) {
  const worker = new Worker(new URL('./rollover-worker.mjs', import.meta.url));
  const pending = new Map();
  let sequence = 0;
  let terminalError;

  worker.on('message', message => {
    const item = pending.get(message.id);
    if (!item) return;
    pending.delete(message.id);
    clearTimeout(item.timer);
    if (message.type === 'error') item.reject(new Error(message.message));
    else item.resolve({ ...message, roundTripMs: performance.now() - item.startedAt });
  });
  worker.on('error', error => {
    terminalError = error;
    for (const item of pending.values()) {
      clearTimeout(item.timer);
      item.reject(error);
    }
    pending.clear();
  });
  worker.on('exit', code => {
    if (code !== 0) terminalError = terminalError || new Error('worker ' + index + ' exited with code ' + code);
    for (const item of pending.values()) {
      clearTimeout(item.timer);
      item.reject(terminalError || new Error('worker exited with pending request'));
    }
    pending.clear();
  });

  return {
    request(type, fields = {}) {
      if (terminalError) return Promise.reject(terminalError);
      const id = String(index) + ':' + String(++sequence);
      return new Promise((resolve, reject) => {
        const startedAt = performance.now();
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error('worker ' + index + ' timed out on ' + type));
        }, 120000);
        pending.set(id, { resolve, reject, timer, startedAt });
        try {
          worker.postMessage({ type, id, ...fields });
        } catch (error) {
          clearTimeout(timer);
          pending.delete(id);
          reject(error);
        }
      });
    },
    async close() {
      const exited = once(worker, 'exit');
      await this.request('close');
      await exited;
    },
  };
}

async function createPool(initial, count) {
  const clients = Array.from({ length: count }, (_, index) => createClient(index));
  const ready = await Promise.all(clients.map(client => client.request('init', { initial })));
  for (const result of ready) {
    assert.equal(result.size, ROWS, 'worker attached wrong row count');
  }
  return clients;
}

async function closePool(pool) {
  await Promise.all(pool.map(client => client.close()));
}

function makeEdits(revision, values, count) {
  const edits = [];
  for (let j = 0; j < count; j++) {
    const index = (revision * 9973 + j * 7919 + 37) % values.length;
    const row = values[index];
    const delta = ((revision + j) % 9 + 1) / 128;
    edits.push([index, {
      left: row.left + delta,
      right: row.right + delta,
      kind: (row.kind + 1) % 4,
      active: !row.active,
    }]);
  }
  return edits;
}

function applyEdits(values, edits) {
  for (const [index, patch] of edits) Object.assign(values[index], patch);
}

function percentile(values, q) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)] : null;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

async function queryPool(pool, values) {
  const expected = expectedAggregate(values);
  const started = performance.now();
  const responses = await Promise.all(pool.map(client =>
    client.request('query', { filters: FILTERS, sumColumn: 'left' }),
  ));
  const groupWallMs = performance.now() - started;
  for (const response of responses) assert.deepEqual(response.result, expected, 'worker aggregate differs from oracle');
  return {
    groupWallMs,
    readerRoundTripMs: responses.map(response => response.roundTripMs),
    readerServiceMs: responses.map(response => response.serviceMs),
  };
}

async function verifyPool(pool, expectedDigest) {
  const results = await Promise.all(pool.map(client => client.request('verify')));
  for (const result of results) {
    assert.equal(result.size, ROWS, 'worker verified wrong row count');
    assert.equal(result.digest, expectedDigest, 'worker full-root digest mismatch');
  }
  return results;
}

async function main() {
  let table = ColumnTable.fromRows(SCHEMA, rows, {
    blockRows: BLOCK_ROWS,
    maximumBytes: MAXIMUM_BYTES,
  });
  let publisher = openPublisher(table);
  let initial = publisher.initial();
  let initialRoot = table;
  const initialDigest = digestRows(rows);
  assert.equal(digestTable(table), initialDigest, 'initial table digest mismatch');
  const initialArena = arenaStats(table);
  let pool = await createPool(initial, readerCount);
  const initialQuery = await queryPool(pool, rows);
  const samplerStop = startMemorySampler();

  const groupWallSamples = [];
  const readerRoundTripSamples = [];
  const readerServiceSamples = [];
  const ownerMutationSamples = [];
  const publicationSamples = [];
  const churnStarted = performance.now();

  for (let revision = 0; revision < revisionCount; revision++) {
    const edits = makeEdits(revision, rows, editsPerRevision);
    const mutationStarted = performance.now();
    const next = table.editMany(edits);
    ownerMutationSamples.push(performance.now() - mutationStarted);
    applyEdits(rows, edits);
    const publicationStarted = performance.now();
    const publication = publisher.publish(next);
    publicationSamples.push(performance.now() - publicationStarted);
    const sampleIndex = edits[0][0];
    const checkAggregate = (revision + 1) % 50 === 0;
    const expected = checkAggregate ? expectedAggregate(rows) : null;
    const groupStarted = performance.now();
    const responses = await Promise.all(pool.map(client => client.request('publish', {
      publication,
      revision: revision + 1,
      sampleIndex,
      checkAggregate,
      filters: FILTERS,
      sumColumn: 'left',
    })));
    groupWallSamples.push(performance.now() - groupStarted);

    for (const response of responses) {
      assert.equal(response.revision, revision + 1, 'worker acknowledged wrong revision');
      assert.equal(response.usedBytes, next.usedBytes, 'worker attached wrong used prefix');
      assert.deepEqual(response.row, projectRow(rows[sampleIndex]), 'worker sample differs from oracle');
      if (checkAggregate) assert.deepEqual(response.aggregate, expected, 'worker aggregate differs from oracle');
      readerRoundTripSamples.push(response.roundTripMs);
      readerServiceSamples.push(response.serviceMs);
    }
    table = next;
  }

  const churnMs = performance.now() - churnStarted;
  const finalDigest = digestRows(rows);
  assert.equal(digestTable(table), finalDigest, 'owner final-root digest mismatch');
  assert.equal(digestTable(initialRoot), initialDigest, 'retained initial root changed during churn');
  const oldArena = arenaStats(table);
  const afterChurnMemory = await memoryNow();
  await verifyPool(pool, finalDigest);

  let compactionMs = 0;
  let generationHandoffMs = 0;
  let overlapMemory = null;
  let afterReleaseMemory = null;
  let compactedArena = null;
  let finalQuery;

  if (arm === 'rollover') {
    const compactionStarted = performance.now();
    const compacted = ColumnTable.fromRows(SCHEMA, rows, {
      blockRows: BLOCK_ROWS,
      maximumBytes: MAXIMUM_BYTES,
    });
    compactionMs = performance.now() - compactionStarted;
    assert.equal(digestTable(compacted), finalDigest, 'compacted table digest mismatch');
    compactedArena = arenaStats(compacted);
    overlapMemory = await memoryNow();

    const handoffStarted = performance.now();
    await closePool(pool);
    pool = [];
    table = null;
    publisher = null;
    initial = null;
    initialRoot = null;
    await forceGC();
    afterReleaseMemory = await memoryNow();

    table = compacted;
    publisher = openPublisher(table);
    initial = publisher.initial();
    pool = await createPool(initial, readerCount);
    finalQuery = await queryPool(pool, rows);
    await verifyPool(pool, finalDigest);
    generationHandoffMs = performance.now() - handoffStarted;
  } else {
    publisher = null;
    initial = null;
    initialRoot = null;
    await forceGC();
    afterReleaseMemory = await memoryNow();
    finalQuery = await queryPool(pool, rows);
    await verifyPool(pool, finalDigest);
  }

  const finalArena = arenaStats(table);
  const finalMemory = await memoryNow();
  const memorySamples = await samplerStop();
  await closePool(pool);

  const validSamples = memorySamples.filter(sample => Number.isFinite(sample.pssKiB));
  const peakPssKiB = validSamples.length ? Math.max(...validSamples.map(sample => sample.pssKiB)) : null;
  const peakRssKiB = validSamples.length ? Math.max(...validSamples.map(sample => sample.rssKiB)) : null;

  return {
    arm,
    readerCount,
    revisionCount,
    editsPerRevision,
    fixture: {
      rows: rows.length,
      sha256: fixtureSha256,
    },
    correctness: {
      initialDigest,
      finalDigest,
      ownerFinalRootVerified: true,
      retainedInitialRootVerifiedBeforeRelease: true,
      workerFinalDigests: readerCount,
      publications: revisionCount,
      workerPublicationAcks: revisionCount * readerCount,
      workerSampleChecks: revisionCount * readerCount,
      aggregateCheckRevisions: Math.floor(revisionCount / 50),
      aggregateWorkerChecks: Math.floor(revisionCount / 50) * readerCount,
      compactedRootVerified: arm === 'rollover',
      newGenerationWorkersVerified: arm === 'rollover',
    },
    arena: {
      initial: initialArena,
      afterChurn: oldArena,
      compacted: compactedArena,
      final: finalArena,
    },
    memory: {
      initial: null,
      afterChurn: afterChurnMemory,
      oldNewOverlap: overlapMemory,
      afterOldGenerationRelease: afterReleaseMemory,
      final: finalMemory,
      peakSampledPssKiB: peakPssKiB,
      peakSampledRssKiB: peakRssKiB,
      sampleIntervalMs: 50,
      sampleCount: validSamples.length,
      measurement: 'trial-process PSS/RSS from /proc/self/smaps_rollup; includes all Node worker threads in this process',
      samples: memorySamples,
    },
    timings: {
      initialUsefulQueryMs: initialQuery.groupWallMs,
      churnMs,
      ownerMutationMedianMs: median(ownerMutationSamples),
      ownerMutationP95Ms: percentile(ownerMutationSamples, 0.95),
      publicationMedianMs: median(publicationSamples),
      publicationP95Ms: percentile(publicationSamples, 0.95),
      groupWallMedianMs: median(groupWallSamples),
      groupWallP95Ms: percentile(groupWallSamples, 0.95),
      readerRoundTripMedianMs: median(readerRoundTripSamples),
      readerRoundTripP95Ms: percentile(readerRoundTripSamples, 0.95),
      readerServiceMedianMs: median(readerServiceSamples),
      readerServiceP95Ms: percentile(readerServiceSamples, 0.95),
      compactionMs,
      generationHandoffMs,
      finalUsefulQueryMs: finalQuery.groupWallMs,
      finalReaderRoundTripP95Ms: percentile(finalQuery.readerRoundTripMs, 0.95),
    },
  };
}

main().then(result => {
  process.stdout.write(JSON.stringify(result) + '\n');
}).catch(error => {
  process.stderr.write(String(error && (error.stack || error.message) || error) + '\n');
  process.exitCode = 1;
});
