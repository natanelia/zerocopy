import assert from 'node:assert/strict';
import test from 'node:test';
import { redirects } from '../ci/legacy-pages.mjs';

test('old Pages URLs lead directly to the matching canonical HeapLark routes', () => {
  const build = { base: '/heaplark/', pages: ['', 'compare/', 'docs/catalog/', 'docs/records/'] };
  const files = new Map(redirects(build));
  for (const [path, target] of [['', ''], ['docs/records/', 'docs/records/'], ['explorer/', 'compare/'], ['docs/maps/', 'docs/catalog/']]) {
    const url = 'https://natanelia.github.io/heaplark/' + target;
    assert.ok(files.get(path).includes(`rel="canonical" href="${url}"`));
    assert.ok(files.get(path).includes(`content="0;url=${url}"`));
    assert.ok(files.get(path).includes('location.search + location.hash'));
  }
  assert.throws(() => redirects({ ...build, preview: true }));
  assert.throws(() => redirects({ ...build, pages: [...build.pages, '../'] }));
});
