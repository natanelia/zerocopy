/** Real product-catalog workers, equivalent answers, lifecycle, export and visual checks. */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
import { createPreview } from '../serve.mjs';
import { formatMilliseconds, compareElapsed } from '../assets/catalog-timings.mjs';
import { READ_CASES } from '../assets/catalog-read-workloads.mjs';
import { READ_PHASES } from '../assets/catalog-benchmark-results.mjs';
const meta = JSON.parse(readFileSync(new URL('../_site/build.json', import.meta.url)));
const artifacts = process.env.BROWSER_ARTIFACTS_DIR || fileURLToPath(new URL('../artifacts/', import.meta.url)); mkdirSync(artifacts, { recursive: true });
const server = createPreview({ base: meta.base });
// Fault injection belongs to this test server. Enabling browser interception
// after hundreds of short-lived workers can wait on stale Chromium targets.
// Keep normal responses unchanged and toggle only the requested metadata fault.
let overrideBuildMetadata = false;
const moduleRequests = new Map();
const requestListeners = server.listeners('request');
assert.equal(requestListeners.length, 1, 'Expected one preview request handler');
const [serveRequest] = requestListeners;
server.removeListener('request', serveRequest);
server.on('request', (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (path.startsWith(meta.base + 'investigation-benchmark/') && /\.m?js$/.test(path)) {
    moduleRequests.set(path, (moduleRequests.get(path) ?? 0) + 1);
  }
  if (overrideBuildMetadata && path === meta.base + 'build.json') {
    response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store',
      'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' });
    response.end(JSON.stringify({ ...meta, sourceCommit: 'f'.repeat(40) }));
    return;
  }
  Reflect.apply(serveRequest, server, [request, response]);
});
server.listen(0, '127.0.0.1'); await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;
async function bounded(promise, timeoutMs, label) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} exceeded ${timeoutMs} ms`)), timeoutMs);
    })]);
  } finally { clearTimeout(timer); }
}
async function downloadJSON(download, label) {
  const path = await bounded(download.path(), 20000, `${label} download completion`);
  assert.equal(typeof path, 'string', `${label} download must have a local file`);
  return JSON.parse(readFileSync(path, 'utf8'));
}
// A normal navigation restores the template placeholder; bfcache can restore
// the cleared stopped page. Both must have no record data or active session.
async function assertEmptySession(page, panels) {
  await page.locator('#feature-load:not([disabled])').waitFor();
  for (const id of ['feature-stop', 'feature-id', 'feature-query', 'feature-view', 'feature-edit', 'feature-phase']) {
    assert.equal(await page.locator(`#${id}`).isDisabled(), true, `${id} must be disabled after navigation`);
  }
  assert.equal(await page.locator('#feature-count').isDisabled(), false);
  assert.equal(await page.locator('#feature-detail').innerText(), 'No product loaded.');
  assert.equal(await page.locator('#feature-revision').innerText(), '—');
  assert.equal(await page.locator('#feature-view-label').innerText(), '—');
  for (const field of ['found', 'invalid', 'unavailable', 'read', 'build', 'handoff', 'update', 'timing']) {
    assert.deepEqual(await page.locator(`[data-${field}]`).allTextContents(), Array(panels).fill('—'));
  }
  assert.deepEqual(await page.locator('[data-checked]').allTextContents(), Array(panels).fill('No result yet'));
  assert.equal(await page.locator('[data-timing][data-elapsed-ms]').count(), 0);
  assert.deepEqual(await page.locator('[data-read-context]').allTextContents(), Array(panels).fill('No completed read yet.'));
  assert.deepEqual(await page.locator('[data-delta]').allTextContents(), Array(panels).fill('Run an operation to compare.'));
  assert.match(await page.locator('#feature-status').innerText(), /^(Load the sample to start the workers\.|Stopped\. Owner and reader workers are terminated\. Load a new session to continue\.)$/);
  const rows = page.locator('#feature-rows tr'), count = await rows.count();
  assert.ok(count <= 1, 'No result rows may survive navigation');
  assert.equal(await rows.locator('button').count(), 0, 'No stale record action may survive navigation');
  if (count) {
    assert.equal(await rows.innerText(), 'Load products to inspect the catalog.');
    assert.equal(await rows.locator('td[colspan="5"]').count(), 1);
    assert.equal(await rows.locator('td').count(), 1, 'The placeholder is the only cell');
  }
}
async function assertTimings(page, phase) {
  await page.waitForFunction(() => !document.querySelector('#feature-phase').disabled);
  assert.equal(await page.locator('#feature-phase').inputValue(), phase);
  const entries = await page.locator('[data-feature-kind]').evaluateAll(panels => panels.map(panel => ({
    kind: panel.dataset.featureKind,
    value: Number(panel.querySelector('[data-timing]').dataset.elapsedMs),
    text: panel.querySelector('[data-timing]').textContent,
    operation: panel.querySelector('[data-timing]').dataset.operation,
    delta: panel.querySelector('[data-delta]').textContent,
    width: parseFloat(panel.querySelector('.feature-timing-fill').style.width),
    context: panel.querySelector('[data-timing-context]').textContent,
  })));
  assert.equal(new Set(entries.map(entry => entry.operation)).size, 1);
  assert.ok(entries.every(entry => entry.operation.startsWith(phase + ':') && Number.isFinite(entry.value) && entry.value >= 0));
  assert.equal(new Set(entries.map(entry => entry.context)).size, 1);
  const native = entries.find(entry => entry.kind === 'native').value;
  const maximum = Math.max(...entries.map(entry => entry.value));
  for (const entry of entries) {
    assert.equal(entry.text, formatMilliseconds(entry.value));
    assert.ok(Math.abs(entry.width - (maximum > 0 ? entry.value / maximum * 100 : 0)) < .001, 'Bars reflect unrounded times on a common scale');
    const comparison = compareElapsed(entry.value, native);
    assert.equal(entry.delta, entry.kind === 'native' ? 'Native baseline · this run' : comparison === '—' ? 'Relative comparison unavailable at this precision.' : `${comparison}. Native: ${formatMilliseconds(native)}.`);
  }
}
const browserNames = process.env.FEATURE_BROWSERS?.split(',') || ['chromium', 'webkit'];
// Each engine now runs 189 fresh-worker samples plus the retained catalog/lifecycle checks.
const gateTimeoutMs = browserNames.length * 300000;
const deadline = setTimeout(() => { console.error(`Feature browser gate exceeded ${gateTimeoutMs / 1000} seconds`); process.exit(1); }, gateTimeoutMs); deadline.unref();
try {
  for (const name of browserNames) {
    assert.ok(['chromium', 'firefox', 'webkit'].includes(name));
    const browser = await ({ chromium, firefox, webkit })[name].launch({ headless: true, ...(name === 'chromium' && process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE, args: ['--no-sandbox'] } : {}) });
    let activePage, recordDiagnostic, engineFailure;
    try {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
      const page = activePage = await context.newPage(), errors = [], diagnostics = [];
      const record = (entry, source = page) => {
        diagnostics.push({ at: new Date().toISOString(), page: source.url(), ...entry });
        writeFileSync(`${artifacts}/feature-events-${name}.json`, JSON.stringify(diagnostics, null, 2));
      };
      recordDiagnostic = record;
      const observe = observed => {
        observed.on('pageerror', error => { errors.push(error.message); record({ type: 'pageerror', message: error.message, stack: error.stack }, observed); });
        observed.on('requestfailed', request => record({ type: 'requestfailed', url: request.url(), resource: request.resourceType(), failure: request.failure() }, observed));
        observed.on('response', response => { if (response.status() >= 400) record({ type: 'response', url: response.url(), status: response.status() }, observed); });
        observed.on('framenavigated', frame => { if (frame === observed.mainFrame()) record({ type: 'navigation', url: frame.url() }, observed); });
        observed.on('worker', worker => { record({ type: 'worker-start', url: worker.url() }, observed); worker.on('close', () => record({ type: 'worker-close', url: worker.url() }, observed)); });
      };
      observe(page);
      page.setDefaultTimeout(20000);
      const artRequests = [];
      const watchCity = request => { if (request.url().includes('/singapore-relief')) artRequests.push(request.url()); };
      page.on('request', watchCity);
      await page.goto(origin + meta.base);
      const demoSummary = page.locator('#singapore-demo summary');
      await demoSummary.focus();
      assert.equal(await page.locator('.city-relief').count(), 0);
      assert.deepEqual(artRequests, []);
      await demoSummary.press('Enter');
      await page.locator('.city-relief').evaluate(image => image.decode());
      assert.ok(artRequests.length > 0);
      await page.getByRole('button', { name: 'Next step' }).press('Enter');
      assert.match(await page.locator('.city-step [role="status"]').innerText(), /school demand/);
      await demoSummary.press('Enter');
      page.off('request', watchCity);
      assert.equal(await page.getByRole('link', { name: 'Try the product catalog' }).getAttribute('href'), meta.base + 'compare/');
      await page.getByRole('link', { name: 'Try the product catalog' }).click();
      await page.locator('#feature-load:not([disabled])').waitFor();
      assert.equal(new URL(page.url()).pathname, meta.base + 'compare/');
      await page.goto(origin + meta.base + 'explorer/?source=legacy#main');
      await page.waitForURL(origin + meta.base + 'compare/?source=legacy#main');
      for (const route of ['compare/']) {
        record({ type: 'phase', name: `feature lifecycle: ${route}` });
        await page.goto(origin + meta.base + route); await page.locator('#feature-load:not([disabled])').waitFor();
        await page.locator('#feature-count').selectOption('1000'); await page.locator('#feature-load').click();
        await page.waitForFunction(() => document.querySelector('#feature-status').textContent.startsWith('Loaded and verified'));
        const panels = 4;
        assert.equal(await page.locator('[data-feature-kind]').count(), panels);
        assert.deepEqual(await page.locator('[data-found]').allTextContents(), Array(panels).fill('910 / 1000'));
        assert.match(await page.locator('#feature-detail').innerText(), /"priceCents": 0/);
        await assertTimings(page, 'read');
        assert.match(await page.locator('#feature-timing-context').innerText(), /First read.*current revision 0/);
        assert.equal(await page.locator('.feature-correctness[open]').count(), 0);
        await page.locator('.feature-correctness summary').first().focus(); await page.keyboard.press('Enter');
        assert.equal(await page.locator('.feature-correctness[open]').count(), 1);
        await page.keyboard.press('Enter'); assert.equal(await page.locator('.feature-correctness[open]').count(), 0);
        for (const phase of ['build', 'handoff']) {
          await page.locator('#feature-phase').selectOption(phase); await assertTimings(page, phase);
          assert.match(await page.locator('#feature-timing-context').innerText(), /Initial load.*revision 0/);
        }
        await page.locator('#feature-phase').selectOption('update');
        assert.deepEqual(await page.locator('[data-timing]').allTextContents(), Array(4).fill('—'));
        assert.equal(await page.locator('[data-timing][data-elapsed-ms]').count(), 0);

        await page.locator('#feature-edit').click();
        await page.waitForFunction(() => document.querySelector('#feature-revision').textContent === '1');
        assert.match(await page.locator('#feature-detail').innerText(), /"priceCents": 2500/);
        assert.deepEqual(await page.locator('[data-unavailable]').allTextContents(), Array(panels).fill('100'));
        await assertTimings(page, 'update');
        assert.match(await page.locator('#feature-timing-context').innerText(), /Replaced 100 products.*current revision 1/);
        await page.locator('#feature-phase').selectOption('build'); await assertTimings(page, 'build');
        assert.match(await page.locator('#feature-timing-context').innerText(), /Initial load.*revision 0/);
        assert.deepEqual(await page.locator('[data-checked]').allTextContents(), Array(4).fill('Latest read verified · 2 worker replies'));
        for (const text of await page.locator('[data-read-context]').allTextContents()) assert.match(text, /Latest read.*current revision 1.*selected product\/000000/);
        await page.locator('#feature-view').selectOption('initial');
        await page.waitForFunction(() => document.querySelector('#feature-view-label').textContent === 'Initial · revision 0');
        await assertTimings(page, 'read');
        assert.match(await page.locator('#feature-timing-context').innerText(), /retained revision 0/);
        for (const text of await page.locator('[data-read-context]').allTextContents()) assert.match(text, /Latest read.*retained revision 0.*selected product\/000000/);
        assert.match(await page.locator('#feature-detail').innerText(), /"priceCents": 0/);
        await page.locator('#feature-edit').click();
        await page.waitForFunction(() => document.querySelector('#feature-revision').textContent === '2');
        assert.match(await page.locator('#feature-detail').innerText(), /"revision": 0/);
        await page.locator('#feature-view').selectOption('current');
        await page.waitForFunction(() => document.querySelector('#feature-view-label').textContent === 'Current · revision 2');
        assert.match(await page.locator('#feature-detail').innerText(), /"revision": 2/);
        await page.locator('#feature-id').fill('product/099999'); await page.locator('#feature-query').click();
        await page.waitForFunction(() => document.querySelector('#feature-detail').textContent.startsWith('No record for'));
        assert.deepEqual(await page.locator('[data-found]').allTextContents(), Array(panels).fill('909 / 1000'));
        await page.locator('#feature-id').fill('product/000000'); await page.locator('#feature-query').click();
        await page.waitForFunction(() => document.querySelector('#feature-detail').textContent.includes('"id": "product/000000"'));
        await assertTimings(page, 'read');
        const pending = await page.evaluate(() => {
          document.querySelector('#feature-query-form').requestSubmit();
          return { times: [...document.querySelectorAll('[data-timing]')].map(node => node.textContent), raw: document.querySelectorAll('[data-timing][data-elapsed-ms]').length, disabled: document.querySelector('#feature-phase').disabled };
        });
        assert.deepEqual(pending, { times: Array(4).fill('—'), raw: 0, disabled: true });
        await assertTimings(page, 'read');
        await page.screenshot({ path: `${artifacts}/feature-${route.slice(0, -1)}-${name}-desktop.png`, fullPage: true });
        await page.locator('#feature-stop').click(); await page.locator('#feature-load:not([disabled])').waitFor();
        assert.equal(await page.locator('#feature-rows tr').count(), 0);
        await page.locator('#feature-load').dblclick();
        await page.waitForFunction(() => document.querySelector('#feature-status').textContent.startsWith('Loaded and verified'));
        await page.goto(origin + meta.base + 'docs/catalog/'); await page.goBack();
        await assertEmptySession(page, panels);
        await page.goto(origin + meta.base + 'docs/catalog/'); await page.goto(origin + meta.base + route);
        await page.locator('#feature-load:not([disabled])').waitFor(); await page.locator('#feature-count').selectOption('1000'); await page.locator('#feature-load').click();
        await page.waitForFunction(() => document.querySelector('#feature-status').textContent.startsWith('Loaded and verified'));
        await page.goBack(); await page.goForward();
        await assertEmptySession(page, panels);
      }
      record({ type: 'phase', name: '100k product catalog' });
      await page.goto(origin + meta.base + 'compare/'); await page.locator('#feature-load:not([disabled])').waitFor();
      await page.locator('#feature-count').selectOption('100000'); await page.locator('#feature-load').click();
      await page.waitForFunction(() => document.querySelector('#feature-status').textContent.startsWith('Loaded and verified'), undefined, { timeout: 60000 });
      assert.deepEqual(await page.locator('[data-found]').allTextContents(), Array(4).fill('910 / 1000'));
      await page.locator('#feature-edit').click(); await page.waitForFunction(() => document.querySelector('#feature-revision').textContent === '1');
      await page.locator('#feature-view').selectOption('initial'); await page.waitForFunction(() => document.querySelector('#feature-view-label').textContent === 'Initial · revision 0');
      assert.match(await page.locator('#feature-detail').innerText(), /"priceCents": 0/);
      await page.locator('#feature-stop').click(); await page.locator('#feature-load:not([disabled])').waitFor();
      record({ type: 'phase', name: 'complete benchmark and export' });
      const setupRequests = [], observeSetup = request => setupRequests.push(request.url());
      page.on('request', observeSetup);
      await page.goto(origin + meta.base + 'investigation-benchmark/'); await page.locator('#feature-run:not([disabled])').waitFor();
      page.off('request', observeSetup);
      assert.equal(setupRequests.filter(url => url.includes('/library/')).length, 0, 'Passive benchmark setup does not load library/Wasm files');
      assert.match(await page.locator('#feature-build-identity').innerText(), /metadata checked · files verified when you run/);
      const caseIds = ['shared', 'native-full', 'immutable-full', 'immer-full', 'native-incremental', 'immutable-incremental', 'immer-incremental'];
      const baselineIds = ['shared', 'native-incremental', 'immutable-incremental', 'immer-incremental'];
      const editedPhases = ['editPublicationMs', 'updatePublicationMs'];
      const allPhases = ['generationMs', 'constructionMs', 'publicationMs', 'firstQueryMs', 'repeatQueryMs', 'updateMs', ...editedPhases, 'updatedQueryMs'];
      assert.equal((await page.locator('h1').innerText()).replace(/\s+/g, ' ').trim(), 'Worker benchmarks');
      assert.equal(await page.locator('.feature-benchmark-preview, [data-preview-case], #feature-preview-status').count(), 0, 'No preview panel or placeholder bars');
      assert.equal(await page.locator('#feature-benchmark-results').innerText(), '', 'Charts appear only after a completed run');
      moduleRequests.clear();
      await page.locator('#feature-count').selectOption('1000'); await page.locator('#feature-run').click();
      await page.waitForFunction(() => document.querySelector('#feature-benchmark-status').textContent.startsWith('Complete.'), undefined, { timeout: 240000 });
      for (const [path] of meta.workerModules) {
        assert.equal(moduleRequests.get(meta.base + 'investigation-benchmark/' + path), 1, path + ' fetched once for all samples');
      }
      const downloadPromise = page.waitForEvent('download'); await page.locator('#feature-export').click(); const download = await downloadPromise;
      const suite = await downloadJSON(download, 'completed benchmark');
      // Preserve the run even if a later presentation assertion fails.
      writeFileSync(`${artifacts}/feature-benchmark-${name}.json`, JSON.stringify(suite, null, 2));
      const raw = suite.legacy;
      assert.equal(suite.schema, 'zerocopy-product-catalog-browser/v5');
      assert.equal(suite.status, 'complete');
      assert.equal(suite.raw.length, READ_CASES.length * 9); assert.equal(suite.raw.filter(item => !item.warmup).length, READ_CASES.length * 7);
      assert.equal(suite.execution.length, (READ_CASES.length + caseIds.length) * 9); assert.equal(suite.failures.length, 0);
      assert.equal(suite.buildIdentity.sourceCommit, meta.sourceCommit);
      assert.equal(suite.assetVerification.verified, true);
      assert.deepEqual(suite.assetVerification.libraryFilesSHA256, meta.libraryFilesSHA256);
      assert.deepEqual(suite.assetVerification.benchmarkFilesSHA256, meta.benchmarkFilesSHA256);
      assert.deepEqual(suite.assetVerification.vendorFilesSHA256, meta.vendorFilesSHA256);
      assert.equal(suite.identityStatus, 'verified');
      assert.deepEqual(suite.cases, READ_CASES);
      for (const item of READ_CASES) {
        const samples = suite.raw.filter(sample => sample.caseId === item.id);
        assert.equal(samples.length, 9); assert.equal(samples.filter(sample => sample.warmup).length, 2);
        for (const phase of READ_PHASES) {
          const sorted = samples.filter(sample => !sample.warmup).map(sample => sample[phase]).sort((a, b) => a - b);
          assert.equal(suite.summary[item.id][phase].median, sorted[3], `${item.id}/${phase}: reproduce median from raw data`);
        }
        for (const sample of samples) {
          if (item.kind === 'records') {
            assert.equal(sample.publication.initial.totalRecords, 0);
            assert.equal(sample.publication.edit.totalRecords, 0);
          }
          assert.equal(sample.api, item.api); assert.equal(sample.freeze, item.freeze);
          assert.equal(sample.constructionToFirstAnswerMs, sample.constructionMs + sample.publicationMs + sample.firstRoundTripMs);
          for (const [query, phase] of [['first', 'firstQueryMs'], ['repeat', 'repeatQueryMs'], ['updated', 'updatedQueryMs'], ['retained', 'retainedQueryMs']]) {
            assert.equal(sample.readerTimings[query].length, 2);
            assert.equal(sample[phase], Math.max(...sample.readerTimings[query]));
            assert.equal(sample.verification[query].length, 2);
            assert.ok(sample.verification[query].every(check => check.passed && check.found === 910 && check.missing === 90 && check.idsFieldsCountsMissesAndOrder));
          }
        }
      }
      for (const section of await page.locator('.benchmark-read-group').all()) {
        const phase = await section.getAttribute('data-phase');
        assert.ok(READ_PHASES.includes(phase), `rendered read phase ${phase} is summarized`);
        for (const row of await section.locator('[data-case]').all()) {
          const id = await row.getAttribute('data-case');
          assert.equal(await row.locator('.feature-timing-value').textContent(), `${suite.summary[id][phase].median.toFixed(2)} ms`);
          assert.equal(await row.locator('code.benchmark-api').textContent(), READ_CASES.find(item => item.id === id).api);
        }
      }
      assert.equal(raw.workload, 'product-catalog');
      assert.equal(raw.schema, 'zerocopy-product-catalog-browser/v3'); assert.equal(raw.raw.length, 63); assert.equal(raw.raw.filter(record => !record.warmup).length, 49);
      assert.equal(raw.sourceCommit, meta.sourceCommit); assert.deepEqual(raw.dependencies, meta.dependencies);
      assert.deepEqual(raw.cases.map(item => item.id), caseIds);
      assert.deepEqual(Object.keys(raw.summary), caseIds);
      assert.deepEqual(Object.keys(raw.config.phaseCaseIds), allPhases);
      for (const phase of allPhases) {
        assert.deepEqual(raw.config.phaseCaseIds[phase], editedPhases.includes(phase) ? caseIds : baselineIds, phase);
      }
      assert.equal(raw.config.samplesPerCase, 7); assert.equal(raw.config.warmups, 2);
      for (const item of raw.cases) {
        const samples = raw.raw.filter(sample => sample.caseId === item.id);
        assert.equal(samples.length, 9); assert.equal(samples.filter(sample => sample.warmup).length, 2);
        assert.ok(samples.every(sample => sample.kind === item.kind && sample.updateMode === item.updateMode));
        assert.match(item.label, item.updateMode === 'shared' ? /shared snapshot/ : item.updateMode === 'full' ? /full copy/ : /incremental copy/);
        assert.deepEqual(item.measuredPhases, item.updateMode === 'full' ? editedPhases : allPhases);
        assert.deepEqual(Object.keys(raw.summary[item.id]), item.measuredPhases);
      }
      for (const record of raw.raw) {
        assert.equal(record.verification.updated.answer.validation.unavailable, 100);
        assert.equal(record.verification.initial.answer.validation.unavailable, 0);
        assert.equal(record.verification.updated.answer.lookup.found, 910);
        assert.ok(record.updatePublicationMs >= record.editPublicationMs);
        const full = record.updateMode === 'full';
        for (const phase of allPhases) {
          assert.equal(Object.hasOwn(record, phase), !full || editedPhases.includes(phase), `${record.caseId}: ${phase} exported only when measured`);
        }
        if (full) {
          assert.deepEqual(Object.keys(record.verification), ['updated', 'initial']);
          assert.equal(record.editGenerationMs, undefined);
        } else {
          assert.equal(record.verification.first.answer.lookup.found, 910);
          assert.equal(record.verification.first.answer.lookup.fingerprint, record.verification.repeat.answer.lookup.fingerprint);
          assert.ok(record.updatePublicationMs >= record.updateMs);
          assert.ok(Number.isFinite(record.editGenerationMs));
        }
        const initialRecords = record.kind === 'shared' ? 0 : 1000;
        const editRecords = record.kind === 'shared' ? 0 : full ? 1000 : 100;
        assert.deepEqual(record.publication.initial, { recordsPerReader: initialRecords, totalRecords: initialRecords * 2 });
        assert.deepEqual(record.publication.edit, { recordsPerReader: editRecords, totalRecords: editRecords * 2 });
      }
      assert.equal(await page.locator('.feature-timing-group').count(), allPhases.length);
      for (const section of await page.locator('.feature-timing-group').all()) {
        const phase = await section.getAttribute('data-phase');
        assert.deepEqual(await section.locator('[data-case]').evaluateAll(rows => rows.map(row => row.dataset.case)),
          editedPhases.includes(phase) ? caseIds : baselineIds, `${phase}: correct visible cases and order`);
        const visibleIds = editedPhases.includes(phase) ? caseIds : baselineIds;
        assert.deepEqual(await section.locator('.feature-timing-value').allTextContents(),
          visibleIds.map(id => `${raw.summary[id][phase].median.toFixed(2)} ms`), `${phase}: displayed bars match measured medians`);
      }
      writeFileSync(`${artifacts}/feature-benchmark-${name}.json`, JSON.stringify(suite, null, 2));
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `${artifacts}/feature-benchmark-${name}-desktop.png`, fullPage: true });
      await page.locator('#feature-benchmark-results').scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${artifacts}/feature-benchmark-${name}-results.png` });
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${name} ${width}px completed benchmark`);
        if (width === 390) {
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.screenshot({ path: `${artifacts}/feature-benchmark-${name}-mobile.png`, fullPage: true });
        }
      }
      await page.setViewportSize({ width: 1440, height: 1000 });
      record({ type: 'phase', name: 'benchmark build identity is checked again before every run' });
      overrideBuildMetadata = true;
      record({ type: 'phase', name: 'changed build metadata enabled in test HTTP server' });
      await page.locator('#feature-run').click();
      record({ type: 'phase', name: 'benchmark requested with changed metadata' });
      await page.waitForFunction(() => document.querySelector('#feature-benchmark-status').textContent.startsWith('Run failed:'));
      record({ type: 'phase', name: 'changed metadata rejected before measurement' });
      assert.equal(await page.locator('#feature-run').isDisabled(), true, 'failed verification invalidates earlier build identity');
      const mismatchPromise = page.waitForEvent('download'); await page.locator('#feature-export').click();
      const mismatch = await downloadJSON(await mismatchPromise, 'build mismatch');
      record({ type: 'phase', name: 'build mismatch evidence exported' });
      assert.equal(mismatch.status, 'failed'); assert.equal(mismatch.identityStatus, 'failed');
      assert.equal(mismatch.buildIdentity, null); assert.equal(mismatch.assetVerification, null);
      assert.equal(mismatch.raw.length + mismatch.legacy.raw.length, 0); assert.equal(mismatch.summary, null);
      assert.match(mismatch.failures[0].message, /different commits/);
      overrideBuildMetadata = false;
      await page.reload(); await page.locator('#feature-run:not([disabled])').waitFor();
      record({ type: 'phase', name: 'original build metadata restored' });
      record({ type: 'phase', name: 'benchmark Stop and navigation during startup' });
      await page.locator('#feature-count').selectOption('100000'); await page.locator('#feature-run').click(); await page.locator('#feature-cancel').click();
      assert.equal(await page.locator('#feature-benchmark-results .feature-timing-row').count(), 0, 'Stop clears previous bars');
      assert.match(await page.locator('#feature-benchmark-status').innerText(), /Stopped/); assert.equal(await page.locator('#feature-export').isDisabled(), false);
      const partialPromise = page.waitForEvent('download'); await page.locator('#feature-export').click();
      const partial = await downloadJSON(await partialPromise, 'cancelled benchmark');
      assert.equal(partial.status, 'cancelled'); assert.equal(partial.summary, null); assert.ok(partial.failures.length > 0);
      await page.locator('#feature-run').click(); await page.goto(origin + meta.base + 'docs/catalog/'); await page.goBack();
      await page.locator('#feature-run:not([disabled])').waitFor(); assert.equal(await page.locator('#feature-export').isDisabled(), true);
      await page.goto(origin + meta.base + 'docs/catalog/'); await page.goto(origin + meta.base + 'investigation-benchmark/');
      await page.locator('#feature-run:not([disabled])').waitFor(); await page.locator('#feature-run').click();
      await page.goBack(); await page.goForward();
      await page.locator('#feature-run:not([disabled])').waitFor(); assert.equal(await page.locator('#feature-export').isDisabled(), true);
      assert.equal(await page.locator('#feature-benchmark-results').innerText(), '');
      record({ type: 'phase', name: 'mobile layout and loaded registry' });
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        for (const route of ['compare/', 'investigation-benchmark/', 'docs/memory-comparison/', 'historical/log-explorer/']) {
          await page.goto(origin + meta.base + route);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${name} ${width}px ${route}`);
          for (const field of await page.locator('.feature-controls input, .feature-controls select, .feature-timing-controls select').all()) {
            assert.ok((await field.boundingBox()).width >= 200, `${name} ${width}px ${route} usable form control`);
          }
        }
      }
      await page.goto(origin + meta.base + 'compare/'); await page.locator('#feature-load:not([disabled])').waitFor(); await page.locator('#feature-count').selectOption('1000'); await page.locator('#feature-load').click();
      await page.waitForFunction(() => document.querySelector('#feature-status').textContent.startsWith('Loaded and verified'));
      assert.deepEqual(await page.locator('[data-found]').allTextContents(), Array(4).fill('910 / 1000'));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${name} loaded comparison at 320px`);
      await assertTimings(page, 'read');
      await page.screenshot({ path: `${artifacts}/feature-compare-${name}-mobile.png`, fullPage: true });
      await page.locator('#feature-stop').click(); await page.locator('#feature-load:not([disabled])').waitFor();
      await page.goto(origin + meta.base + 'compare/'); await page.locator('#feature-load:not([disabled])').waitFor(); await page.locator('#feature-count').selectOption('1000'); await page.locator('#feature-load').click();
      await page.waitForFunction(() => document.querySelector('#feature-status').textContent.startsWith('Loaded and verified'));
      await page.screenshot({ path: `${artifacts}/feature-explorer-${name}-mobile.png`, fullPage: true });
      assert.deepEqual(errors, []); await context.close();
      const plainContext = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
      const plain = await plainContext.newPage();
      await plain.goto(origin + meta.base + 'explorer/'); await plain.waitForURL(origin + meta.base + 'compare/');
      assert.match(await plain.locator('h1').innerText(), /product/i);
      await plain.goto(origin + meta.base + 'investigation-benchmark/');
      assert.equal((await plain.locator('h1').innerText()).replace(/\s+/g, ' ').trim(), 'Worker benchmarks');
      assert.equal(await plain.locator('.feature-benchmark-preview, [data-preview-case]').count(), 0);
      assert.equal(await plain.locator('#feature-benchmark-results').innerText(), '');
      await plain.goto(origin + meta.base + 'docs/memory-comparison/');
      assert.equal(await plain.locator('[data-feature-memory-chart]').count(), 2);
      assert.match(await plain.locator('[data-feature-memory-chart="rss-eight"]').innerText(), /Separate 8-reader run/);
      assert.match(await plain.locator('article').innerText(), /different CPU|different host|separate cohorts/);
      assert.match(await plain.locator('h1').innerText(), /SharedMap memory comparison/);
      await plain.screenshot({ path: `${artifacts}/feature-memory-${name}-mobile.png`, fullPage: true }); await plainContext.close();
      const staticServer = createPreview({ base: meta.base, isolated: false }); staticServer.listen(0, '127.0.0.1'); await once(staticServer, 'listening');
      try {
        const staticContext = await browser.newContext(), staticPage = activePage = await staticContext.newPage(); staticPage.setDefaultTimeout(25000);
        observe(staticPage); record({ type: 'phase', name: 'headerless comparison: service-worker isolation' }, staticPage);
        await staticPage.goto(`http://127.0.0.1:${staticServer.address().port}${meta.base}compare/`);
        await staticPage.waitForFunction(() => crossOriginIsolated && !document.querySelector('#feature-load').disabled);
        await staticPage.locator('#feature-count').selectOption('1000'); await staticPage.locator('#feature-load').click();
        await staticPage.waitForFunction(() => document.querySelector('#feature-status').textContent.startsWith('Loaded and verified'));
        await staticPage.locator('#feature-edit').click(); await staticPage.waitForFunction(() => document.querySelector('#feature-revision').textContent === '1');
        await staticPage.locator('#feature-view').selectOption('initial'); await staticPage.waitForFunction(() => document.querySelector('#feature-view-label').textContent === 'Initial · revision 0');
        assert.match(await staticPage.locator('#feature-detail').innerText(), /"priceCents": 0/);
        await staticPage.locator('#feature-stop').click(); await staticPage.locator('#feature-load:not([disabled])').waitFor();
        assert.deepEqual(errors, []); await staticContext.close();
      } finally { staticServer.closeAllConnections(); await new Promise(resolve => staticServer.close(resolve)); }
      console.log(`Passed ${name}: real product-catalog workers at 1k/100k, sparse edits/history, Stop/restart/navigation, 189 benchmark records across explicit read workloads and both legacy copy modes, headerless workers, no-JS charts and mobile layout at ${meta.base}`);
    } catch (error) {
      engineFailure = error;
      // Write the original failure before any browser-dependent diagnostics.
      console.error(`Failure in ${name} at ${activePage?.url() ?? 'startup'}: ${error.stack ?? error}`);
      recordDiagnostic?.({ type: 'test-failure', message: error.message, stack: error.stack }, activePage);
      if (activePage && !activePage.isClosed()) {
        const body = await bounded(activePage.locator('body').innerText({ timeout: 3000 }), 4000, 'Failure body capture').catch(diagnostic => `Body unavailable: ${diagnostic.message}`);
        console.error(body.slice(0, 5000));
        await bounded(activePage.screenshot({ path: `${artifacts}/feature-failure-${name}.png`, fullPage: true, timeout: 5000 }), 6000, 'Failure screenshot')
          .catch(diagnostic => console.error(`Screenshot unavailable: ${diagnostic.message}`));
      }
      throw error;
    } finally {
      overrideBuildMetadata = false;
      try { await bounded(browser.close(), 10000, 'Browser cleanup'); }
      catch (error) { console.error(error.message); if (!engineFailure) throw error; }
    }
  }
} finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); clearTimeout(deadline); }
