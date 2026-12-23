import { recordedMemory } from './memory-template.mjs';
import { historyIntro, logFilters } from './history-template.mjs';
import { icon } from './icons.mjs';

const paths = [
  ['shared', 'WITH HEAPLARK', 'Shared snapshots', 'Both readers attach immutable collection roots. Each lookup is local.'],
  ['immutable', 'IMMUTABLE.JS', 'Persistent Lists', 'Each reader stores its own Lists and can still read earlier roots.'],
  ['immer', 'IMMER', 'Frozen arrays', 'Each reader stores frozen arrays. Appending via produce preserves earlier roots.'],
  ['native', 'WITHOUT HEAPLARK · NATIVE', 'Native arrays', 'Each reader has its own arrays. Keeping a prefix length preserves the old view.'],
];

function lane([path, label, title, description]) {
  return `<section class="comparison-lane ${path}" id="lane-${path}" aria-labelledby="title-${path}" aria-busy="false">
    <header><span class="eyebrow">${label}</span><h2 id="title-${path}">${title}</h2><p>${description}</p></header>
    <div class="comparison-flow">
      <span>Owner</span><span class="flow-transfer" id="flow-${path}">${path === 'shared' ? 'Shared roots →' : 'Cloned columns →'}</span>
      <span>Search + summary</span>
    </div>
    <div class="comparison-phase" id="phase-${path}">Not started</div>
    <dl class="comparison-metrics">
      <div><dt>Matching events</dt><dd id="matches-${path}">—</dd></div>
      <div><dt>Query + results</dt><dd id="query-${path}">—</dd></div>
      <div><dt>Publish + attach</dt><dd id="publish-${path}">—</dd></div>
      <div><dt>Event copies sent</dt><dd id="copies-${path}">—</dd></div>
    </dl>
    <p class="comparison-delivery" id="delivery-${path}">No dataset has been sent.</p>
    <div class="comparison-timeline" id="timeline-${path}" role="group" aria-label="Error counts by time bucket">
      <p>Timeline counts will appear here.</p>
    </div>
    <div class="comparison-table" tabindex="0" role="region" aria-label="${title} events">
      <table><thead><tr><th>Event</th><th>Service</th><th>Message</th></tr></thead>
        <tbody id="rows-${path}"><tr><td colspan="3">Load all four paths to compare their answers.</td></tr></tbody>
      </table>
    </div>
    <details><summary>Inspect selected event</summary><pre tabindex="0" id="detail-${path}">Select an event row.</pre></details>
  </section>`;
}

export function comparison(base) {
  return `<main id="main" class="wrap history-page comparison-page">
    ${historyIntro(base, 'compare')}
    <div class="history-setup">
      <label for="compare-size">Events
        <select id="compare-size"><option value="1000">1,000</option><option value="10000">10,000</option><option value="100000" selected>100,000</option></select>
      </label>
      <label for="compare-mode">Replica update strategy
        <select id="compare-mode">
          <option value="incremental">Incremental copy · changed events</option>
          <option value="full">Full copy · all events every update</option>
        </select>
      </label>
      <button class="button primary" id="compare-start" disabled>${icon('play', 16)} Load all four paths</button>
      <button class="text-button" id="compare-stop" disabled>Stop &amp; release</button>
    </div>
    <p class="lab-small"><strong>Incremental copy is the default.</strong> Native arrays, Immutable.js Lists and Immer arrays copy the dataset at load, then send only new events to each reader. Select <strong>full copy</strong> to resend all events on each append. Both modes query data already in the readers.</p>
    <p class="history-status" id="compare-status" role="status">Ready. Load a sample to start the workers.</p>
    <div id="comparison-workspace" aria-busy="false">
      <div class="comparison-toolbar">
        <span>Live <strong id="compare-live" data-count="0">—</strong></span>
        <span>Viewing <strong id="compare-count" data-count="0">—</strong></span>
        <span id="compare-view">Following live data</span>
        <button id="compare-freeze" class="button secondary" disabled>Freeze all views</button>
        <button id="compare-append" class="button secondary" disabled>Add 2,000 events</button>
        <button id="compare-stream" class="button secondary" disabled>Start live events</button>
      </div>
      ${logFilters(true)}
      <div class="comparison-parity" id="compare-parity" role="status">An independent reference checks every answer.</div>
      <div class="comparison-grid">${paths.map(lane).join('')}</div>
      <div class="comparison-bottom">
        <span id="compare-page">50 results per page on each path.</span>
        <div>
          <button id="compare-previous" disabled>← Previous</button><button id="compare-next" disabled>Next →</button>
          <button id="compare-export" disabled>${icon('download', 16)} Export this interaction</button>
        </div>
      </div>
    </div>
    <section class="history-notes">
      <div>
        <span class="eyebrow">What changes</span><h2>How much data moves?</h2>
        <p>The counter tracks logical event deliveries to readers, not bytes or measured heap. Loading 100,000 events into two readers sends 200,000 event copies per replica implementation. Shared mode sends memory handles and root descriptors instead.</p>
        <p>All queries return small result pages. Replies, decoded strings, wrappers and caches still allocate memory.</p>
        <a class="text-link" href="${base}historical/log-benchmark/">Benchmark both copy strategies ${icon('right', 16)}</a>
      </div>
      <div>
        <h3>How we check the comparison</h3>
        <p>All four implementations use five primitive columns and the same search functions. Each has two reader workers. Publication timings include the encoding, transfer and work needed to make the new values readable.</p>
        <details><summary>Collection updates and retained views</summary>
          <p>Immutable.js uses Lists and batched <code>withMutations</code> appends. It shares structure across versions within one worker. Each reader reconstructs Lists from cloned columns and queries them directly.</p>
          <p>Immer arrays use batched <code>produce</code> appends with default auto-freezing. Each reader freezes a full replica or appends the delta. Changed arrays copy on write within each worker.</p>
          <p>Freeze keeps the actual Immer, Immutable.js and heaplark roots. Native arrays keep the prefix length for this append-only workload.</p>
        </details>
        <h3>How to read the timings</h3>
        <p>The implementations compete for CPU. Timings cover publication and attachment separately from the queries. They exclude dataset construction, owner-side appends, startup, rendering and result checks.</p>
        <p id="compare-construction">Construction times appear after loading.</p>
      </div>
    </section>
    <p class="lab-small">Sessions are limited to 200,000 generated events. Stop terminates the coordinator and reader workers. <a href="${base}use-cases/">Explore use cases</a> · <a href="${base}historical/log-explorer/">Open the explorer</a></p>
    <p class="lab-small">Immer was not measured in the recorded Node.js memory results below.</p>
    ${recordedMemory(base)}
  </main>`;
}
