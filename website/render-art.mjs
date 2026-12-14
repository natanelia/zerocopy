// Optional maintainer command. Rebuild the checked-in images from the
// production renderer and typefaces, without making Playwright a build input.
import { readFileSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { createPreview } from './serve.mjs';

const { base } = JSON.parse(readFileSync(new URL('./_site/build.json', import.meta.url)));
const server = createPreview({ base });
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}),
});
function save(file, dataUrl) {
  if (!dataUrl.startsWith('data:image/webp;base64,')) throw new Error('Expected WebP encoding');
  const image = Buffer.from(dataUrl.split(',')[1], 'base64');
  writeFileSync(new URL('./assets/' + file, import.meta.url), image);
  console.log(file, image.byteLength, 'bytes');
}
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await page.goto('http://127.0.0.1:' + server.address().port + base);
  await page.evaluate(() => document.fonts.ready);
  const scene = page.locator('.memory-scene[data-ready] canvas');
  // Opaque posters keep the byte cost of the drawn glow low.
  for (const theme of ['dark', 'light']) {
    save(theme === 'light' ? 'memory-scene-light.webp' : 'memory-scene.webp', await scene.evaluate(canvas => {
      const poster = document.createElement('canvas');
      poster.width = canvas.width;
      poster.height = canvas.height;
      const ctx = poster.getContext('2d', { alpha: false });
      ctx.fillStyle = getComputedStyle(document.body).backgroundColor;
      ctx.fillRect(0, 0, poster.width, poster.height);
      ctx.drawImage(canvas, 0, 0);
      return poster.toDataURL('image/webp', .84);
    }));
    await page.locator('.theme-switch').click();
  }

  // Use the live mark, title and diagram, omitting interactive controls on
  // the share image. The CSS here applies only inside this capture.
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.evaluate(() => {
    const hero = document.querySelector('.product-hero');
    hero.querySelector('.release-link').replaceWith(document.querySelector('.wordmark'));
    document.body.replaceChildren(hero);
    hero.querySelector('.product-intro p').textContent = 'Shared immutable collections for JavaScript and TypeScript.';
  });
  await page.addStyleTag({ content: `
    .hero-inner { width: 1090px; min-height: 630px; }
    .product-intro { padding-block: 0; }
    .product-intro h1 { font-size: 75px; margin-block: 40px 26px; }
    .product-intro p { font-size: 23px; max-width: 410px; }
    .wordmark { font-size: 34px; }
    .brand-symbol { width: 42px; height: 42px; }
    .memory-scene { margin: 0 0 0 -6%; }
    .scene-nodes { font-size: 14px; }
    .product-actions, .scene-controls { display: none; }
  ` });
  await page.evaluate(() => document.fonts.ready);
  const shot = await page.screenshot();
  save('social.webp', await page.evaluate(async png => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + png;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext('2d').drawImage(image, 0, 0);
    return canvas.toDataURL('image/webp', .95);
  }, shot.toString('base64')));
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
