import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, sep, extname } from 'node:path';
import { chromium, firefox } from 'playwright';

const [output = 'worker-task-columnar-cancel.json', engine = 'chromium', readersText = '4'] = process.argv.slice(2);
const launcher = { chromium, firefox }[engine];
assert(launcher, 'engine must be chromium or firefox');
const readers = Number(readersText);
assert(readers === 4 || readers === 8, 'readers must be four or eight');

const root = resolve('.');
const prefix = '/proofs/worker-task-columnar-cancellation';
const server = createServer((request, response) => {
  response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  response.setHeader('Cache-Control', 'no-store');
  try {
    const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
    if (pathname === '/') {
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      return response.end('<!doctype html><title>Columnar task cancellation proof</title>');
    }
    if (!pathname.startsWith(prefix + '/') && !pathname.startsWith('/dist/')) {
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

function percentile(values, quantile) {
  const sorted = values.filter(Number.isFinite).slice().sort((a, b) => a - b);
  if (!sorted.length) return null;
  return sorted[Math.max(0, Math.ceil(sorted.length * quantile) - 1)];
}

function summarize(results) {
  const arms = ['drain', 'drain-aa', 'poll', 'cancel'];
  const summary = { arms: {}, paired: {} };
  for (const arm of arms) {
    const trials = results.filter(item => item.arm === arm);
    const samples = trials.flatMap(item => item.bursts);
    const metric = key => ({
      median: median(samples.map(item => item[key])),
      p95: percentile(samples.map(item => item[key]), 0.95),
    });
    summary.arms[arm] = {
      firstUsefulMs: metric('firstUsefulMs'),
      allUsefulMs: metric('allUsefulMs'),
      settlementMs: metric('settlementMs'),
      cancelToSettledMs: metric('cancelToSettledMs'),
      oldServiceMs: metric('oldServiceMs'),
      finalServiceMs: metric('finalServiceMs'),
      obsoleteRowsVisited: metric('obsoleteRowsVisited'),
      totalRowsVisited: metric('totalRowsVisited'),
      setupMs: median(trials.map(item => item.setupMs)),
    };
  }

  function paired(numerator, denominator, key) {
    const ratios = [];
    for (let round = 0; round < 6; round++) {
      const a = results.find(item => item.arm === numerator && item.round === round);
      const b = results.find(item => item.arm === denominator && item.round === round);
      if (!a || !b) throw new Error('incomplete paired round');
      ratios.push(median(a.bursts.map(item => item[key])) / median(b.bursts.map(item => item[key])));
    }
    return {
      medianRatio: median(ratios),
      wins: ratios.filter(value => value < 1).length,
      rounds: ratios,
    };
  }

  for (const key of ['firstUsefulMs', 'allUsefulMs', 'settlementMs', 'cancelToSettledMs', 'obsoleteRowsVisited']) {
    summary.paired['cancelVsDrain.' + key] = paired('cancel', 'drain', key);
    summary.paired['drainAAVsDrain.' + key] = paired('drain-aa', 'drain', key);
  }
  for (const key of ['oldServiceMs', 'allUsefulMs', 'settlementMs']) {
    summary.paired['pollVsDrain.' + key] = paired('poll', 'drain', key);
  }
  return summary;
}

await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen));
const url = 'http://127.0.0.1:' + server.address().port;
const browser = await launcher.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.goto(url);
  let raw;
  try {
    raw = await page.evaluate(async input => {
      const module = await import(input.prefix + '/page.mjs');
      return module.run(input.readers, 6);
    }, { prefix, readers });
  } catch (error) {
    writeFileSync(output, JSON.stringify({
      engine, browserVersion: browser.version(), rows: 100000, readers,
      verified: false, failure: { message: String(error), stack: error?.stack ?? null }
    }, null, 2));
    throw error;
  }
  const summary = raw.verified ? summarize(raw.results) : null;
  const report = {
    engine,
    browserVersion: browser.version(),
    rows: raw.rows,
    readers,
    blockRows: raw.blockRows,
    measuredRounds: raw.measuredRounds,
    burstsPerRound: raw.burstsPerRound,
    armOrders: raw.armOrders,
    results: raw.results,
    failure: raw.failure,
    summary,
    verified: raw.verified,
  };
  writeFileSync(output, JSON.stringify(report, null, 2));
  if (!raw.verified) {
    throw new Error('columnar cancellation proof failed: ' + JSON.stringify(raw.failure));
  }
  assert.equal(raw.results.length, 24);
  console.log(JSON.stringify({
    engine,
    browserVersion: browser.version(),
    rows: raw.rows,
    readers,
    verified: true,
    summary,
  }));
} finally {
  await browser.close();
  await new Promise(resolveClose => server.close(resolveClose));
}
