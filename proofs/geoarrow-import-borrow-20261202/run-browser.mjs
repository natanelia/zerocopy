import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';
import { chromium, firefox, webkit } from 'playwright';

const browserName = process.argv[2] ?? 'chromium';
const output = process.argv[3] ?? 'geoarrow-browser-results/results.json';
const browserTypes = { chromium, firefox, webkit };
const browserType = browserTypes[browserName];
if (!browserType) throw new Error('Unsupported browser: ' + browserName);

const server = await createServer({
  configFile: false,
  root: process.cwd(),
  logLevel: 'error',
  optimizeDeps: { include: ['apache-arrow'] },
  server: {
    host: '127.0.0.1',
    port: 0,
    strictPort: false,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
});

let browser;
try {
  await server.listen();
  const address = server.httpServer.address();
  if (!address || typeof address === 'string') throw new Error('Vite server did not bind a TCP port');
  const origin = 'http://127.0.0.1:' + address.port;
  browser = await browserType.launch({ headless: true });
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(String(error)));
  await page.goto(origin + '/proofs/geoarrow-import-borrow-20261202/browser.html', {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForFunction(() => globalThis.__geoarrowProofDone === true, null, {
    timeout: 20 * 60 * 1000,
  });
  const result = await page.evaluate(() => globalThis.__geoarrowProofResult);
  if (pageErrors.length) throw new Error('Browser page errors: ' + pageErrors.join('\n'));
  if (result?.error) throw new Error(result.error + '\n' + (result.stack ?? ''));
  const report = {
    browserName,
    browserVersion: browser.version(),
    origin,
    commit: process.env.GITHUB_SHA ?? null,
    node: process.version,
    result,
  };
  mkdirSync(output.slice(0, output.lastIndexOf('/')) || '.', { recursive: true });
  writeFileSync(output, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    output,
    browserName,
    browserVersion: report.browserVersion,
    crossOriginIsolated: result.crossOriginIsolated,
    fixture: result.fixture,
    groups: result.groups.map(group => ({
      readers: group.readerCount,
      startupWallMs: group.startupWallMs,
      workerTableBuildMedianMs: group.workerTableBuildMedianMs,
      baseline: group.metrics.baseline,
      candidate: group.metrics.candidate,
      candidateOverBaseline: group.pairedRatios.candidateOverBaselineWorkerMedian.median,
      baselineAA: group.pairedRatios.baselineAAOverBaselineWorkerMedian.median,
      candidateAA: group.pairedRatios.candidateAAOverCandidateWorkerMedian.median,
      retainedBytes: group.retainedBeforeRevision.totalExtraBackingBytes,
      revisionRoots: group.revision.retainedAfter.map(item => item.roots),
    })),
  }, null, 2));
} finally {
  await browser?.close();
  await server.close();
}
