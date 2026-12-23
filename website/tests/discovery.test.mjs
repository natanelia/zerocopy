import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { marked } from 'marked';
import { linkedMarkdown } from '../render.mjs';
import { pages, repository } from '../config.mjs';
import { nodeFiles } from '../starters.mjs';

const out = new URL('../_site/', import.meta.url);
const read = path => readFileSync(new URL(path, out), 'utf8');
const meta = JSON.parse(read('build.json'));
const production = existsSync(new URL('sitemap.xml', out));
const canonical = read('index.html').match(/<link rel="canonical" href="([^"]+)">/)?.[1];
const root = canonical || meta.base;

test('all published pages are reachable from ordinary HTML links, independent of script execution', () => {
  const pagesToVisit = new Set(['']);
  const routes = new Set(meta.pages);
  const directory = read('docs/index.html');
  for (const page of pages) assert.ok(directory.includes(`href="${meta.base}docs/${page.slug}/"`), page.slug);
  for (const route of pagesToVisit) {
    const html = read(route + 'index.html');
    assert.ok(html.includes(`href="${meta.base}llms.txt"`), route);
    if (meta.preview) {
      assert.doesNotMatch(html, /rel="describedby"|rel="alternate" type="text\/markdown"/);
    } else {
      assert.ok(html.includes(`rel="describedby" href="${root}llms.txt"`), route);
      if (!route || route.startsWith('docs/')) {
        assert.ok(html.includes(`rel="alternate" type="text/markdown" href="${root}${route}index.md"`), route);
        assert.match(read(route + 'index.md'), /^# /);
      }
    }
    for (const [, href] of html.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)) {
      if (!href.startsWith(meta.base)) continue;
      const path = href.slice(meta.base.length).split('#')[0];
      if (routes.has(path)) pagesToVisit.add(path);
    }
  }
  assert.deepEqual([...routes].filter(route => !pagesToVisit.has(route)), []);
});

test('the Markdown index, complete guide set and old URLs stay in sync with HTML', () => {
  const index = read('llms.txt'), full = read('llms-full.txt'), home = read('index.md');
  assert.match(index, /^# HeapLark\n\n> HeapLark is a JavaScript and TypeScript library/);
  assert.equal(index, read('docs/index.md'));
  assert.ok(index.includes(`(${root}llms-full.txt)`));
  assert.ok(index.includes(`(${root}index.md)`));
  assert.ok(index.includes(repository + '/commit/' + meta.sourceCommit));
  assert.ok(index.includes('https://registry.npmjs.org/heaplark/latest'));
  for (const file of Object.values(nodeFiles)) assert.ok(home.includes(file));
  for (const page of pages) {
    const route = 'docs/' + page.slug + '/';
    const guide = read(route + 'index.md');
    assert.equal(guide, read('markdown/' + page.slug + '.md'));
    assert.ok(full.includes(guide), page.slug);
    assert.ok(index.includes(`[${page.title}](${root}${route}index.md)`), page.slug);
    assert.ok(read(route + 'index.html').includes(`href="${meta.base}${route}index.md"`));
    assert.doesNotMatch(guide, /<!-- example:/);
  }
});

test('agent links resolve inside the deployment or to real source files, including fragments and charts', () => {
  const misses = [];
  const file = new URL('../../', import.meta.url);
  for (const page of ['index.md', 'llms-full.txt']) {
    marked.walkTokens(marked.lexer(read(page)), token => {
      if (token.type !== 'link' && token.type !== 'image') return;
      const { href } = token;
      if (href.startsWith(repository + '/blob/main/')) {
        const target = href.slice((repository + '/blob/main/').length).split('#')[0];
        if (!existsSync(new URL(target, file))) misses.push(href);
        return;
      }
      if (!href.startsWith(root)) {
        if (!/^https?:\/\//.test(href) || (canonical && new URL(href).origin === new URL(canonical).origin)) misses.push(href);
        return;
      }
      if (production) assert.match(href, /^https:\/\//);
      const [path, fragment] = href.slice(root.length).split('#');
      const target = path && !path.endsWith('/') ? path : path + 'index.html';
      if (!existsSync(new URL(target, out))) misses.push(href);
      else if (fragment && !read(target).includes(`id="${fragment}"`)) misses.push(href);
    });
  }
  assert.deepEqual(misses, []);
});

test('Markdown link normalization preserves code, inline code labels and subsequent links', () => {
  const routes = new Map([['docs/api.md', 'docs/collections/'], ['docs/workers.md', 'docs/workers/']]);
  const snippet = '[worker](workers.md)';
  const sample = ['```txt', snippet, '```', '', '`' + snippet + '`', '', '[`get()`](api.md)', snippet, '[local](#example)', '`get()`'].join('\n');
  const result = linkedMarkdown(sample, 'docs/api.md', routes, '/nested/');
  assert.equal(result.split(snippet).length - 1, 2);
  assert.ok(result.includes('[`get()`](/nested/docs/collections/)'));
  assert.ok(result.includes('[worker](/nested/docs/workers/)'));
  assert.ok(result.includes('[local](/nested/docs/collections/#example)'));
});

test('the public check is read-only by default and only submits explicitly selected canonical production pages', async () => {
  const { checkDiscovery, indexNowKey } = await import('../ci/discovery.mjs');
  assert.throws(() => indexNowKey('short'), /INDEXNOW_KEY/);
  assert.throws(() => indexNowKey('<script>'), /INDEXNOW_KEY/);
  if (!production) assert.equal(existsSync(new URL('indexnow.txt', out)), false);
  if (root !== 'https://natanelia.github.io/heaplark/' || !production) return;
  // Simulate the production origin using only generated files. Never contact
  // a search service or the network in this test.
  const posts = [];
  let bad = false;
  async function request(url, options) {
    if (options.method === 'POST') {
      assert.equal(url, 'https://api.indexnow.org/indexnow');
      posts.push(JSON.parse(options.body));
      return new Response('', { status: 202 });
    }
    assert.ok(url.startsWith(root));
    if (url === root + 'indexnow.txt') return new Response('a'.repeat(32));
    const file = url.slice(root.length) + (url.endsWith('/') ? 'index.html' : '');
    const headers = bad && url === root ? { 'X-Robots-Tag': 'noindex' } : {};
    return new Response(read(file), { headers });
  }
  assert.deepEqual(await checkDiscovery({ request }), { sourceCommit: meta.sourceCommit, pages: meta.pages.length });
  assert.equal(posts.length, 0);
  await assert.rejects(checkDiscovery({ request, submit: ['previews/pr-11/'] }), /canonical routes/);
  assert.equal(posts.length, 0);
  const result = await checkDiscovery({ request, submit: ['/', 'docs/collections/', '/'] });
  assert.equal(result.indexNowStatus, 202);
  assert.deepEqual(posts, [{
    host: 'natanelia.github.io', key: 'a'.repeat(32), keyLocation: root + 'indexnow.txt', urlList: [root, root + 'docs/collections/'],
  }]);
  bad = true;
  await assert.rejects(checkDiscovery({ request, submit: ['--all'] }), /Indexing disabled/);
  assert.equal(posts.length, 1);
});
