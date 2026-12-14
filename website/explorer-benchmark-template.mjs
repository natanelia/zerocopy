import { recordedMemory } from './memory-template.mjs';
import { historyIntro } from './history-template.mjs';
import { icon } from './icons.mjs';

export function investigationBenchmark(base) {
  return `<main id="main" class="wrap history-page investigation-benchmark">
    ${historyIntro(base, 'benchmark')}
    <form id="investigation-bench-form" class="history-setup">
      <label for="investigation-size">Starting events
        <select id="investigation-size">
          <option value="1000">1,000</option><option value="10000" selected>10,000</option><option value="100000">100,000</option>
        </select>
      </label>
      <button id="run-investigation-bench" class="button primary" disabled>${icon('play', 16)} Run comparison</button>
      <button id="stop-investigation-bench" class="button secondary" hidden type="button">Stop comparison</button>
      <button id="export-investigation-bench" class="button secondary" disabled type="button">${icon('download', 16)} Download raw JSON</button>
    </form>
    <p class="lab-small">Keep this tab visible. Each case uses two warm-ups and seven samples for a total of 42 measured samples. All data stays in your browser.</p>
    <p id="investigation-bench-status" class="history-status" role="status">Run the comparison to measure on this device.</p>
    <div id="investigation-bench-results"></div>
    <section class="history-method">
      <h2>What gets copied?</h2>
      <p>Native arrays and Immutable.js Lists each run with two strategies. An <strong>incremental copy</strong> sends only the 2,000 new events. A <strong>full copy</strong> sends all events to each reader on every update. Queries use data already attached.</p>
      <div class="architecture-cards">
        <article><span class="eyebrow">${icon('layers', 16)} Shared</span><h3>Shared snapshots</h3><p>Two readers attach the same columns. The UI reads visible rows directly.</p></article>
        <article><span class="eyebrow">${icon('copy', 16)} Local replicas</span><h3>Immutable.js Lists</h3><p>Two workers keep persistent Lists. They append with <code>withMutations</code> or rebuild the entire List.</p></article>
        <article><span class="eyebrow">${icon('copy', 16)} Local replicas</span><h3>Native arrays</h3><p>Two workers hold native arrays. They append new values or replace all columns on update.</p></article>
        <article><span class="eyebrow">${icon('chip', 16)} Centralized</span><h3>One data owner</h3><p>One worker owns native arrays, performs both calculations and returns the first page of rows.</p></article>
      </div>
      <h2>What each phase measures</h2>
      <details><summary>Initial sharing</summary>
        <p>Send the existing input and wait for attachment in all readers. Native data uses structured cloning. Immutable.js includes plain-column encoding, structured cloning and List construction in each reader. Shared view creation is included. Queries run separately.</p>
      </details>
      <details><summary>Query an attached dataset</summary>
        <p>Run the same search and summary. Include worker messages and the first 50 materialized rows. The workers read the collections directly. Both scans yield periodically to allow cancellation.</p>
      </details>
      <details><summary>Append, publish and query</summary>
        <p>Append 2,000 events, synchronize readers and repeat the query. We time owner appends, suffix or full-column encoding, structured cloning, reader updates or reconstruction, and the query. The shared case includes immutable appends and attachment. The single data owner receives only the append batch.</p>
      </details>
      <details><summary>Boundaries and checks</summary>
        <p>A coordinator stands in for the UI. Timings exclude DOM rendering, user input, startup and module loading. Construction runs separately. Cases rotate and each answer is checked against an independent native-array reference outside the timed phase.</p>
        <p>Native readers can also preserve an earlier view of append-only data by retaining a prefix length. These results apply only to this workload. Process memory, arbitrary edits, SQL and end-to-end UI latency are outside its scope.</p>
      </details>
      <p class="lab-small"><a href="${base}lab/">Map transport lab</a> · <a href="${base}docs/benchmarks/">Historical collection results</a></p>
    </section>
    ${recordedMemory(base)}
  </main>`;
}
