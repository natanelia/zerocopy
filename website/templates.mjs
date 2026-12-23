import { escape } from './render.mjs';
import { icon } from './icons.mjs';
import { discoveryHead } from './discovery.mjs';
import { projectName, repository, npmPackage } from './config.mjs';
export { docsLayout, docsDirectory } from './docs-template.mjs';
export { playground, lab, isolationNotice } from './tools-template.mjs';
export { home } from './home-template.mjs';
export { useCases } from './use-cases-template.mjs';

export function shell({ title, description, body, base, route = '', script, version, sha, origin, noindex = false, verification, searchTitle = title }) {
  const href = path => base + path;
  const wordmark = `<a class="wordmark" href="${href('')}" aria-label="HeapLark home"><span class="brand-symbol" aria-hidden="true"></span>HeapLark</a>`;
  const navigation = [
    ['Docs', 'docs/getting-started/', route.startsWith('docs/')],
    ['Playground', 'playground/', route === 'playground/'],
    ['Use cases', 'use-cases/', route === 'use-cases/'],
    ['Benchmarks', 'investigation-benchmark/', route === 'investigation-benchmark/'],
  ].map(([label, path, active]) => {
    const current = active ? ` aria-current="${route === path ? 'page' : 'location'}"` : '';
    return `<a href="${href(path)}"${current}>${label}</a>`;
  }).join('');
  const canonical = origin ? `<link rel="canonical" href="${escape(origin + href(route))}"><meta property="og:url" content="${escape(origin + href(route))}">` : '';
  const pageTitle = route ? `${searchTitle} · HeapLark` : title;
  const discovery = discoveryHead({ base, route, origin, noindex, title, description, verification });
  const social = origin && !noindex ? escape(origin + href('assets/social.webp')) : '';
  const image = social ? `<meta property="og:image" content="${social}">
    <meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
    <meta property="og:image:alt" content="HeapLark. A main thread and three workers connected to a stack of shared memory.">
    <meta name="twitter:image" content="${social}">` : '';
  const metadata = `<meta property="og:site_name" content="HeapLark">${image}<meta name="twitter:card" content="${social ? 'summary_large_image' : 'summary'}">${noindex ? '<meta name="robots" content="noindex,nofollow">' : ''}`;
  const style = file => `<link rel="stylesheet" href="${base}assets/${file}.css">`;
  const styles = !route ? style('home') + style('city')
    : route.startsWith('docs/') ? style('docs')
    : route === 'use-cases/' ? style('use-cases')
    : route === 'playground/' || route === 'lab/' ? style('tools')
    : route.startsWith('historical/') ? style('history') : '';
  return `<!doctype html>
<html lang="en"><head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="theme-color" content="#08090d">
  <title>${escape(pageTitle)}</title><meta name="description" content="${escape(description)}">
  <meta property="og:title" content="${escape(pageTitle)}"><meta property="og:description" content="${escape(description)}">
  <meta property="og:type" content="website">${canonical}${metadata}${discovery}
  <link rel="icon" href="${href('assets/icon.svg')}" type="image/svg+xml">
  <link rel="preload" as="font" type="font/woff2" crossorigin href="${href('assets/geist.woff2')}">
  <script>try{if(localStorage.getItem('heaplark-theme')==='light')document.documentElement.dataset.theme='light'}catch{}</script>
  ${!route ? `<link rel="modulepreload" href="${href('assets/memory-scene.mjs')}">
  <script>
    // A slow or blocked module still gets the static diagram.
    document.documentElement.setAttribute('data-loading-scene', '');
    setTimeout(() => document.documentElement.removeAttribute('data-loading-scene'), 350);
  </script>` : ''}
  ${style('site')}${styles}
  <noscript><style>.code-demo [data-inactive]{display:block!important;visibility:visible!important}
    .needs-js,.search-open,.menu-toggle,.copy-code,.copy-page,.copy-install{display:none!important}
    @media(max-width:900px){#mobile-nav[hidden]{display:flex!important;position:static;flex-wrap:wrap;gap:10px 24px}}
  </style></noscript>
  <script type="module" src="${href('assets/main.mjs')}"></script>
  ${script ? `<script type="module" src="${href('assets/' + script)}"></script>` : ''}
</head><body data-base="${base}" data-source="${sha}">
  <a class="skip" href="#main">Skip to content</a>
  <header class="site-header"><div class="header-inner wrap">
    ${wordmark}
    <nav class="desktop-nav" aria-label="Main">${navigation}</nav>
    <div class="header-actions">
      <button class="search-open" aria-keyshortcuts="Meta+k Control+k">${icon('search')}<span>Search docs</span><kbd>⌘ K</kbd></button>
      <a class="github-link" href="${repository}" aria-label="GitHub repository" title="GitHub repository">${icon('github', 21)}</a>
      <button class="theme-switch needs-js" type="button" aria-label="Switch to light theme" title="Switch to light theme">${icon('sun', 20)}${icon('moon', 20)}</button>
      <button class="menu-toggle" aria-label="Menu" aria-expanded="false" aria-controls="mobile-nav">${icon('menu', 22)}${icon('close', 22)}</button>
    </div>
  </div></header>
  <nav id="mobile-nav" class="mobile-nav" aria-label="Mobile" hidden>${navigation}
    <a href="${href('compare/')}">Live comparison</a><a href="${repository}">GitHub ${icon('external', 14)}</a>
  </nav>
  ${body}
  <footer class="site-footer"><div class="wrap">
    <div class="footer-main">
      <div>${wordmark}<p>Shared immutable collections for JavaScript and TypeScript.</p><a href="${repository}">${projectName}</a></div>
      <div><h2>Learn</h2><a href="${href('docs/')}">All guides</a><a href="${href('docs/getting-started/')}">Get started</a><a href="${href('docs/mental-model/')}">How sharing works</a><a href="${href('docs/collections/')}">API reference</a><a href="${href('use-cases/')}">Use cases</a></div>
      <div><h2>Explore</h2><a href="${href('playground/')}">Playground</a><a href="${href('compare/')}">Live comparison</a><a href="${href('investigation-benchmark/')}">Benchmarks</a><a href="${href('lab/')}">Map lab</a><a href="${href('docs/benchmarks/')}">Recorded results</a></div>
      <div><h2>Project</h2><a href="${repository}">GitHub ${icon('external', 13)}</a><a href="${npmPackage}">npm package ${icon('external', 13)}</a><a href="${repository}/issues">Issues ${icon('external', 13)}</a><a href="${repository}/blob/main/LICENSE">MIT license ${icon('external', 13)}</a><a href="${href('llms.txt')}">Docs for AI agents ${icon('file', 13)}</a></div>
    </div>
    <div class="build-info"><span>Source build v${escape(version)} · <a href="${repository}/commit/${sha}">${sha.slice(0, 7)}</a></span><span>No analytics. Benchmarks stay in your browser.</span></div>
  </div></footer>
  <dialog class="search-dialog" aria-labelledby="search-title">
    <div class="search-top"><label id="search-title" for="search-input" class="sr-only">Search the docs</label>${icon('search', 21)}
      <input id="search-input" type="search" placeholder="Search guides, methods, and types…" autocomplete="off" aria-describedby="search-status search-help" aria-controls="search-results">
      <button class="search-close" aria-keyshortcuts="Escape">Esc<span class="sr-only"> Close search</span></button></div>
    <p id="search-status" role="status">Type a topic to find a guide.</p>
    <button id="search-retry" class="text-button" type="button" hidden>Retry search</button>
    <nav aria-label="Search results"><ol id="search-results"></ol></nav>
    <div id="search-help"><span>↑ ↓ Navigate &nbsp; ↵ Open</span><a class="search-browse" href="${href('docs/')}">Browse documentation →</a></div>
  </dialog>
  <div class="toast" role="status" aria-live="polite"></div>
</body></html>`;
}
