import { escape } from './render.mjs';
import { pages, projectName, repository, npmPackage } from './config.mjs';
import { nodeFiles } from './starters.mjs';

const summary = 'zerocopy is a JavaScript and TypeScript library for sharing immutable maps, lists, and sets between Web Workers and Node.js worker threads. In shared mode, workers read from one WebAssembly memory backed by a SharedArrayBuffer.';

const constraints = [
  'Each arena has one writer. Readers keep stable snapshots and read locally. An update publishes a new snapshot asynchronously.',
  'Sharing avoids cloning the dataset for each worker. Attaching handles, sending descriptors and decoding values can still cost time and allocate memory.',
  'Browser shared mode requires cross-origin isolation. Bun copies by default. Browser SharedWorker connections require explicit copy mode.',
];

export function agentDocs(base, version, sha, guides) {
  const index = [
    '# zerocopy', '', '> ' + summary, '',
    'Install with `npm install zerocopy`. These docs cover [source v' + version + '](' + repository + '/commit/' + sha + ').', '',
    'Both quickstarts use `zerocopy@' + version + '`. The [npm package](' + base + 'docs/builds/index.md) includes zerocopy/records, zerocopy/columnar, getView(), SharedList.setMany(), typed-array helpers and transferCopies.', '',
    ...constraints.flatMap(line => [line, '']),
    '## Overview', '',
    '- [Overview and runnable Node.js example](' + base + 'index.md): Two files, one shared inventory and a worker that reads both versions.',
    '- [Complete documentation](' + base + 'llms-full.txt): All guides in one Markdown file.',
  ];
  for (const group of new Set(pages.map(page => page.group))) {
    index.push('', '## ' + group, '');
    for (const page of pages.filter(item => item.group === group)) {
      index.push(`- [${page.title}](${base}docs/${page.slug}/index.md): ${page.description}`);
    }
  }
  index.push('', '## Optional', '',
    '- [npm registry metadata](https://registry.npmjs.org/zerocopy/latest): Current published version, entry points and package integrity as JSON.',
    '- [npm package](' + npmPackage + '): Published versions and installation.',
    '- [Source repository](' + repository + '): TypeScript, Rust and tests.',
    '- [Interactive playground](' + base + 'playground/): Publish an update and inspect retained values in a real browser worker.',
    '- [Live comparison](' + base + 'compare/): Compare a shared product catalog with Map, Immutable.js and Immer.',
    '- [Worker benchmarks](' + base + 'investigation-benchmark/): Run the same workloads on your machine.', '');

  const home = [
    '# zerocopy', '', summary, '',
    ...constraints.map(line => '- ' + line), '',
    '## Share a map with a Node.js worker', '',
    'Use Node.js 22.12 or newer. Run `npm install zerocopy@' + version + '` and save both files in one directory.', '',
    ...Object.entries(nodeFiles).flatMap(([name, source]) => ['### ' + name, '', '```js', source, '```', '']),
    'Run `node main.mjs`. The worker prints `12 8`. The first value comes from the original snapshot, the second from the updated one.', '',
    '## Continue', '',
    '- [Start with a Web Worker](' + base + 'docs/getting-started/)',
    '- [Read the collection API](' + base + 'docs/collections/)',
    '- [Browse all guides](' + base + 'docs/)',
    '- [Markdown index](' + base + 'llms.txt)',
    '- [npm](' + npmPackage + ') · [GitHub](' + repository + ')', '',
  ].join('\n');

  const full = [index.join('\n'), ...pages.map(page =>
    '[Read this guide online](' + base + 'docs/' + page.slug + '/)\n\n' + guides.get(page.slug))].join('\n---\n\n');
  return { home, index: index.join('\n'), full };
}

function siteVerification(verification) {
  return [
    ['google-site-verification', verification?.google],
    ['msvalidate.01', verification?.bing],
  ].map(([name, token]) => {
    if (!token) return '';
    if (!/^[a-zA-Z0-9_-]{1,256}$/.test(token)) throw new Error(`Invalid ${name} token. Use only the content value.`);
    return `<meta name="${name}" content="${token}">`;
  }).join('');
}

/** Keep metadata and visible breadcrumbs in sync. No generated ratings or dates. */
export function discoveryHead({ base, route, origin, noindex, title, description, verification }) {
  if (noindex) return '';
  const root = (origin || '') + base;
  const url = root + route;
  const docs = route.startsWith('docs/');
  const links = [
    `<link rel="describedby" href="${escape(root)}llms.txt" type="text/plain" title="zerocopy documentation for AI agents">`,
    !route || docs ? `<link rel="alternate" type="text/markdown" href="${escape(url)}index.md" title="Markdown">` : '',
  ];
  if (!origin) return links.join('');
  links.push(`<link rel="sitemap" type="application/xml" href="${escape(root)}sitemap.xml">`);
  const schema = data => {
    const json = JSON.stringify({ '@context': 'https://schema.org', ...data }).replaceAll('<', '\\u003c');
    links.push(`<script type="application/ld+json">${json}</script>`);
  };
  if (!route) {
    links.push(siteVerification(verification));
    schema({
      '@type': 'SoftwareSourceCode', '@id': repository, name: projectName, alternateName: 'zerocopy',
      description, url, codeRepository: repository, programmingLanguage: ['TypeScript', 'JavaScript'],
      license: repository + '/blob/main/LICENSE', sameAs: [npmPackage],
    });
  } else if (docs) {
    const directory = route === 'docs/';
    schema({
      '@type': directory ? 'CollectionPage' : 'TechArticle', name: title, description, url, inLanguage: 'en',
      about: { '@type': 'SoftwareSourceCode', '@id': repository, name: 'zerocopy' },
      ...(!directory && { headline: title, isPartOf: { '@type': 'CollectionPage', url: root + 'docs/', name: 'Documentation' } }),
    });
    if (!directory) schema({
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Docs', item: root + 'docs/' },
        { '@type': 'ListItem', position: 2, name: title, item: url },
      ],
    });
  }
  return links.join('');
}
