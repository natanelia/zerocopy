import { icon } from './icons.mjs';
import { isolationNotice } from './tools-template.mjs';
import { SERVICES, LEVELS } from './assets/explorer-core.mjs';

const demos = {
  explorer: ['search', 'Explorer', 'Log explorer', 'Find the spike in payment timeouts. Freeze the results and watch new events arrive while the workers keep reading your snapshot.'],
  compare: ['compare', 'Compare', 'Compare event streams', 'Run one search across shared snapshots, Immutable.js Lists, Immer arrays and native arrays. Compare the results and count the events each approach sends.'],
  benchmark: ['graph', 'Benchmark', 'Log benchmarks', 'Time a search and a summary on the same event stream, then append 2,000 events and repeat. Six cases cover shared snapshots, local replicas and a single owner.'],
};

export function historyIntro(base, current) {
  const [symbol, , title, description] = demos[current];
  const tabs = Object.entries(demos).map(([key, [, label]]) =>
    `<a href="${base}historical/log-${key}/"${current === key ? ' aria-current="page"' : ''}>${label}</a>`
  ).join('');
  return `<div class="historical-notice">
    <span>${icon('clock', 16)} Historical SharedList log workload</span>
    <a class="text-link" href="${base}compare/">Current product catalog ${icon('right', 15)}</a>
  </div>
  <div class="page-intro">
    <span class="eyebrow">${icon(symbol, 16)} Log analysis</span>
    <h1>${title}</h1><p>${description}</p>
    <nav aria-label="Historical log examples" class="history-tabs">${tabs}<a href="${base}docs/log-explorer/">Guide ${icon('external', 14)}</a></nav>
  </div>
  ${isolationNotice()}
  <noscript><p>This experiment needs JavaScript. <a class="text-link" href="${base}docs/log-explorer/">Read the implementation guide</a>.</p></noscript>`;
}

export function logFilters(compare = false) {
  const id = compare ? 'compare' : 'log';
  const options = values => values.map((name, i) => `<option value="${i}">${name}</option>`).join('');
  return `<form id="${compare ? 'compare-form' : 'log-query'}" class="log-filters">
    <label class="log-search" for="${id}-term">Search messages
      <input id="${id}-term" type="search" maxlength="128" placeholder="Try timeout…" disabled>
    </label>
    <label for="${id}-service">Service
      <select id="${id}-service" disabled><option value="-1">All services</option>${options(SERVICES)}</select>
    </label>
    <label for="${id}-level">Level
      <select id="${id}-level" disabled><option value="-1">All levels</option>${options(LEVELS)}</select>
    </label>
    <button id="${compare ? 'compare-query' : 'query-logs'}" class="button secondary" disabled>${icon('search', 16)} ${compare ? 'Search all four' : 'Search'}</button>
    <button id="${compare ? 'compare-clear' : 'clear-time'}" class="text-button" type="button" hidden>Clear time range ×</button>
  </form>`;
}
