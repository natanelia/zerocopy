// Generate separately from the project site. Only the owner of the old
// /zerocopy/ path can deploy these files after the GitHub repository moves.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export function redirects(build) {
  if (build.preview || build.base !== '/heaplark/' || !build.pages.includes('')) {
    throw new Error('Expected a production HeapLark build');
  }
  const entries = new Map(build.pages.map(route => [route, route]));
  entries.set('explorer/', 'compare/');
  entries.set('docs/maps/', 'docs/catalog/');
  return Array.from(entries, ([route, target]) => {
    if (!/^(?:[a-z0-9-]+\/)*$/.test(route) || !build.pages.includes(target)) {
      throw new Error('Invalid redirect route');
    }
    const url = 'https://natanelia.github.io/heaplark/' + target;
    return [route, `<!doctype html><html lang="en"><meta charset="utf-8">
<title>Moved to HeapLark</title><link rel="canonical" href="${url}">
<script>location.replace("${url}" + location.search + location.hash)</script>
<meta http-equiv="refresh" content="0;url=${url}">
<a href="${url}">Continue to HeapLark</a></html>\n`];
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const build = JSON.parse(readFileSync(new URL('../_site/build.json', import.meta.url)));
  const output = process.argv[2];
  if (!output) throw new Error('Specify a new output directory');
  const files = redirects(build);
  mkdirSync(output);
  for (const [route, html] of files) {
    const dir = join(output, 'zerocopy', route);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.html'), html, { flag: 'wx' });
  }
}
