import { repository } from './config.mjs';
import { icon } from './icons.mjs';

export function isolationNotice() {
  return `<div class="capability-notice" id="capability" role="status">
    <span class="status-dot"></span><span id="capability-text">Preparing this demo…</span>
    <button id="enable-isolation" hidden type="button">Retry setup</button>
  </div><p class="capability-help" id="capability-help" hidden>Setup normally runs automatically. This host may need one page refresh to enable shared memory. If your browser blocks service workers or isolation, open this page in a full browser or use a host with COOP/COEP headers. Documentation stays available. This demo requires shared memory.</p>
  <noscript><p class="capability-help">Enable JavaScript to run workers on this page.</p></noscript>`;
}

const snapshots = [
  ['owner', 'terminal', 'Main thread', 'Current state', 'state.current.stock', 'Updates as soon as you apply an edit.'],
  ['reader', 'chip', 'Worker', 'Latest snapshot', 'shared.current.stock', 'Updates when the new snapshot arrives.'],
  ['retained', 'clock', 'Worker', 'First snapshot', 'initial.stock', 'Keeps the original count after every edit.'],
];

export function playground(base) {
  return `<main id="main" class="wrap playground-page">
    <div class="page-intro">
      <div class="eyebrow">${icon('play', 16)} Live example</div>
      <h1>Snapshot playground</h1>
      <p>Connect a worker to a store with 12 headphones in stock. Change the count and see what the worker remembers.</p>
    </div>
    ${isolationNotice()}
    <div class="playground-controls">
      <button class="button primary" id="start-playground" disabled>${icon('play', 16)}${icon('check', 16)}<span>Connect a worker</span></button>
      <form id="stock-form">
        <label for="stock">Headphones in stock</label>
        <input id="stock" type="number" inputmode="numeric" min="0" max="200" step="1" value="0" required disabled>
        <button class="button secondary" id="apply-edit" disabled>Apply edit ${icon('right', 16)}</button>
      </form>
      <button class="text-button" id="stop-playground" disabled>Disconnect</button>
    </div>
    <div class="snapshot-live-grid">
      ${snapshots.map(([key, symbol, thread, title, expression, help]) => `<section class="snapshot-live ${key}">
        <div class="eyebrow">${icon(symbol, 17)} ${thread}</div>
        <h2>${title}</h2>
        <div class="stock-reading">
          <div class="stock-value" id="${key}-value">—<span>units</span></div>
          <p class="stock-status" id="${key}-availability">Not loaded</p>
        </div>
        <div class="stock-meter" aria-hidden="true">${'<i></i>'.repeat(12)}</div>
        <code>${expression}.get('headphones')</code>
        <p>${help}</p>
      </section>`).join('')}
    </div>
    <section id="snapshot-history" aria-labelledby="history-title" hidden>
      <div><h2 id="history-title">Inspect a snapshot</h2>
      <p>Choose a version for the third panel. The worker keeps the first snapshot and its six latest updates.</p></div>
      <div role="group" id="history-versions" aria-label="Worker snapshot versions"></div>
    </section>
    <div class="playground-bottom">
      <div class="event-log">
        <div class="code-label"><span>${icon('terminal', 16)} Event log</span><span>Local session</span></div>
        <ol id="snapshot-log" aria-label="Session events" tabindex="0" aria-live="polite"><li>Ready. No worker is running yet.</li></ol>
      </div>
      <div class="playground-explainer">
        <h2>Try selling out</h2><p>After connecting, leave the count at zero and click <strong>Apply edit</strong>. The main thread and the latest snapshot will show <strong>Sold out</strong>. The first snapshot will still have 12 units.</p>
        <p>Restock the headphones, then select the version that sold out. The worker can still read zero from it.</p>
        <p>Each <code>.get()</code> reads shared memory locally. The worker sends a small report so you can see its result here.</p>
        <a class="text-link" href="${base}docs/getting-started/">Build this into your app ${icon('right', 16)}</a>
      </div>
    </div>
    <p class="lab-small">Disconnect to release the session and terminate the worker. The stock is fictional. A real checkout still needs server validation.</p>
  </main>`;
}

export function lab(base) {
  return `<main id="main" class="lab-page wrap">
    <div class="page-intro">
      <div class="eyebrow">${icon('graph', 17)} Benchmark lab</div>
      <h1>Map transport</h1>
      <p>Time a numeric map from publication to the last worker’s reply. Compare shared snapshots with full copies in Immutable.js and Immer.</p>
    </div>
    ${isolationNotice()}
    <div class="lab-workspace">
      <form id="benchmark-form" class="lab-controls">
        <div class="panel-heading"><span class="small-index">01</span><h2>Set your workload</h2></div>
        <label for="entries">Dataset size</label>
        <select id="entries"><option value="1000">1,000 entries</option><option value="10000" selected>10,000 entries</option><option value="50000">50,000 entries</option></select>
        <label for="readers">Dedicated workers</label>
        <select id="readers"><option value="1">1 worker</option><option value="2" selected>2 workers</option><option value="4">4 workers</option></select>
        <dl class="workload-spec">
          <dt>Shape</dt><dd>String keys → numbers</dd>
          <dt>Samples</dt><dd>7 per path + 2 warm-ups</dd>
          <dt>Operation</dt><dd>Publish, attach, read all</dd>
        </dl>
        <button class="button primary" id="run-benchmark" disabled>Run benchmark ${icon('play', 15)}</button>
        <button class="button secondary" id="cancel-benchmark" type="button" hidden>Stop run</button>
        <p class="muted">Keep this tab in the foreground. The test uses local CPU and memory.</p>
      </form>
      <section class="lab-results" aria-labelledby="results-heading">
        <div class="panel-heading"><span class="small-index">02</span><h2 id="results-heading">Median time</h2><span class="live-label">Lower is better</span></div>
        <div id="benchmark-status" role="status" aria-live="polite">Ready to measure on your device.</div>
        <progress id="benchmark-progress" max="27" value="0" aria-label="Benchmark progress" hidden></progress>
        <div class="result-chart" id="benchmark-chart">
          ${['heaplark · shared snapshot', 'Immutable.js Map · full copy', 'Immer Map · full copy'].map(label =>
            `<div class="result-row"><div><span>${label}</span><strong>— <small>ms</small></strong></div><div class="result-track"></div></div>`).join('')}
          <p class="empty-result">No stored scores. Run the benchmark to populate this chart.</p>
        </div>
        <div id="benchmark-summary" class="result-summary" hidden></div><div id="benchmark-detail"></div>
        <div class="result-actions"><button id="export-results" class="button secondary" disabled>${icon('download', 16)} Download raw JSON</button><a href="#method">Read the method ↓</a></div>
      </section>
    </div>
    <p class="lab-small"><strong>Full copy on every publication.</strong> Each Immutable.js and Immer reader gets the entire dataset in every trial. SharedMap publishes descriptors. <a href="${base}investigation-benchmark/">Compare incremental and full-copy updates →</a></p>
    <section class="section method-section" id="method">
      <div class="eyebrow">${icon('book', 16)} Method</div>
      <h2>What the timer includes</h2>
      <p>End-to-end publication and reads. Not a memory benchmark.</p>
      <div class="method-grid">
        <div><h3>From owner to readers</h3><p>The timer covers encoding, sending to all readers, attachment or reconstruction, every lookup, and the replies. heaplark attaches read-only views. Immutable.js encodes and clones all entries, then rebuilds the map. Immer clones the map and freezes each replica.</p></div>
        <div><h3>Setup is separate</h3><p>Worker startup and library loading happen before warm-up. Dataset construction happens once and has its own reported timing. The bars exclude these costs.</p></div>
        <div><h3>Checked answers</h3><p>All three paths use the same deterministic string keys and numeric values. Each reader reports a checksum. A mismatch fails the run. The order rotates, and the median and interquartile range use all seven samples.</p></div>
        <div><h3>What changes the result</h3><p>Each trial publishes a full snapshot. Immer uses produce with Map support and default auto-freezing. Different value types, edit histories, and incremental updates can change the ranking.</p></div>
      </div>
      <div class="method-links"><a href="${base}docs/benchmarks/">Recorded collection benchmarks →</a>
        <a href="${repository}/blob/main/website/assets/bench-runner.mjs">Inspect the source ↗</a></div>
    </section>
  </main>`;
}
