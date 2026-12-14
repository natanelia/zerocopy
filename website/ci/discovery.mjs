// Read-only by default. Run by hand after the production publish has settled.
// A Pages project cannot write /robots.txt or a key file at the host root.
import { fileURLToPath } from 'node:url';

const root = 'https://natanelia.github.io/zerocopy/';
const endpoint = 'https://api.indexnow.org/indexnow';

function check(condition, message) {
  if (!condition) throw new Error(message);
}

export function indexNowKey(value) {
  check(/^[a-zA-Z0-9-]{8,128}$/.test(value), 'INDEXNOW_KEY must contain 8–128 letters, numbers or hyphens.');
  return value;
}

export async function checkDiscovery({ submit = [], request = fetch } = {}) {
  async function read(url) {
    check(url.startsWith(root) && new URL(url).href === url, 'Unexpected URL ' + url);
    const response = await request(url, { redirect: 'error', signal: AbortSignal.timeout(20000) });
    check(response.status === 200, `${url} returned HTTP ${response.status}`);
    check(!/\b(noindex|none)\b/i.test(response.headers.get('x-robots-tag')), 'Indexing disabled at ' + url);
    return response.text();
  }
  const build = JSON.parse(await read(root + 'build.json'));
  check(!build.preview && build.base === new URL(root).pathname && /^[a-f0-9]{40}$/.test(build.sourceCommit), 'Unexpected production build');
  const sitemap = await read(root + 'sitemap.xml');
  const links = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
  check(links.includes(root) && links.includes(root + 'docs/'), 'The documentation directory is missing from the published sitemap.');
  check(links.length === new Set(links).size && links.length === build.pages.length, 'Sitemap and build page counts differ');
  for (const path of build.pages) {
    check(/^(?:[a-z0-9-]+\/)*$/.test(path) && !path.startsWith('previews/') && links.includes(root + path), 'Invalid sitemap path ' + path);
  }
  const index = await read(root + 'llms.txt');
  const full = await read(root + 'llms-full.txt');
  check(index.includes(root + 'llms-full.txt') && full.includes(index), 'Inconsistent public Markdown index');
  const queue = [...links];
  async function readPages() {
    while (queue.length) {
      const url = queue.shift();
      const html = await read(url);
      check(html.includes(`data-source="${build.sourceCommit}"`), 'Mixed builds at ' + url);
      check(html.includes(`<link rel="canonical" href="${url}">`), 'Incorrect canonical link at ' + url);
      check(!/<meta [^>]*(?:noindex|name="robots" content="none")/i.test(html), 'Found noindex at ' + url);
      check(html.includes(`rel="describedby" href="${root}llms.txt"`), 'Missing agent index at ' + url);
      if (url !== root && !url.startsWith(root + 'docs/')) continue;
      const alternate = url + 'index.md';
      check(html.includes(`rel="alternate" type="text/markdown" href="${alternate}"`), 'Missing Markdown link at ' + url);
      const markdown = await read(alternate);
      check(markdown.startsWith('# '), 'Invalid Markdown at ' + alternate);
      if (url !== root && url !== root + 'docs/') {
        check(index.includes(alternate) && full.includes(markdown), 'Guide missing from Markdown files at ' + url);
      }
    }
  }
  await Promise.all([readPages(), readPages(), readPages()]);
  const result = { sourceCommit: build.sourceCommit, pages: links.length };
  if (!submit.length) return result;

  const urlList = submit.length === 1 && submit[0] === '--all' ? links
    : [...new Set(submit.map(path => root + (path === '/' ? '' : path)))];
  check(urlList.every(url => links.includes(url)), 'Choose only published canonical routes, e.g. / docs/nodejs/');
  const keyLocation = root + 'indexnow.txt';
  const key = indexNowKey((await read(keyLocation)).trim());
  const response = await request(endpoint, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: new URL(root).hostname, key, keyLocation, urlList }),
  });
  check([200, 202].includes(response.status), 'IndexNow returned HTTP ' + response.status);
  return { ...result, urlsSubmitted: urlList.length, indexNowStatus: response.status };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...submit] = process.argv.slice(2);
  check(!command || (command === '--submit-indexnow' && submit.length), 'Usage: node website/ci/discovery.mjs [--submit-indexnow <routes…|--all>]');
  console.log(await checkDiscovery({ submit }));
}
