/** Run the published UI at its defaults and save untouched downloads for comparison. */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';
import { READ_CASES } from '../assets/catalog-read-workloads.mjs';
import { createPreview } from '../serve.mjs';

const build = JSON.parse(readFileSync(new URL('../_site/build.json', import.meta.url)));
const directory = process.env.BROWSER_ARTIFACTS_DIR || fileURLToPath(new URL('../artifacts/', import.meta.url));
mkdirSync(directory, { recursive: true });
const server = createPreview({ base: build.base });
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port + build.base;

async function run(browser, name, route, start, status, exportButton) {
  const page = await browser.newPage();
  await page.goto(origin + route + '/');
  await page.locator(start).click();
  await page.waitForFunction(selector => /^(Complete\.|Failed|Error|Stopped)/.test(document.querySelector(selector).textContent),
    status, { timeout: 360000 });
  assert.match(await page.locator(status).innerText(), /^Complete\./);
  const pending = page.waitForEvent('download');
  await page.locator(exportButton).click();
  const file = join(directory, name + '-' + route + '.json');
  await (await pending).saveAs(file);
  await page.close();
  const data = JSON.parse(readFileSync(file));
  assert.equal(data.sourceCommit, build.sourceCommit);
  assert.equal(data.environment.crossOriginIsolated, true);
  assert.equal(data.config.entries, 10000);
  assert.equal(data.config.readers, 2);
  console.log(file);
  return data;
}

try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const lab = await run(browser, engine.name(), 'lab', '#run-benchmark', '#benchmark-status', '#export-results');
      assert.equal(lab.raw.length, 21);
      for (const { readers } of lab.raw) {
        assert.equal(readers.length, lab.config.readers);
        for (const reader of readers) assert.equal(reader.checksum, lab.config.entries * (lab.config.entries - 1) / 2);
      }
      const catalog = await run(browser, engine.name(), 'investigation-benchmark', '#feature-run', '#feature-benchmark-status', '#feature-export');
      assert.equal(catalog.status, 'complete');
      assert.equal(catalog.raw.length, READ_CASES.length * 9);
      for (const row of catalog.raw) {
        assert.equal(row.status, 'passed');
        for (const phase of ['first', 'repeat', 'updated', 'retained']) {
          const replies = row.verification[phase];
          assert.equal(replies.length, catalog.config.readers);
          for (const reply of replies) assert.equal(reply.passed, true);
        }
      }
      assert.equal(catalog.legacy.raw.length, 63);
      for (const row of catalog.legacy.raw) {
        for (const phase of Object.values(row.verification)) assert.equal(phase.verifiedReplies, catalog.config.readers);
      }
    } finally { await browser.close(); }
  }
} finally { server.close(); }
