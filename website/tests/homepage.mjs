import assert from 'node:assert/strict';

// Check the entry page before interacting with the disclosure. Scrolling it into
// view must not fetch city art, even when the browser would load a lazy image.
export async function checkHomepage(browser, url, screenshots) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 810 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = [];
  const artRequests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (/\/singapore-relief(?:-900)?\.webp(?:\?|$)/.test(request.url())) artRequests.push(request.url());
  });
  const hero = page.locator('.product-hero');
  const scene = hero.locator('.memory-scene');
  const stage = scene.locator('.scene-stage');
  const example = page.locator('.worker-example');
  const mainTab = example.getByRole('tab', { name: 'main.mjs' });
  const workerTab = example.getByRole('tab', { name: 'worker.mjs' });
  // Compare the scene with itself so the test is independent of a particular
  // GPU, browser rasterizer, antialiasing algorithm or device pixel ratio.
  const pixels = () => scene.locator('canvas').evaluate(canvas => {
    const sample = document.createElement('canvas');
    sample.width = 100;
    sample.height = 72;
    const ctx = sample.getContext('2d');
    ctx.drawImage(canvas, 0, 0, 100, 72);
    return {
      center: ctx.getImageData(50, 36, 1, 1).data[3],
      hash: ctx.getImageData(0, 0, 100, 72).data.reduce((hash, byte) => (hash * 31 + byte) >>> 0, 1),
    };
  });
  const demo = page.locator('#singapore-demo');
  const summary = demo.locator('summary');
  const states = () => demo.locator('.worker-slot').evaluateAll(items => items.map(item => item.dataset.state));
  try {
    await page.clock.install();
    // Delay the homepage module and check the initial paint before it can run.
    await page.setViewportSize({ width: 390, height: 844 });
    let releaseModule;
    const moduleReady = new Promise(resolve => { releaseModule = resolve; });
    await page.route('**/assets/home.mjs', async route => {
      await moduleReady;
      await route.continue();
    });
    try {
      await page.goto(url, { waitUntil: 'commit' });
      await mainTab.waitFor();
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await example.locator('#panel-reader').isVisible(), false);
      const initial = await stage.boundingBox();
      await page.clock.runFor(400);
      assert.match(await scene.locator('canvas').evaluate(el => getComputedStyle(el).backgroundImage), /memory-scene\.webp/);
      assert.equal(await scene.locator('.scene-controls').isVisible(), false);
      releaseModule();
      await hero.locator('.memory-scene[data-ready]').waitFor();
      assert.deepEqual(await stage.boundingBox(), initial, 'The poster and interactive scene have identical layout');
      assert.equal(await scene.locator('canvas').evaluate(el => getComputedStyle(el).backgroundImage), 'none');
    } finally {
      releaseModule();
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    assert.equal(await page.locator('.city-relief').count(), 0);
    assert.equal(await scene.locator('.scene-nodes span').count(), 4);
    assert.equal(await scene.locator('.pause-scene').isVisible(), false);
    assert.equal(await hero.evaluate(el => el.getAnimations({ subtree: true }).length), 0);
    await page.screenshot({ path: screenshots + '/hero-desktop.png' });

    for (const width of [320, 360, 390, 520, 768, 840, 841, 900, 1024, 1160, 1440, 1920]) {
      await page.setViewportSize({ width, height: 844 });
      const intro = await page.locator('.product-intro').boundingBox();
      const diagram = await stage.boundingBox();
      if (width <= 840) {
        assert.ok(Math.abs(diagram.y - intro.y - intro.height) <= 10, 'Diagram follows the intro at ' + width);
        assert.ok(Math.abs(diagram.x + diagram.width / 2 - width / 2) < 1, 'Centered diagram at ' + width);
      } else {
        assert.ok(diagram.x + diagram.width * .12 > intro.x + intro.width, 'Diagram beside the intro at ' + width);
      }
      const title = await hero.locator('h1').boundingBox();
      assert.ok(title.height <= 3.2 * await hero.locator('h1').evaluate(el => parseFloat(getComputedStyle(el).lineHeight)));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'Horizontal overflow at ' + width);
      const source = example.locator('[role="tabpanel"]:visible pre');
      assert.equal(await source.evaluate(el => el.scrollWidth > el.clientWidth + 1), false, 'Readable example at ' + width);
      const copy = await example.getByRole('button', { name: 'Copy main.mjs code' }).boundingBox();
      const code = await source.boundingBox();
      assert.ok(copy.y + copy.height <= code.y + 1, 'Copy control sits above the source at ' + width);
      if (width === 390) await page.screenshot({ path: screenshots + '/hero-mobile.png' });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    const shared = hero.getByRole('button', { name: 'Shared', exact: true });
    const cloned = hero.getByRole('button', { name: 'Cloned', exact: true });
    await page.clock.runFor(150);
    const still = await pixels();
    assert.ok(still.center > 200, 'A visible plate occupies the shared center');
    await page.clock.runFor(1000);
    assert.deepEqual(await pixels(), still, 'The diagram is still under reduced motion');
    await cloned.press('Enter');
    assert.equal(await cloned.getAttribute('aria-pressed'), 'true');
    assert.match(await scene.locator('[role=status]').textContent(), /Four separate stores/);
    assert.notEqual((await pixels()).hash, still.hash, 'The stacks split without requiring animation');
    await shared.press('Space');
    assert.deepEqual(await pixels(), still);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const pause = hero.getByRole('button', { name: 'Pause animation' });
    await pause.waitFor();
    await page.clock.runFor(350);
    assert.notEqual((await pixels()).hash, still.hash, 'Idle highlights move');
    await pause.press('Space');
    const frozen = await pixels();
    await page.clock.runFor(1200);
    assert.deepEqual(await pixels(), frozen, 'Pause stops all canvas activity');
    await cloned.press('Enter');
    const split = await pixels();
    assert.notEqual(split.hash, frozen.hash);
    await page.clock.runFor(900);
    assert.deepEqual(await pixels(), split, 'Switching modes respects pause');
    await scene.getByRole('button', { name: 'Resume animation' }).press('Enter');
    await shared.press('Enter');
    await page.clock.runFor(1000);
    assert.ok((await pixels()).center > 200, 'The stacks recombine');
    await page.locator('.theme-switch').click();
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
    await page.locator('.theme-switch').click();
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');

    await mainTab.press('ArrowRight');
    assert.equal(await workerTab.getAttribute('aria-selected'), 'true');
    assert.equal(await workerTab.evaluate(node => node === document.activeElement), true);
    await workerTab.press('Home');
    assert.equal(await mainTab.getAttribute('aria-selected'), 'true');
    for (const step of ['reader', 'update', 'owner']) {
      await page.locator(`[data-step="${step}"]`).press('Enter');
      assert.equal(await page.locator(`[data-step="${step}"]`).getAttribute('aria-pressed'), 'true');
      assert.equal(await example.locator(`[data-instruction="${step}"]`).first().isVisible(), true);
    }

    await summary.focus();
    await page.clock.runFor(20000);
    assert.deepEqual(artRequests, []);
    await page.keyboard.press('Enter');
    await demo.locator('.city-relief').evaluate(img => img.decode());
    assert.ok(artRequests.length > 0);
    const queued = ['queued', 'queued', 'queued'];
    assert.deepEqual(await states(), queued);
    await page.clock.runFor(30000);
    assert.deepEqual(await states(), queued, 'Opening the demo does not start playback');
    await page.keyboard.press('Tab');
    const next = demo.getByRole('button', { name: 'Next step' });
    assert.equal(await next.evaluate(el => el === document.activeElement), true);
    await page.keyboard.press('Space');
    assert.deepEqual(await states(), ['running', 'queued', 'queued']);
    await page.keyboard.press('Enter');
    assert.deepEqual(await states(), ['running', 'running', 'running']);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await scene.locator('.pause-scene').waitFor({ state: 'hidden' });
    await page.clock.runFor(30000);
    assert.deepEqual(await states(), ['running', 'running', 'running']);
    assert.equal(await demo.evaluate(el => el.getAnimations({ subtree: true }).length), 0);
    await page.keyboard.press('Enter'); await page.keyboard.press('Enter');
    assert.deepEqual(await states(), ['done', 'done', 'done']);
    await demo.getByRole('button', { name: 'Restart demo' }).press('Enter');
    assert.deepEqual(await states(), queued);
    await summary.press('Space');
    assert.equal(await demo.locator('.city-example').isVisible(), false);

    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await hero.getByRole('button', { name: 'Copy npm install command' }).press('Enter');
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'npm i zerocopy');
    const installCopy = hero.getByRole('button', { name: 'Copy npm install command' });
    assert.equal(await installCopy.getAttribute('data-copy-success'), '');
    assert.equal(await installCopy.evaluate(node => node.getAnimations({ subtree: true }).length), 0);
    await page.clock.runFor(1601);
    assert.equal(await installCopy.getAttribute('data-copy-success'), null);

    await workerTab.press('ArrowRight');
    assert.equal(await example.locator('#panel-owner').isVisible(), true);
    assert.equal(await example.locator('#panel-owner').evaluate(node => node.getAnimations({ subtree: true }).length), 0);
    await example.getByRole('button', { name: 'Copy main.mjs code' }).press('Enter');
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), await example.locator('#panel-owner code').textContent());
    await hero.getByRole('link', { name: 'Get started', exact: true }).press('Enter');
    await page.waitForURL(new URL('docs/getting-started/', url).href);
    assert.match(await page.locator('article').innerText(), /connectSharedSession/);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}
