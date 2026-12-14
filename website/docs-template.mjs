import { escape } from './render.mjs';
import { pages as allGuides, repository } from './config.mjs';
import { guideFlow } from './use-cases-template.mjs';
import { icon } from './icons.mjs';
import { starters } from './starters.mjs';

const groupIcons = {
  'Start here': 'book', 'Build with it': 'code', Integrations: 'branch', 'Go deeper': 'layers', 'Use cases': 'grid',
};

function starterPanel(slug, base) {
  const browser = slug === 'getting-started';
  const links = [
    ['getting-started', 'browser', 'Browser'], ['nodejs', 'terminal', 'Node.js'],
  ].map(([path, symbol, label]) => `<a href="${base}docs/${path}/"${path === slug ? ' aria-current="page"' : ''}>${icon(symbol, 16)}${label}</a>`).join('');
  return `<div class="starter-panel">
    <nav aria-label="Quickstart runtime">${links}</nav>
    <div class="starter-download">
      <div><strong>${browser ? 'Vite + TypeScript' : 'Node.js + JavaScript'}</strong>
      <p>Unzip the starter, then run <code>npm install</code> and <code>npm start</code> in its folder.</p></div>
      <a class="button secondary" href="${starters[slug]}" download="zerocopy-${browser ? 'browser' : 'node'}.zip">${icon('download', 16)}Download starter</a>
    </div>
  </div>`;
}

// This schematic counts backing stores only, independent of the size and
// overhead of thread-local handles. The demo is usable without shared memory.
function storageDiagram() {
  return `<figure class="sharing-card" data-model="shared" aria-label="Storage model">
    <div class="diagram-toolbar">
      <div class="segmented needs-js" role="group" aria-label="Storage model">
        <button data-storage="shared" aria-pressed="true">Shared</button>
        <button data-storage="cloned" aria-pressed="false">Cloned</button>
      </div>
      <strong id="storage-count" role="status">1 backing store</strong>
    </div>
    <div class="diagram">
      <div class="owner-node"><span id="owner-thread">Dedicated worker</span><strong>Writer</strong></div>
      <div class="wire"></div>
      <div class="arena">
        <span id="arena-label">Shared backing storage</span>
        <div class="memory-grid" aria-hidden="true">${'<i></i>'.repeat(24)}</div>
      </div>
      <div class="wire"></div>
      <div id="reader-nodes">${[1, 2, 3].map(n => `<div class="reader-node">Worker ${n}<small>Read-only view</small></div>`).join('')}</div>
    </div>
    <div class="diagram-controls needs-js">
      <label>Writer location<select id="writer-thread"><option value="worker">Dedicated worker</option><option value="main">Main thread</option></select></label>
      <div><label for="worker-count">Readers <output id="worker-count-value">3</output></label>
        <input id="worker-count" type="range" min="1" max="4" value="3"></div>
    </div>
    <figcaption>Each reader has its own JavaScript handles. This diagram counts copies of the data, excluding the memory those handles use.</figcaption>
  </figure>`;
}

function collectionLinks() {
  const common = [
    ['maps', 'SharedMap', 'get(key)'],
    ['lists-stacks-and-queues', 'SharedList', 'get(index)'],
    ['sets', 'SharedSet', 'has(value)'],
  ];
  return `<nav class="api-links" aria-label="Collection shortcuts">
    ${common.map(([id, name, method]) => `<a href="#${id}">
      <strong>${name} ${icon('down', 15)}</strong><code>.${method}</code>
    </a>`).join('')}
    <a href="#choose-a-collection">All collections ${icon('down', 15)}</a>
  </nav>`;
}

function pagination(page, pages, base) {
  const group = pages.filter(p => p.group === page.group);
  const index = group.indexOf(page);
  const links = [[group[index - 1], 'prev', 'Previous', 'left'], [group[index + 1], 'next', 'Next', 'right']]
    .filter(([p]) => p).map(([p, rel, label, arrow]) =>
      `<a class="doc-${rel}" rel="${rel}" href="${base}docs/${p.slug}/"><span>${label}</span><strong>${icon(arrow, 16)}${escape(p.title)}</strong></a>`);
  return links.length ? `<nav class="doc-pagination" aria-label="More in ${escape(page.group)}">${links.join('')}</nav>` : '';
}

export function docsLayout(page, html, toc, pages, base, sha) {
  const groups = [...new Set(pages.map(p => p.group))];
  const guideGroups = groups.map(group => `<div class="sidebar-group">
    <div class="group-heading">${icon(groupIcons[group], 16)}<h2>${escape(group)}</h2></div>
    <ul>${pages.filter(p => p.group === group).map(p => `<li><a href="${base}docs/${p.slug}/"${p.slug === page.slug ? ' aria-current="page"' : ''}>${escape(p.title)}</a></li>`).join('')}</ul>
  </div>`).join('');
  const contents = `<nav aria-label="On this page"><ol>${toc.map(item => `<li class="toc-level-${item.depth}"><a href="#${escape(item.id)}">${escape(item.text)}</a></li>`).join('')}</ol></nav>`;

  // Keep repository-specific navigation available without repeating the
  // entire documentation breadcrumb above the first paragraph.
  const related = html.match(/^<p><a [^>]+>(?:README|Documentation|Get started|All use cases)<\/a> · .*?<\/p>\n/)?.[0];
  if (related) html = html.slice(related.length);
  // The quickstart lead and install panel already explain this example.
  if (page.slug === 'getting-started' && html.includes('<h2 id="before-you-start">')) {
    html = html.slice(html.indexOf('<h2 id="before-you-start">'));
  }
  if (page.slug === 'mental-model') html = html.replace('<h2 ', storageDiagram() + '<h2 ');
  const starter = starters[page.slug] ? starterPanel(page.slug, base) : '';
  const activeGroup = escape(page.group);
  return `<div class="docs-layout">
    <aside class="docs-sidebar" aria-label="Guide index"><nav aria-label="Documentation">${guideGroups}</nav>
      <a class="sidebar-lab" href="${base}investigation-benchmark/">${icon('graph', 15)} Worker benchmarks</a></aside>
    <main class="doc-main" id="main">
      <details class="mobile-docs-menu"><summary>${icon('menu', 17)} Browse documentation ${icon('down', 16)}</summary><nav aria-label="All documentation">${guideGroups}</nav></details>
      <div class="doc-meta">
        <nav class="doc-breadcrumb" aria-label="Breadcrumb"><a href="${base}docs/">Docs</a><span>/</span> ${activeGroup}</nav>
        <button class="copy-page" data-markdown="${base}docs/${page.slug}/index.md">${icon('copy', 15)}${icon('check', 15)}Copy Markdown</button>
      </div>
      <h1>${escape(page.title)}</h1><p class="doc-description">${escape(page.description)}</p>
      ${toc.length ? `<details class="mobile-page-menu"><summary>${icon('list', 17)} On this page ${icon('down', 16)}</summary>${contents}</details>` : ''}
      ${starter}
      ${page.slug === 'collections' ? collectionLinks() : ''}
      ${guideFlow(page.slug)}
      <article class="prose">${html}</article>
      ${related ? `<nav class="doc-related" aria-label="Related guides">${related}</nav>` : ''}
      <div class="doc-bottom"><a href="${base}docs/${page.slug}/index.md" type="text/markdown">${icon('file', 15)} Open Markdown</a>
        <a href="${repository}/blob/${sha}/${page.source}">${icon('github', 16)} View source</a>
        <a href="${repository}/issues/new">Improve this guide ${icon('external', 14)}</a></div>
      ${pagination(page, pages, base)}
    </main>
    <aside class="doc-toc" aria-label="Page contents">
      ${toc.length ? `<div class="group-heading">${icon('list', 16)}On this page</div>${contents}` : ''}
      <a class="toc-help" href="${base}playground/">${icon('play', 15)} Try the playground</a>
    </aside>
  </div>`;
}

export function docsDirectory(base) {
  const groups = [...new Set(allGuides.map(page => page.group))];
  return `<main id="main" class="directory wrap">
    <div class="directory-intro">
      <div class="page-intro">
        <div class="eyebrow">${icon('book', 17)} zerocopy</div>
        <h1>Documentation</h1>
        <p>Share immutable collections across JavaScript workers. Start with a working example or go straight to the <a href="${base}docs/collections/">API reference</a>.</p>
      </div>
      <aside class="agent-docs" aria-label="Docs for AI agents">
        <h2>${icon('terminal', 19)} Docs for AI agents</h2>
        <p>Give a coding assistant the index to find a guide, or load all ${allGuides.length} guides as Markdown.</p>
        <a href="${base}llms.txt">llms.txt ${icon('right', 14)}</a>
        <a href="${base}llms-full.txt">llms-full.txt ${icon('right', 14)}</a>
      </aside>
    </div>
    ${groups.map(group => `<section class="directory-group" id="${groupIcons[group]}">
      <h2>${icon(groupIcons[group], 20)}${escape(group)}</h2>
      <ul>${allGuides.filter(page => page.group === group).map(page => `<li><a href="${base}docs/${page.slug}/">
        <h3>${escape(page.title)}${icon('right', 16)}</h3><p>${escape(page.description)}</p>
      </a></li>`).join('')}</ul>
    </section>`).join('')}
  </main>`;
}
