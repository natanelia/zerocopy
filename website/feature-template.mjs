import { isolationNotice } from './tools-template.mjs';
import { icon } from './icons.mjs';
import { illustration } from './illustrations.mjs';
import { LABELS } from './assets/feature-core.mjs';
import { featureMemory, featureMemoryFigure, featureMemoryData, featureMemoryEightData } from './feature-memory-charts.mjs';

const selector = `<label for="feature-count">Products
  <select id="feature-count">
    <option value="1000">1,000 · quick check</option>
    <option value="10000" selected>10,000</option>
    <option value="100000">100,000</option>
  </select></label>`;

function implementation(kind) {
  const shared = kind === 'shared';
  return `<section class="feature-design" data-feature-kind="${kind}" aria-labelledby="feature-title-${kind}">
    <span class="eyebrow">${icon(shared ? 'layers' : 'copy', 15)} ${shared ? 'SHARED BACKING' : 'LOCAL REPLICAS'}</span>
    <h3 id="feature-title-${kind}">${LABELS[kind]}</h3>
    <p class="feature-timing-label" data-timing-label>Latest read + validate</p>
    <p class="feature-primary-time"><strong data-timing>—</strong></p>
    <div class="feature-timing-track" aria-hidden="true"><div class="feature-timing-fill" data-kind="${kind}"></div></div>
    <p class="feature-delta" data-delta>Run an operation to compare.</p>
    <p class="sr-only" data-timing-context>Not measured yet.</p>
    <p data-checked class="feature-checked">No result yet</p>
    <details class="feature-correctness">
      <summary>Inspect latest read results</summary>
      <p class="lab-small" data-read-context>No completed read yet.</p>
      <dl class="feature-numbers">
        <div><dt>Found / requested</dt><dd data-found>—</dd></div>
        <div><dt>Invalid records</dt><dd data-invalid>—</dd></div>
        <div><dt>Unavailable products</dt><dd data-unavailable>—</dd></div>
      </dl>
      <p class="lab-small" data-fingerprint>No fingerprint yet.</p>
    </details>
    <details class="feature-phase-details">
      <summary>Timing breakdown</summary>
      <dl class="feature-numbers">
        <div><dt>Build · initial load</dt><dd data-build>—</dd></div>
        <div><dt>Handoff · initial load</dt><dd data-handoff>—</dd></div>
        <div><dt>Latest read + validate</dt><dd data-read>—</dd></div>
        <div><dt>Latest replace + handoff</dt><dd data-update>—</dd></div>
      </dl>
      <p class="lab-small">Build measures collection construction. Handoff includes encoding, delivery and attachment in both readers. Read timing ends when both workers reply. Replace timing runs through the update acknowledgement.</p>
    </details>
    <p data-transport class="lab-small">${shared ? 'Publications carry descriptors. Decoded objects and results still allocate.' : 'Initial load clones the dataset. Edits clone only 100 changed ID/object pairs.'}</p>
  </section>`;
}

export function featureExplorer(base) {
  return `<main id="main" class="wrap feature-page" data-feature-mode="compare">
    <div class="feature-intro">
      <div class="page-intro">
        <span class="eyebrow">${icon('compare')} Live comparison</span>
        <h1>Product catalog</h1>
        <p>Compare four ways to share the same products with two workers. Replace 100 records, then switch revisions to read the original values.</p>
        <a class="text-link" href="${base}docs/catalog/">Read the catalog guide ${icon('right', 16)}</a>
      </div>
      <div class="feature-art">${illustration('catalog')}</div>
    </div>
    ${isolationNotice()}
    <noscript><p>This example needs JavaScript. <a class="text-link" href="${base}docs/catalog/">Read the catalog guide</a>.</p></noscript>
    <div class="feature-console">
      <form id="feature-load-form" class="feature-controls">
        <h2><span>01</span> Load products</h2>
        ${selector}
        <button id="feature-load" class="button primary" disabled>${icon('play', 16)} Load all four paths</button>
        <button type="button" id="feature-stop" class="button secondary" disabled>Stop &amp; release</button>
      </form>
      <form id="feature-query-form" class="feature-controls feature-query">
        <h2><span>02</span> Inspect &amp; edit</h2>
        <label for="feature-id">Product ID
          <input id="feature-id" value="product/000000" maxlength="64" spellcheck="false" disabled>
        </label>
        <button id="feature-query" class="button secondary" disabled>Look up &amp; validate</button>
        <label for="feature-view">Read revision
          <select id="feature-view" disabled>
            <option value="current">Current</option><option value="initial">Initial · retained</option>
          </select>
        </label>
        <button id="feature-edit" type="button" class="button primary" disabled>Replace 100 products</button>
      </form>
      <p id="feature-status" role="status">Load the sample to start the workers.</p>
    </div>
    <div class="feature-revision">
      <span>Current revision <strong id="feature-revision">—</strong></span>
      <span>Viewing <strong id="feature-view-label">—</strong></span>
      <span>Each read requests <strong>1,000 IDs</strong></span>
      <a class="text-link" href="#products">View products ${icon('down', 16)}</a>
    </div>
    <section aria-labelledby="feature-timings-title">
      <div class="feature-timing-controls">
        <div><h2 id="feature-timings-title">Measured time</h2>
          <p id="feature-timing-context" role="status">Load the catalog to measure the first read.</p>
        </div>
        <label for="feature-phase">Compare one operation
          <select id="feature-phase" disabled>
            <option value="read">Latest read + validate</option><option value="build">Build collection</option>
            <option value="handoff">Initial handoff</option><option value="update">Replace + handoff</option>
          </select>
        </label>
      </div>
      <div class="feature-designs">${Object.keys(LABELS).map(implementation).join('')}</div>
      <p class="lab-small"><strong>Lower is better.</strong> Each bar shows one observation for the selected operation. Percentages are relative to native Map. All four implementations run concurrently and compete for resources.</p>
      <details class="feature-measurement"><summary>What does this measure?</summary>
        <p>Each implementation has an owner, a lookup worker and a validation worker. We check their answers against an independent reference. Timings exclude worker startup, imports, data generation, reference checks and rendering.</p>
        <p>All products are generated locally. Each session allows 12 edits. For repeated samples and medians, <a href="${base}investigation-benchmark/#performance">run the benchmark</a>.</p>
      </details>
    </section>
    <section id="products" class="feature-detail-grid" aria-label="Product results">
      <div>
        <div class="feature-section-head"><h2>Visible products</h2><span>First 12 matches</span></div>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Product lookup results">
          <table class="feature-table">
            <thead><tr><th>ID</th><th>Name</th><th>Availability</th><th>Price (cents)</th><th>Revision</th></tr></thead>
            <tbody id="feature-rows"><tr><td colspan="5">Load products to inspect the catalog.</td></tr></tbody>
          </table>
        </div>
      </div>
      <aside class="feature-inspector">
        <h2>Selected product</h2>
        <p>Choose an ID to inspect its record and run a new lookup.</p>
        <pre id="feature-detail" tabindex="0">No product loaded.</pre>
        <h3>Validation issues</h3><ul id="feature-issues"><li>No validation run yet.</li></ul>
      </aside>
    </section>
    <section class="feature-notes">
      <div><span class="eyebrow">Try it yourself</span>
        <h2>Fix a record and keep its history</h2>
        <p>Look up <code>product/000000</code>. At revision 0 it has a zero price, so validation flags it. Click <strong>Replace 100 products</strong>. Its price rises to 2,500 cents and its stock drops to zero. Select <strong>Initial · retained</strong> to read the original again.</p>
      </div>
      <div><h3>Why key records by ID?</h3>
        <p>Workers need just a few products from a large catalog. A stable key lets them look up one record directly. SharedMap preserves earlier roots while native Map copies the index once to keep the initial revision. Every replica receives only the changed records on edits.</p>
        <p>SharedMap decodes and caches JSON in each reader. Arena allocations remain until you release or compact the arena.</p>
        <a class="text-link" href="${base}investigation-benchmark/">Compare cold and cached reads ${icon('right', 16)}</a>
      </div>
    </section>
    ${featureMemory(base)}
    <p class="lab-small"><a href="${base}docs/catalog/">Implementation and limits</a> · <a href="${base}historical/log-explorer/">Historical SharedList log example</a></p>
  </main>`;
}

function recordedMemory(base) {
  if (!featureMemoryData) return `<div id="memory">${featureMemory(base)}</div>`;
  return `<section id="memory" class="benchmark-memory" aria-labelledby="benchmark-memory-title">
    <div class="feature-section-head">
      <div><span class="eyebrow">${icon('clock', 16)} Recorded in Node.js</span>
        <h2 id="benchmark-memory-title">Memory with reader workers</h2></div>
      <a class="text-link" href="${base}docs/memory-comparison/">How we measure memory ${icon('right', 16)}</a>
    </div>
    <p class="lab-small">These historical runs measured an earlier build with synthetic records. Each replica received the full catalog once and only the changed records on edits. The live test below uses your browser and measures time separately.</p>
    ${featureMemoryFigure('rss', base)}
    <details class="benchmark-details"><summary>Separate eight-reader recording</summary>
      <p class="lab-small">This run used a different host and CPU. Compare libraries within one recording to keep the hardware constant.</p>
      ${featureMemoryEightData ? featureMemoryFigure('rss-eight', base) : '<p>No eight-reader recording available.</p>'}
    </details>
  </section>`;
}

export function featureBenchmark(base) {
  return `<main id="main" class="wrap feature-page benchmark-page" data-feature-mode="benchmark">
    <div class="feature-intro">
      <div class="page-intro">
        <span class="eyebrow">${icon('graph')} Performance</span>
        <h1>Worker benchmarks</h1>
        <p>See how much memory each approach used in Node.js. Then time full objects, selected fields and repeat reads in your browser.</p>
        <nav class="benchmark-jump" aria-label="Benchmark sections">
          <a class="button primary" href="#performance">${icon('play', 16)} Run live benchmark</a>
          <a class="button secondary" href="#memory">Recorded memory ${icon('down', 15)}</a>
          <a class="text-link" href="#benchmark-method">Method &amp; evidence</a>
        </nav>
      </div>
      <div class="feature-art">${illustration('data-tables')}</div>
    </div>
    ${recordedMemory(base)}
    <section id="performance" class="benchmark-performance" aria-labelledby="benchmark-performance-title">
      <div class="feature-section-head">
        <div><span class="eyebrow">${icon('bolt', 15)} Live in your browser</span>
          <h2 id="benchmark-performance-title">Read performance</h2></div>
        <span class="benchmark-badge">Lower time is better</span>
      </div>
      <p>Read full objects with <code>.get()</code>, request selected fields with <code>getView()</code> and time the first useful answer. Each case starts with fresh workers. SharedMap accepts general objects. RecordMap packs products using a <a class="text-link" href="${base}docs/records/">declared schema</a>. Both use the <a class="text-link" href="${base}docs/builds/">source build</a>.</p>
      ${isolationNotice()}
      <noscript><p>Enable JavaScript to run the browser benchmark. Recorded results are available above.</p></noscript>
      <div class="feature-console">
        <form id="feature-benchmark-form" class="feature-controls">
          ${selector}
          <button id="feature-run" class="button primary" disabled>${icon('play', 16)} Run on my device</button>
          <button id="feature-cancel" type="button" class="button secondary" hidden>Stop run</button>
          <button id="feature-export" type="button" class="button secondary" disabled>${icon('download', 16)} Export raw JSON</button>
        </form>
        <p id="feature-benchmark-status" role="status">Two warm-ups and seven measured samples per case. All workloads run in one action.</p>
        <progress id="feature-benchmark-progress" value="0" max="189" hidden aria-label="Benchmark progress"></progress>
      </div>
      <p id="feature-build-identity" class="benchmark-identity" role="status">Checking the source build metadata…</p>
      <div id="feature-benchmark-results" aria-live="polite"></div>
    </section>
    <details id="benchmark-method" class="benchmark-details feature-method">
      <summary>Method, timing boundaries &amp; correctness</summary>
      <div class="prose">
        <h2>Four separate questions</h2>
        <ul>
          <li><strong>Full-object .get()</strong> returns ordinary, deeply frozen records. The cold query is the first access in a fresh reader. The repeat query immediately requests the same IDs. No validation pass runs between them.</li>
          <li><strong>Selective query</strong> finds available books and returns ID, name, price and revision. Native Map, Immutable.js, Immer, SharedMap and RecordMap return the same ordered result. This query skips the full-record fingerprint.</li>
          <li><strong>Construction through first answer</strong> includes construction, initial publication and the first worker round trip. Each sample is summed before taking the median. Reader work runs in parallel. We exclude worker startup, module import and compilation, fixture generation and reference checks.</li>
          <li><strong>Legacy catalog control</strong> runs the original lookup and validation tasks, including full-record fingerprint generation inside the query timer and worker response transport. Only the independent reference comparison runs after timing.</li>
        </ul>
        <h2>Equal work and retained revisions</h2>
        <p>Each sample starts with fresh owner and reader workers. Two readers receive the same 1,000 requested IDs with 910 hits and 90 misses. The new workloads capture all rows and compare every value, count, miss and position with an independent reference once the first query and repeat query finish. After 100 replacements, we check current revision 1 and retained revision 0 too.</p>
        <p>Read bars show the slower of the two readers’ local query times. The export includes both durations. Worker round trips also include scheduling, messaging and result transport. We report them separately.</p>
        <p>Replicas decode and freeze records during attachment. The zerocopy <code>.get()</code> method decodes and freezes records on demand, then can reuse its bounded cache. SharedMap reuses unchanged cached values across edits. RecordMap attaches each snapshot independently and reads fields at schema-defined offsets. We measure SharedMap <code>getView().toObject()</code> separately. It creates a fresh mutable object by default. Passing <code>{ freeze: true }</code> deeply freezes it.</p>
        <h2>Copy strategies</h2>
        <p>Incremental-copy replicas publish only changed pairs, while full-copy replicas publish the entire updated catalog. Only “Publish the edited revision” and “Replace and publish 100 products” add full-copy bars, immediately below SharedMap. Native Map makes one shallow index copy to retain revision 0. SharedMap and RecordMap publish descriptors to shared memory. Logical record-delivery counts describe records, independent of byte size or heap use.</p>
        <h2>Reproduce the displayed results</h2>
        <p>Cases rotate in a fixed order. Each run fetches and verifies the worker code once. Fresh workers evaluate that code for each sample. The versioned JSON export includes every warm-up and measured sample, source and build hashes, API and freeze contracts, IDs, browser details, publication counts, timing boundaries and correctness checks. If you interrupt a run or a case fails, you can export partial results. The charts only show medians from complete runs.</p>
        <p><a href="${base}docs/catalog/">Catalog design and original control</a> · <a href="${base}build.json">Build identity</a></p>
      </div>
    </details>
    <p class="lab-small"><a href="${base}historical/log-benchmark/">Historical SharedList benchmark</a> · <a href="${base}lab/">Map transport lab</a></p>
  </main>`;
}
