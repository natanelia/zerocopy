import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, sep, extname } from 'node:path';
import { createHash } from 'node:crypto';
import { chromium, firefox } from 'playwright';
import { startTreeSampler } from '../persistent-columnar-table-20261127/process-memory.mjs';
import { encodeRoads } from '../persistent-columnar-table-20261127/road-binary-input.mjs';

const [engine = 'chromium', readersText = '4', roundsText = '6', burstsText = '4',
  output = 'task-api-schema-road-cancel.json'] = process.argv.slice(2);
const launcher = { chromium, firefox }[engine];
assert(launcher, 'engine must be chromium or firefox');
const readers = Number(readersText), rounds = Number(roundsText), bursts = Number(burstsText);
assert([4, 8].includes(readers), 'readers must be four or eight');
assert(Number.isInteger(rounds) && rounds >= 4 && rounds <= 8, 'rounds must be 4..8');
assert(Number.isInteger(bursts) && bursts >= 3 && bursts <= 8, 'bursts must be 3..8');

const root = resolve('.');
const fixtureBytes = readFileSync(resolve(root, 'road-input/roads-100000.json'));
const fixtureSha256 = createHash('sha256').update(fixtureBytes).digest('hex');
assert.equal(fixtureSha256, 'f4ea04346be80ced7957d982ee7d891c0b18284a670bfc269aa9c8feb22654c7',
  'unexpected pinned road fixture');
const producerParseStart = performance.now();
const fixtureRows = JSON.parse(fixtureBytes.toString('utf8'));
const producerParseMs = performance.now() - producerParseStart;
const producerEncodeStart = performance.now();
const binary = Buffer.from(encodeRoads(fixtureRows));
const producerEncodeMs = performance.now() - producerEncodeStart;

const prefix = '/proofs/task-api-schema-road-cancel-20261202';
const schemaPrefix = '/proofs/persistent-columnar-table-20261127';
const server = createServer((request, response) => {
  response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  response.setHeader('Cache-Control', 'no-store');
  try {
    const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
    if (pathname === '/') {
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      return response.end('<!doctype html><title>Schema task cancellation proof</title>');
    }
    if (pathname === '/road-fixture.json') {
      response.setHeader('Content-Type', 'application/json; charset=utf-8');
      return response.end(fixtureBytes);
    }
    if (pathname === '/road-fixture.bin') {
      response.setHeader('Content-Type', 'application/octet-stream');
      return response.end(binary);
    }
    if (!pathname.startsWith(prefix + '/') && !pathname.startsWith(schemaPrefix + '/') &&
        !pathname.startsWith('/dist/')) {
      response.writeHead(404).end();
      return;
    }
    const file = resolve(root, '.' + pathname);
    if (!file.startsWith(root + sep)) {
      response.writeHead(403).end();
      return;
    }
    const extension = extname(file);
    const types = {
      '.mjs': 'text/javascript; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.wasm': 'application/wasm',
      '.json': 'application/json; charset=utf-8',
    };
    if (!types[extension]) {
      response.writeHead(404).end();
      return;
    }
    response.setHeader('Content-Type', types[extension]);
    response.end(readFileSync(file));
  } catch {
    response.writeHead(404).end();
  }
});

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
function summarize(results) {
  const arms = ['drain', 'drain-aa', 'poll', 'cancel'];
  const summary = { arms: {}, paired: {} };
  for (const arm of arms) {
    const trials = results.filter(item => item.arm === arm);
    const bursts = trials.flatMap(item => item.bursts);
    const metric = key => ({
      median: median(bursts.map(item => item[key])),
      p95: quantile(bursts.map(item => item[key]), 0.95),
    });
    summary.arms[arm] = {
      coldFirstActionableMs: {
        median: median(trials.map(item => item.firstActionableMs)),
        p95: quantile(trials.map(item => item.firstActionableMs), 0.95),
      },
      ownerBuildMs: { median: median(trials.map(item => item.ownerBuildMs)),
        p95: quantile(trials.map(item => item.ownerBuildMs), 0.95) },
      workerStartMs: { median: median(trials.map(item => item.workerStartMs)),
        p95: quantile(trials.map(item => item.workerStartMs), 0.95) },
      initialQueryMs: { median: median(trials.map(item => item.initialQueryMs)),
        p95: quantile(trials.map(item => item.initialQueryMs), 0.95) },
      firstUsefulMs: metric('firstUsefulMs'),
      allUsefulMs: metric('allUsefulMs'),
      installMs: metric('installMs'),
      settlementMs: metric('settlementMs'),
      cancelToSettledMs: metric('cancelToSettledMs'),
      oldServiceMs: metric('oldServiceMs'),
      finalServiceMs: metric('finalServiceMs'),
      obsoleteRowsVisited: metric('obsoleteRowsVisited'),
      totalRowsVisited: metric('totalRowsVisited'),
      arenaUsedBytes: median(bursts.map(item => item.arenaUsedBytes)),
      retainedRootChecks: trials.reduce((sum, item) => sum + item.retainedRootChecks, 0),
    };
  }
  function paired(numerator, denominator, key) {
    const ratios = [];
    for (let round = 0; round < rounds; round++) {
      const a = results.find(item => item.arm === numerator && item.round === round);
      const b = results.find(item => item.arm === denominator && item.round === round);
      if (!a || !b) throw new Error('incomplete paired round');
      ratios.push(median(a.bursts.map(item => item[key])) /
        median(b.bursts.map(item => item[key])));
    }
    return { medianRatio: median(ratios), wins: ratios.filter(value => value < 1).length, rounds: ratios };
  }
  function pairedTrial(numerator, denominator, key) {
    const ratios = [];
    for (let round = 0; round < rounds; round++) {
      const a = results.find(item => item.arm === numerator && item.round === round);
      const b = results.find(item => item.arm === denominator && item.round === round);
      if (!a || !b) throw new Error('incomplete paired round');
      ratios.push(a[key] / b[key]);
    }
    return { medianRatio: median(ratios), wins: ratios.filter(value => value < 1).length, rounds: ratios };
  }
  for (const key of ['firstUsefulMs', 'allUsefulMs', 'settlementMs',
    'cancelToSettledMs', 'obsoleteRowsVisited']) {
    summary.paired['cancelVsDrain.' + key] = paired('cancel', 'drain', key);
    summary.paired['drainAAVsDrain.' + key] = paired('drain-aa', 'drain', key);
  }
  for (const key of ['oldServiceMs', 'allUsefulMs', 'settlementMs']) {
    summary.paired['pollVsDrain.' + key] = paired('poll', 'drain', key);
  }
  summary.paired['cancelVsDrain.firstActionableMs'] =
    pairedTrial('cancel', 'drain', 'firstActionableMs');
  return summary;
}

await new Promise((resolveListen, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    server.removeListener('error', reject);
    resolveListen();
  });
});
const url = 'http://127.0.0.1:' + server.address().port;
const browser = await launcher.launch({ headless: true });
let memory;
try {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(url);
    const stopMemory = startTreeSampler(100);
    let raw;
    try {
      raw = await page.evaluate(async input => {
        const module = await import(input.prefix + '/page.mjs');
        return module.run(input.readers, input.rounds, input.bursts);
      }, { prefix, readers, rounds, bursts });
    } finally {
      memory = await stopMemory();
    }
    assert.equal(raw.verified, true);
    assert.equal(raw.results.length, rounds * 4);
    for (const arm of ['drain', 'drain-aa', 'poll', 'cancel']) {
      assert.equal(raw.results.filter(item => item.arm === arm).length, rounds);
    }
    const report = {
      engine,
      browserVersion: browser.version(),
      readers,
      rows: 100000,
      blockRows: 256,
      rounds,
      burstsPerRound: bursts,
      fixture: {
        source: '2025 TIGER/Line Los Angeles County roads',
        rows: fixtureRows.length,
        jsonBytes: fixtureBytes.byteLength,
        binaryBytes: binary.byteLength,
        jsonSha256: fixtureSha256,
        producerParseMs,
        producerEncodeMs,
        pageFixtureLoadMs: raw.fixtureLoadMs,
        pageBinaryDecodeMs: raw.decodeMs,
      },
      armOrders: raw.armOrders,
      results: raw.results,
      summary: summarize(raw.results),
      sampledProcessTreePss: memory,
      verified: true,
      limitations: [
        'The worker task state is a small SharedMap used for the task protocol; the schema arena is attached as a SharedArrayBuffer payload and queried by the existing compiled columnar reader.',
        'PSS is sampled across the Node fixture host, browser and workers for the entire matrix; it is not per-arm, product-only, exact peak or arena bytes.',
        'The proof measures CPU-side scan and task latency; it does not measure GPU work, rendering or physical frame time.',
        'The proof uses a deterministic pause after the first 256-row block; it validates cancellation boundaries, not arbitrary cancellation arrival distributions.',
      ],
    };
    writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({
      engine, browserVersion: browser.version(), readers, rows: 100000,
      rounds, burstsPerRound: bursts, verified: true,
      summary: report.summary,
      sampledProcessTreePeakPssKiB: memory.peakSampledPssKiB,
      completeMemorySamples: memory.completeSamples,
      incompleteMemorySamples: memory.incompleteSamples,
    }));
  } finally {
    await context.close();
  }
} catch (error) {
  writeFileSync(output, JSON.stringify({
    engine, readers, rows: 100000, fixtureSha256, verified: false,
    failure: { message: String(error), stack: error?.stack ?? null },
    sampledProcessTreePss: memory ?? null,
  }, null, 2) + '\n');
  throw error;
} finally {
  await browser.close();
  await new Promise(resolveClose => server.close(resolveClose));
}
