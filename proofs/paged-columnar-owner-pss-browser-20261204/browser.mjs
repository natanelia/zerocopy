import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, sep, extname } from 'node:path';
import { cpus } from 'node:os';
import { createHash } from 'node:crypto';
import { chromium, firefox } from 'playwright';
import { startTreeSampler } from './process-tree-memory.mjs';

const [output = 'paged-browser-results.json', engine = 'chromium', readerArg = '4'] = process.argv.slice(2);
const readerCount = Number(readerArg);
assert(['chromium', 'firefox'].includes(engine), 'unsupported browser');
assert([4, 8].includes(readerCount), 'unsupported reader count');

const root = resolve('.');
const fixture = readFileSync(resolve(root, 'road-input/roads-100000.json'));
const fixtureSha256 = createHash('sha256').update(fixture).digest('hex');
const tableSource = readFileSync(resolve(root, 'proofs/persistent-columnar-table-20261127/table-paged-runs.mjs'));
const tableSourceSha256 = createHash('sha256').update(tableSource).digest('hex');
const launcher = { chromium, firefox }[engine];
const server = createServer((request, response) => {
  response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  response.setHeader('Cache-Control', 'no-store');
  try {
    const path = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    if (path === '/') {
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      response.end('<!doctype html><meta charset="utf-8"><title>Paged columnar browser proof</title><script type="module" src="/proofs/paged-columnar-browser-20261203/page.mjs"></script>');
      return;
    }
    if (path === '/road-input/roads-100000.json') {
      response.setHeader('Content-Type', 'application/json');
      response.end(fixture);
      return;
    }
    if (!path.startsWith('/dist/') &&
        !path.startsWith('/proofs/paged-columnar-browser-20261203/') &&
        !path.startsWith('/proofs/persistent-columnar-table-20261127/')) {
      response.writeHead(404).end();
      return;
    }
    const file = resolve(root, '.' + path);
    if (!file.startsWith(root + sep)) {
      response.writeHead(404).end();
      return;
    }
    const extension = extname(file);
    const contentType = extension === '.wasm' ? 'application/wasm' : 'text/javascript; charset=utf-8';
    response.setHeader('Content-Type', contentType);
    response.end(readFileSync(file));
  } catch {
    response.writeHead(404).end();
  }
});

await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen));
const url = 'http://127.0.0.1:' + server.address().port;
const report = {
  engine,
  readerCount,
  measuredPairs: 6,
  warmupsPerArm: 1,
  rows: [],
  fixture: {
    name: '2025 TIGER/Line Los Angeles County roads',
    rows: 100000,
    sha256: fixtureSha256,
  },
  source: {
    main: '84ad23a76ee197f45cbc7316017f28b5bbe93d6c',
    proofBase: 'c5b26d581ee190ff432401fb639eadd8a4b8d0d8',
    tablePagedRunsSha256: tableSourceSha256,
  },
  runtime: {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    cpu: cpus()[0]?.model ?? null,
  },
  methodology: {
    arms: ['shared', 'paged'],
    blockRows: 256,
    fields: ['left', 'bottom', 'right', 'top', 'kind', 'active'],
    revisions: [
      'one-field kind edit',
      'two-row active metadata edit',
      '25-row clustered bounds edit',
      '25-row scattered bounds edit',
      '1% scattered kind edit',
      '10% scattered active edit',
    ],
    perReader: 'two spatial aggregate queries and 128 deterministic point reads per publication',
    retention: 'all seven roots retained and SHA-256 checked against an independent typed-array oracle',
    memory: 'sampled owner-inclusive process-tree PSS with per-sample failure categories and sampler timing, plus owner arena allocation-prefix/capacity counters',
    limitations: [
      'Trusted read-only DedicatedWorkers; the shared WebAssembly.Memory remains physically writable.',
      'No renderer, frame-time or physical GPU measurement.',
      'PSS is sampled owner-inclusive process-tree attribution, not exact peak or production-only memory.',
      'Six paired rounds; p95 across correlated publication samples is descriptive, not a stable tail guarantee.',
      'Incomplete PSS samples remain missing; reason counts are diagnostic and are not used to impute or filter paired trials.',
    ],
  },
};

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function percentile(values, q) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)] : null;
}

function stats(values) {
  return {
    count: values.length,
    median: median(values),
    p95NearestRank: percentile(values, 0.95),
    min: values.length ? Math.min(...values) : null,
    max: values.length ? Math.max(...values) : null,
  };
}

async function runTrial(arm, round, warmup) {
  const stopSampler = startTreeSampler(100);
  let browser;
  let browserVersion;
  let value;
  let failure;
  try {
    browser = await launcher.launch({ headless: true });
    browserVersion = browser.version();
    const page = await browser.newPage();
    page.setDefaultTimeout(120000);
    page.setDefaultNavigationTimeout(30000);
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.runTrial === 'function');
    value = await page.evaluate(args => window.runTrial(args), { arm, readerCount });
    await page.close();
  } catch (error) {
    failure = error;
  } finally {
    if (browser) {
      try { await browser.close(); } catch (error) { failure ??= error; }
    }
  }
  const memory = await stopSampler();
  if (failure) throw failure;
  assert(value?.verified === true, 'trial did not complete full correctness verification');
  return {
    round,
    arm,
    warmup,
    browserVersion,
    ...value,
    memory: {
      intervalMs: memory.intervalMs,
      sampleCount: memory.sampleCount,
      completeSamples: memory.completeSamples,
      incompleteSamples: memory.incompleteSamples,
      completeness: memory.completeness,
      incompleteByReason: memory.incompleteByReason,
      sampleDurationMs: memory.sampleDurationMs,
      peakSampledPssKiB: memory.peakSampledProcessTreePssKiB,
      incompleteSampleDetails: memory.samples
        .filter(sample => sample.pssKiB === null)
        .map(sample => ({
          elapsedMs: sample.elapsedMs,
          wallStartMs: sample.wallStartMs,
          wallEndMs: sample.wallEndMs,
          durationMs: sample.durationMs,
          processCount: sample.processes,
          failures: sample.failures,
        })),
    },
  };
}

function summarizeArm(rows, arm) {
  const trials = rows.filter(row => row.arm === arm && !row.warmup);
  const groupWall = trials.flatMap(row => row.revisions.map(revision => revision.groupWallMs));
  const readerRoundTrips = trials.flatMap(row => row.revisions.flatMap(revision => revision.readerRoundTripMs));
  const readerService = trials.flatMap(row => row.revisions.flatMap(revision => revision.readerServiceMs));
  const ownerMutation = trials.flatMap(row => row.revisions.map(revision => revision.ownerMutationMs));
  const payload = trials.flatMap(row => row.revisions.map(revision => revision.payloadMs));
  const firstActionable = trials.map(row => row.firstReaderActionableMs);
  const allReaders = trials.map(row => row.firstAllReadersActionableMs);
  const workerReady = trials.map(row => row.workerReadyMs);
  const pss = trials.map(row => row.memory.peakSampledPssKiB).filter(Number.isFinite);
  const arenaUsed = trials.map(row => row.finalArena.usedBytes);
  const arenaCapacity = trials.map(row => row.finalArena.capacityBytes);
  const incompleteByReason = {};
  for (const trial of trials) {
    for (const [reason, count] of Object.entries(trial.memory.incompleteByReason)) {
      incompleteByReason[reason] = (incompleteByReason[reason] ?? 0) + count;
    }
  }
  return {
    trialCount: trials.length,
    pssSampleCount: trials.reduce((sum, trial) => sum + trial.memory.sampleCount, 0),
    pssCompleteSamples: trials.reduce((sum, trial) => sum + trial.memory.completeSamples, 0),
    pssIncompleteSamples: trials.reduce((sum, trial) => sum + trial.memory.incompleteSamples, 0),
    pssCompleteness: stats(trials.map(trial => trial.memory.completeness)),
    pssIncompleteByReason: incompleteByReason,
    pssSamplerDurationMs: stats(trials.map(trial => trial.memory.sampleDurationMs.max).filter(Number.isFinite)),
    firstReaderActionableMs: stats(firstActionable),
    allReadersFirstActionableMs: stats(allReaders),
    workerReadyMs: stats(workerReady),
    groupPublicationWallMs: stats(groupWall),
    perReaderRoundTripMs: stats(readerRoundTrips),
    perReaderServiceMs: stats(readerService),
    ownerMutationMs: stats(ownerMutation),
    payloadConstructionMs: stats(payload),
    peakSampledProcessTreePssKiB: stats(pss),
    ownerArenaUsedBytes: stats(arenaUsed),
    ownerArenaCapacityBytes: stats(arenaCapacity),
  };
}

try {
  for (const arm of ['shared', 'paged']) {
    const result = await runTrial(arm, -1, true);
    report.rows.push(result);
    writeFileSync(output, JSON.stringify(report, null, 2));
  }

  for (let round = 0; round < 6; round++) {
    const order = round % 2 === 0 ? ['shared', 'paged'] : ['paged', 'shared'];
    for (const arm of order) {
      const result = await runTrial(arm, round, false);
      report.rows.push(result);
      writeFileSync(output, JSON.stringify(report, null, 2));
    }
  }

  const measured = report.rows.filter(row => !row.warmup);
  const pairs = [];
  for (let round = 0; round < 6; round++) {
    const shared = measured.find(row => row.round === round && row.arm === 'shared');
    const paged = measured.find(row => row.round === round && row.arm === 'paged');
    assert(shared && paged, 'missing paired trial ' + round);
    const sharedGroup = median(shared.revisions.map(revision => revision.groupWallMs));
    const pagedGroup = median(paged.revisions.map(revision => revision.groupWallMs));
    pairs.push({
      round,
      firstActionableRatio: paged.firstReaderActionableMs / shared.firstReaderActionableMs,
      allReadersRatio: paged.firstAllReadersActionableMs / shared.firstAllReadersActionableMs,
      medianGroupPublicationRatio: pagedGroup / sharedGroup,
      groupPublicationWins: pagedGroup < sharedGroup,
      pssRatio: Number.isFinite(paged.memory.peakSampledPssKiB) && Number.isFinite(shared.memory.peakSampledPssKiB) && shared.memory.peakSampledPssKiB > 0
        ? paged.memory.peakSampledPssKiB / shared.memory.peakSampledPssKiB
        : null,
    });
  }
  report.summary = {
    shared: summarizeArm(report.rows, 'shared'),
    paged: summarizeArm(report.rows, 'paged'),
    pairedPagedOverShared: {
      firstActionableRatio: stats(pairs.map(pair => pair.firstActionableRatio)),
      allReadersRatio: stats(pairs.map(pair => pair.allReadersRatio)),
      medianGroupPublicationRatio: stats(pairs.map(pair => pair.medianGroupPublicationRatio)),
      groupPublicationWins: pairs.filter(pair => pair.groupPublicationWins).length,
      sampledPssRatio: stats(pairs.map(pair => pair.pssRatio).filter(Number.isFinite)),
      pairs,
    },
  };
  writeFileSync(output, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    engine,
    readerCount,
    summary: report.summary,
    verifiedTrials: report.rows.length,
    output,
  }));
} catch (error) {
  report.failure = { message: String(error?.message ?? error), stack: error?.stack };
  writeFileSync(output, JSON.stringify(report, null, 2));
  throw error;
} finally {
  server.close();
}
