import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, sep, extname } from 'node:path';
import { createHash } from 'node:crypto';
import { chromium, firefox } from 'playwright';
import { encodeRoads } from '../persistent-columnar-table-20261127/road-binary-input.mjs';

const build = spawnSync('bun', ['run', 'proofs/columnar-fresh-arena-lifecycle-20261207/build-arena-browser.mjs'], { encoding: 'utf8' });
if (build.status !== 0) throw new Error('proof Arena bundle failed: ' + (build.stderr || build.stdout));

const [engine = 'chromium', output = 'lifecycle-results.json'] = process.argv.slice(2);
const launcher = { chromium, firefox }[engine];
assert(launcher, 'engine must be chromium or firefox');
const root = resolve('.');
const fixtureBytes = readFileSync('road-input/roads-100000.json');
const fixtureSha = createHash('sha256').update(fixtureBytes).digest('hex');
assert.equal(fixtureSha, 'f4ea04346be80ced7957d982ee7d891c0b18284a670bfc269aa9c8feb22654c7');
const rows = JSON.parse(fixtureBytes);
const binary = Buffer.from(encodeRoads(rows));
const prefix = '/proofs/columnar-fresh-arena-lifecycle-20261207';
const server = createServer((request, response) => {
  response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  response.setHeader('Cache-Control', 'no-store');
  try {
    const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
    if (pathname === '/') {
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      return response.end('<!doctype html><title>Fresh arena lifecycle qualification</title>');
    }
    if (pathname === '/road-fixture.json') {
      response.setHeader('Content-Type', 'application/json; charset=utf-8');
      return response.end(fixtureBytes);
    }
    if (pathname === '/road-fixture.bin') {
      response.setHeader('Content-Type', 'application/octet-stream');
      return response.end(binary);
    }
    if (!pathname.startsWith(prefix + '/') &&
        !pathname.startsWith('/proofs/column-allocation-diagnostic-20261206/') &&
        !pathname.startsWith('/proofs/persistent-columnar-table-20261127/') &&
        !pathname.startsWith('/dist/')) {
      response.writeHead(404).end();
      return;
    }
    const file = resolve(root, '.' + pathname);
    if (!file.startsWith(root + sep)) return response.writeHead(403).end();
    const types = { '.mjs': 'text/javascript; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm',
      '.json': 'application/json; charset=utf-8' };
    const type = types[extname(file)];
    if (!type) return response.writeHead(404).end();
    response.setHeader('Content-Type', type);
    response.end(readFileSync(file));
  } catch {
    response.writeHead(404).end();
  }
});

await new Promise((resolveListen, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    server.removeListener('error', reject);
    resolveListen();
  });
});
const browser = await launcher.launch({ headless: true });
let report;
try {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(600000);
    await page.goto('http://127.0.0.1:' + server.address().port);
    report = await page.evaluate(async () => {
      const module = await import('/proofs/columnar-fresh-arena-lifecycle-20261207/page.mjs');
      return module.run();
    });
  } finally {
    await context.close();
  }
} catch (error) {
  report = { published: false, verifiedRows: 0,
    failure: { name: error?.name ?? 'Error', message: String(error?.message ?? error),
      stack: error?.stack ?? null } };
} finally {
  await browser.close();
  await new Promise(resolveClose => server.close(resolveClose));
}
writeFileSync(output, JSON.stringify({ engine, browserVersion: browser.version(),
  fixtureSha256: fixtureSha, ...report }, null, 2) + '\n');
console.log(JSON.stringify({ engine, published: report.published,
  control: report.control && { verifiedRows: report.control.verifiedRows,
    aggregateArenaUsedBytes: report.control.aggregateArenaUsedBytes,
    aggregateArenaCapacityBytes: report.control.aggregateArenaCapacityBytes,
    uniqueArenaCount: report.control.uniqueArenaCount },
  candidate: report.candidate && { verifiedRows: report.candidate.verifiedRows,
    aggregateArenaUsedBytes: report.candidate.aggregateArenaUsedBytes,
    aggregateArenaCapacityBytes: report.candidate.aggregateArenaCapacityBytes,
    uniqueArenaCount: report.candidate.uniqueArenaCount },
  failure: report.failure ?? null }));
assert.equal(report.published, true, 'browser lifecycle qualification failed; see artifact');
assert.equal(report.control.verifiedRows, 800000);
assert.equal(report.candidate.verifiedRows, 800000);
