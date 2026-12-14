import { historyIntro, logFilters } from './history-template.mjs';
import { icon } from './icons.mjs';

export function explorer(base) {
  const jobs = [
    ['owner', 'Ingestion owner'], ['search', 'Search worker'], ['summary', 'Summary worker'], ['ui', 'UI reader'],
  ];
  return `<main id="main" class="wrap history-page explorer-page">
    ${historyIntro(base, 'explorer')}
    <div class="history-setup">
      <label for="log-size">Sample events
        <select id="log-size">
          <option value="1000">1,000 · small</option><option value="10000">10,000</option>
          <option value="100000" selected>100,000 · full example</option>
        </select>
      </label>
      <button id="load-logs" class="button primary" disabled>${icon('play', 16)} Load sample logs</button>
      <button id="stream-logs" class="button secondary" disabled>Start live events</button>
      <button id="append-logs" class="button secondary" disabled>Add 2,000 events</button>
      <button id="reset-logs" class="text-button" disabled>Stop &amp; release</button>
    </div>
    <p class="lab-small">All events are generated in this browser. The stream stops at 200,000 events.</p>
    <p id="explorer-status" class="history-status" role="status">Load the sample to start the workers. Look for the payment timeout spike.</p>
    <div class="investigation-shell" id="investigation" aria-busy="false">
      <header class="investigation-bar">
        <div><span class="eyebrow">Event stream</span><strong id="live-count" data-count="0">—</strong><span>live events</span></div>
        <div class="view-control"><span id="view-mode">Following live data</span><button id="freeze-logs" class="button secondary" disabled>Freeze investigation</button></div>
      </header>
      <div class="worker-strip" role="group" aria-label="Worker activity">
        ${jobs.map(([id, name]) => `<span>${name} <b id="${id}-state">Idle</b></span>`).join('')}
      </div>
      ${logFilters()}
      <div class="log-metrics">
        <div><span>Matching events</span><strong id="match-count">—</strong></div>
        <div><span>Errors in selection</span><strong id="error-count">—</strong></div>
        <div><span>Mean response</span><strong id="mean-latency">—</strong></div>
        <div><span>Snapshot</span><strong id="view-revision">—</strong><small id="view-count" data-count="0">No snapshot yet</small></div>
      </div>
      <section class="log-timeline" aria-label="Event timeline">
        <div class="log-section-label">
          <h2>Events over time <small>Select an interval to filter</small></h2>
          <span><i class="legend-all"></i>All <i class="legend-errors"></i>Errors</span>
        </div>
        <div id="log-bars" class="log-bars"><p>The timeline will appear after loading.</p></div>
        <div class="timeline-labels"><time id="range-start">—</time><span id="time-selection">Full time range</span><time id="range-end">—</time></div>
      </section>
      <div class="log-data">
        <section class="log-results" aria-labelledby="log-rows-title">
          <div class="log-section-label"><h2 id="log-rows-title">Latest matching events</h2><span id="query-timing">No query yet</span></div>
          <div class="log-table-scroll" tabindex="0" role="region" aria-label="Matching events">
            <table class="log-table">
              <thead><tr><th>Time (UTC)</th><th>Level</th><th>Service</th><th>Message</th><th>ms</th></tr></thead>
              <tbody id="log-rows"><tr><td colspan="5">Load the sample to search and summarize the event stream.</td></tr></tbody>
            </table>
          </div>
          <div class="log-pagination">
            <span id="page-label">50 rows per page</span>
            <div><button id="previous-logs" disabled>← Previous</button><button id="next-logs" disabled>Next →</button></div>
          </div>
        </section>
        <aside class="log-inspector" aria-labelledby="inspect-title">
          <div class="log-section-label"><h2 id="inspect-title">Inspect an event</h2></div>
          <p>Choose a message. The UI reads its fields directly from the same snapshot.</p>
          <pre id="event-detail" tabindex="0">No event selected.</pre>
          <div id="service-counts" role="group" aria-label="Matching events by service"></div>
        </aside>
      </div>
    </div>
    <details class="explorer-events"><summary>Connection and calculation log</summary><ol id="explorer-log"></ol></details>
    <section class="history-notes">
      <div>
        <span class="eyebrow">Try an investigation</span><h2>Hold one view steady</h2>
        <p>Load 100,000 events. Search for <code>timeout</code> or select the spike in the timeline. Start live events and freeze your investigation. The owner keeps adding events while your view stays on its retained snapshot.</p>
        <a class="text-link" href="${base}docs/log-explorer/">Read the implementation ${icon('right', 16)}</a>
      </div>
      <div>
        <h3>What do the workers share?</h3>
        <p>They share five immutable columns for time, service, level, latency and message. Search and summary workers receive the same snapshot descriptors. They send back row indices and small aggregates. The UI reads only visible records.</p>
        <p>Decoding strings can create local values. Views, messages and result arrays still allocate memory.</p>
        <a class="text-link" href="${base}historical/log-compare/">Compare four implementations ${icon('right', 16)}</a>
      </div>
    </section>
    <p class="lab-small">The explorer runs one pair of queries at a time and keeps only the most recent pending request. Stop terminates the workers and releases retained views. Garbage collection runs on the browser’s schedule.</p>
  </main>`;
}
