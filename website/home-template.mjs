import { siTypescript, siJavascript, siNodedotjs, siBun, siRedux, siWebassembly } from 'simple-icons';
import { icon, logo } from './icons.mjs';
import { codeBlock, escape } from './render.mjs';
import { cityDemo } from './city-demo.mjs';
import { npmPackage } from './config.mjs';
import { nodeFiles } from './starters.mjs';

function technologies(base) {
  const links = [
    [siJavascript, 'JavaScript', 'docs/collections/'],
    [siTypescript, 'TypeScript', 'docs/collections/#typed-json-objects'],
    [siNodedotjs, 'Node.js', 'docs/nodejs/'],
    [null, 'Web Workers', 'docs/getting-started/#set-up-the-browser'],
    [siBun, 'Bun', 'docs/transport/#getworkerdatastructures-options'],
    [siRedux, 'Redux', 'docs/redux/'],
    [siWebassembly, 'WebAssembly', 'docs/memory/#rust-wasm-engine'],
  ];
  return `<nav class="technologies" aria-label="Languages, runtimes and integrations"><div class="wrap">
    ${links.map(([symbol, name, route]) => `<a href="${base}${route}">${symbol ? logo(symbol, 25) : icon('browser', 27)}${name}</a>`).join('')}
  </div></nav>`;
}

function memoryScene() {
  return `<figure class="memory-scene" data-model="shared" aria-label="Shared and cloned storage">
    <div class="scene-stage">
      <canvas width="1500" height="1080" aria-hidden="true"></canvas>
      <div class="clone-caption" aria-hidden="true"><strong>4 separate stores</strong>1 original + 3 full copies</div>
      <div class="scene-nodes" aria-hidden="true">
        <span>Main thread</span><span>Worker 01</span><span>Worker 02</span><span>Worker 03</span>
      </div>
    </div>
    <figcaption>
      <div class="scene-controls needs-js">
        <div class="segmented" role="group" aria-label="Storage model">
          <button data-storage="shared" aria-pressed="true">${icon('layers', 16)}Shared</button>
          <button data-storage="cloned" aria-pressed="false">${icon('copy', 16)}Cloned</button>
        </div>
        <button type="button" class="pause-scene" title="Pause animation" aria-label="Pause animation">${icon('pause', 16)}${icon('play', 16)}</button>
      </div>
      <span id="storage-count" role="status" class="sr-only">The main thread and three workers share one backing store.</span>
    </figcaption>
  </figure>`;
}

const walkthrough = [
  ['owner', 'Create a collection', 'Store 12 pens in a SharedMap. The main thread owns the map and writes updates.'],
  ['reader', 'Read from a worker', 'Connect the worker to the same memory once. Each .get() reads locally without sending a message.'],
  ['update', 'Publish an update', 'Change the count to 8. When the new snapshot arrives, the worker can still read 12 from the original.'],
];

// Highlight steps without inserting line numbers into the copyable code.
function exampleFile(text, file) {
  return codeBlock(text, file, 'js').replace(/<code>([\s\S]*?)<\/code>/, (_, source) =>
    `<code>${source.split('\n').map(line => {
      const statement = line.replace(/<[^>]+>/g, '');
      const step = statement.includes('state.update') ? 'update'
        : /^const (stock|state) =/.test(statement) && file === 'main.mjs' ? 'owner'
        : /const before =|console\./.test(statement) ? 'reader' : '';
      return `<span class="source-line"${step ? ` data-instruction="${step}"` : ''}>${line}</span>`;
    }).join('\n')}</code>`);
}

function steps() {
  return `<ol class="walkthrough">${walkthrough.map(([key, title, detail], index) => `<li>
    <button type="button" data-step="${key}" aria-pressed="${index === 0}"><span>0${index + 1}</span>${title}</button>
    <p>${detail.replace(/SharedMap|\.get\(\)/g, word => `<code>${word}</code>`)}</p></li>`).join('')}</ol>`;
}

function questions(base) {
  const items = [
    ['What does “zero copy” mean?', 'zerocopy lets Web Workers and Node.js worker threads read the same immutable collections. In shared mode, workers attach to one backing store through SharedArrayBuffer and WebAssembly. Connecting and publishing still send descriptors. Decoding a string or turning a JSON record into a JavaScript object can still allocate.', 'mental-model', 'See how sharing works'],
    ['Which runtimes support it?', 'Node.js worker threads support shared memory. Dedicated Web Workers require cross-origin isolation, including the COOP and COEP response headers. Bun copies snapshots by default. Browser SharedWorker connections need explicit copy mode.', 'workers/#browser-setup', 'Check the setup'],
    ['Can multiple workers write at once?', 'Each memory arena has one writer. Other threads read immutable snapshots. Send edits to the owner or create a separate collection with its own writer. Plan for compaction in long-running applications.', 'memory', 'Understand ownership'],
    ['When should I use a native Map instead?', 'For small collections or work on a single thread, a native Map or array is usually simpler. Try zerocopy when several workers need the same large, changing input and copying it is expensive.', 'use-cases', 'Compare alternatives'],
  ];
  return `<div class="answers">${items.map(([title, content, route, label]) => `<details>
    <summary>${title}<span aria-hidden="true"></span></summary><p>${content}</p>
    <a class="text-link" href="${base}docs/${route}${route.includes('#') ? '' : '/'}">${label} ${icon('right', 15)}</a>
  </details>`).join('')}</div>`;
}

export function home(base, version) {
  const { 'main.mjs': main, 'worker.mjs': reader } = nodeFiles;
  return `<main id="main">
    <section class="product-hero" aria-labelledby="product-title">
      <div class="hero-inner wrap">
        <div class="product-intro">
          <a class="release-link" href="${npmPackage}/v/${escape(version)}"><span class="status-dot"></span> v${escape(version)} <span>Available on npm</span>${icon('external', 14)}</a>
          <h1 id="product-title">One dataset.<br>Many workers.<br><span>Zero copies.</span></h1>
          <p>A JavaScript and TypeScript library for sharing immutable maps, lists, and sets across workers without cloning your data.</p>
          <div class="product-actions">
            <a class="quickstart button primary" href="${base}docs/getting-started/">Get started ${icon('right', 18)}</a>
            <div class="install-command"><span aria-hidden="true">$</span><code>npm i zerocopy</code><button type="button" class="copy-install" aria-label="Copy npm install command" title="Copy npm install command" disabled>${icon('copy', 17)}${icon('check', 17)}</button></div>
          </div>
        </div>
        ${memoryScene()}
      </div>
    </section>
    ${technologies(base)}
    <section class="wrap code-section section" id="how-it-works">
      <div class="explanation" data-reveal>
        <div class="eyebrow">${icon('code', 18)} How it works</div>
        <h2>One writer.<br>Many readers.</h2>
        ${steps()}
        <a href="${base}docs/mental-model/" class="text-link">Explore the memory model ${icon('right', 16)}</a>
      </div>
      <figure class="worker-example" aria-label="Runnable Node.js worker example" data-reveal>
        <div class="code-demo">
          <div class="code-tabs needs-js" role="tablist" aria-label="Node.js example files">
            <button role="tab" aria-selected="true" id="tab-owner" aria-controls="panel-owner" data-code-tab="owner">${icon('file', 15)}main.mjs</button>
            <button role="tab" aria-selected="false" id="tab-reader" aria-controls="panel-reader" tabindex="-1" data-code-tab="reader">${icon('file', 15)}worker.mjs</button>
          </div>
          <div id="panel-owner" role="tabpanel" aria-labelledby="tab-owner">${exampleFile(main, 'main.mjs')}</div>
          <div id="panel-reader" role="tabpanel" aria-labelledby="tab-reader" data-inactive>${exampleFile(reader, 'worker.mjs')}</div>
          <div class="example-result">${icon('terminal', 18)}<code>node main.mjs</code><samp>12 &nbsp;8</samp></div>
        </div>
        <figcaption>Save both files, then run <code>node main.mjs</code> to see the original and updated counts. <a href="${base}docs/nodejs/">Open the Node.js quickstart ${icon('right', 15)}</a></figcaption>
      </figure>
    </section>
    <section class="home-labs section">
      <div class="wrap">
        <div class="eyebrow">${icon('chip', 17)} Interactive demos</div>
        <h2>Test it with real workers.</h2>
        <div class="product-links">
          <article data-reveal><div class="mini-scene mini-catalog" aria-hidden="true">${Array.from({ length: 48 }, (_, index) => `<i style="--order:${index % 12}"></i>`).join('')}</div><div>
            <h3><a href="${base}compare/">Try the product catalog</a>${icon('right', 21)}</h3>
            <p>Change 100 products and look up the same ID before and after the edit. Compare four ways of keeping a catalog in sync.</p>
          </div></article>
          <article data-reveal><div class="mini-scene mini-timing" aria-hidden="true">${Array.from({ length: 42 }, (_, i) => `<i style="--order:${i};--height:${Math.round(34 + 16 * Math.sin(i * .55) + i * .69 + 11 * Math.sin(i * 1.63))}%"></i>`).join('')}</div><div>
            <h3><a href="${base}investigation-benchmark/">Run benchmarks</a>${icon('right', 21)}</h3>
            <p>Measure first and repeat reads on your device. Check the results against a reference and download the raw samples.</p>
          </div></article>
        </div>
      </div>
      ${cityDemo(base)}
    </section>
    <section class="wrap faq-section section" id="worker-architecture">
      <div><div class="eyebrow">${icon('book', 17)} Before you build</div><h2>Common questions</h2>
        <a href="${base}docs/collections/" class="text-link">Browse the API ${icon('right', 15)}</a></div>
      ${questions(base)}
    </section>
  </main>`;
}
