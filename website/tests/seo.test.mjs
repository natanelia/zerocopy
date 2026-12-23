import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { shell } from '../templates.mjs';
import { projectName, repository, npmPackage } from '../config.mjs';

const out = new URL('../_site/', import.meta.url);
const read = path => readFileSync(new URL(path, out), 'utf8');
const meta = JSON.parse(read('build.json'));

test('production documentation publishes by default, with an explicit opt-out', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/docs-website.yml', import.meta.url), 'utf8');
  assert.match(workflow, /vars\.DOCS_PAGES != 'false'/);
});

test('the homepage identifies the library, not only its slogan', () => {
  const html = read('index.html');
  assert.match(html, /<title>HeapLark: Immutable collections for JavaScript and TypeScript<\/title>/);
  assert.match(html, /<meta name="description" content="HeapLark shares/);
  assert.match(html, /<h1 id="product-title">HeapLark/);
  const body = html.split('<body')[1];
  assert.ok(body.includes(`<a href="${repository}">${projectName}</a>`));
  assert.match(body, /A JavaScript and TypeScript library for sharing immutable maps, lists, and sets/);
  assert.ok(body.includes(`href="${npmPackage}"`));
  assert.match(read('index.html'), /SharedArrayBuffer/);
});

test('previews and the error page cannot be indexed', () => {
  assert.match(read('404.html'), /<meta name="robots" content="noindex,nofollow">/);
  for (const route of meta.pages) {
    const html = read(route + 'index.html');
    if (meta.preview) assert.match(html, /<meta name="robots" content="noindex,nofollow">/);
    else assert.doesNotMatch(html, /<meta name="robots"[^>]*noindex/);
  }
  if (meta.preview) {
    assert.equal(existsSync(new URL('sitemap.xml', out)), false);
    // Crawlers must fetch the HTML to see its noindex directive.
    assert.doesNotMatch(read('robots.txt'), /Disallow: \/\s/);
    assert.doesNotMatch(read('robots.txt'), /Sitemap:/);
  }
});

test('production sitemap and page metadata agree on clean deployment URLs', () => {
  if (meta.preview || !existsSync(new URL('sitemap.xml', out))) return;
  const locations = [...read('sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
  assert.equal(locations.length, meta.pages.length);
  assert.equal(new Set(locations).size, locations.length);
  for (const [index, route] of meta.pages.entries()) {
    const url = locations[index];
    assert.equal(new URL(url).pathname, meta.base + route);
    const html = read(route + 'index.html');
    assert.ok(html.includes(`<link rel="canonical" href="${url}">`), route);
    assert.ok(html.includes(`<meta property="og:url" content="${url}">`), route);
    assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
    const social = new URL(meta.base + 'assets/social.webp', url).href;
    assert.ok(html.includes(`<meta property="og:image" content="${social}">`), route);
    assert.ok(html.includes(`<meta name="twitter:image" content="${social}">`), route);
  }
  assert.doesNotMatch(read('sitemap.xml'), /previews\/|404\.html|markdown\//);
  assert.ok(read('robots.txt').includes(`Sitemap: ${new URL('sitemap.xml', locations[0]).href}`));
});

function structuredData(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map(match => JSON.parse(match[1]));
}

const projectData = html => structuredData(html).filter(data => data['@type'] === 'SoftwareSourceCode');

test('built pages describe the source project only on the canonical production homepage', () => {
  for (const route of meta.pages) {
    const html = read(route + 'index.html');
    const data = projectData(html);
    const canonical = html.match(/<link rel="canonical" href="([^"]+)">/);
    if (route || meta.preview || !canonical) {
      assert.deepEqual(data, [], route);
      continue;
    }
    assert.equal(data.length, 1);
    assert.equal(data[0]['@context'], 'https://schema.org');
    assert.equal(data[0]['@type'], 'SoftwareSourceCode');
    assert.equal(data[0]['@id'], repository);
    assert.equal(data[0].name, projectName);
    assert.equal(data[0].alternateName, 'HeapLark');
    assert.equal(data[0].url, canonical[1]);
    assert.equal(data[0].codeRepository, repository);
    assert.equal(data[0].license, `${repository}/blob/main/LICENSE`);
    assert.deepEqual(data[0].sameAs, [npmPackage]);
    assert.deepEqual(data[0].programmingLanguage, ['TypeScript', 'JavaScript']);
  }
  assert.deepEqual(structuredData(read('404.html')), []);
});

test('project identity uses the deployment URL and cannot escape its JSON-LD script', () => {
  const description = 'Shared "maps" & lists </script><script>alert(1)</script>';
  const options = { title: projectName, description, body: '<main></main>', version: '0.2.1', sha: 'a'.repeat(40), origin: 'https://example.test' };
  for (const base of ['/', '/heaplark/']) {
    const html = shell({ ...options, base });
    assert.equal(projectData(html)[0].url, options.origin + base);
    assert.equal(projectData(html)[0].description, description);
    assert.doesNotMatch(html, /<script>alert/);
    assert.ok(html.includes('\\u003c/script>'));
    assert.deepEqual(projectData(shell({ ...options, base, origin: '' })), []);
    assert.deepEqual(projectData(shell({ ...options, base, noindex: true })), []);
    assert.deepEqual(projectData(shell({ ...options, base, route: 'docs/getting-started/' })), []);
  }
});

test('titles and descriptions identify distinct pages, with production breadcrumbs and article metadata', () => {
  const titles = new Set(), descriptions = new Set();
  for (const route of meta.pages) {
    const html = read(route + 'index.html');
    const title = html.match(/<title>(.+?)<\/title>/)[1];
    const description = html.match(/<meta name="description" content="([^"]+)"/)[1];
    assert.ok(!titles.has(title), title);
    assert.ok(!descriptions.has(description), description);
    titles.add(title);
    descriptions.add(description);
    const canonical = html.match(/<link rel="canonical" href="([^"]+)">/)?.[1];
    const data = structuredData(html);
    if (meta.preview || !canonical) {
      assert.deepEqual(data, []);
      assert.doesNotMatch(html, /rel="sitemap"/);
      continue;
    }
    const root = new URL(meta.base, canonical);
    assert.ok(html.includes(`rel="sitemap" type="application/xml" href="${root}sitemap.xml"`));
    if (!route.startsWith('docs/')) continue;
    const [page, trail] = data;
    assert.equal(page.url, canonical);
    assert.equal(page.about['@id'], repository);
    assert.equal(page['@context'], 'https://schema.org');
    if (route === 'docs/') {
      assert.equal(page['@type'], 'CollectionPage');
      continue;
    }
    assert.equal(page['@type'], 'TechArticle');
    assert.equal(page.headline, page.name);
    assert.equal(trail['@type'], 'BreadcrumbList');
    assert.deepEqual(trail.itemListElement.map(({ item, name }) => [item, name]),
      [[root + 'docs/', 'Docs'], [canonical, page.name]]);
  }
});

test('verification tags are opt-in and confined to the production homepage', () => {
  const options = { base: '/heaplark/', title: 'Guide', description: 'Example', body: '', version: '0.2.1', sha: 'a'.repeat(40), origin: 'https://example.test' };
  const verification = { google: 'abc_123-xyz', bing: 'F123456789ABC' };
  assert.doesNotMatch(shell(options), /google-site-verification|msvalidate\.01/);
  const html = shell({ ...options, verification });
  assert.ok(html.includes(`<meta name="google-site-verification" content="${verification.google}">`));
  assert.ok(html.includes(`<meta name="msvalidate.01" content="${verification.bing}">`));
  for (const override of [{ noindex: true }, { origin: '' }, { route: 'docs/' }]) {
    assert.doesNotMatch(shell({ ...options, verification, ...override }), /google-site-verification|msvalidate\.01/);
  }
  assert.throws(() => shell({ ...options, verification: { google: '"><script>' } }), /Invalid google/);
  for (const route of meta.pages) {
    if (route || meta.preview || !existsSync(new URL('sitemap.xml', out)))
      assert.doesNotMatch(read(route + 'index.html'), /google-site-verification|msvalidate\.01/);
  }
});
