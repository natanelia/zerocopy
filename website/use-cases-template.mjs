import { icon } from './icons.mjs';
import { illustration } from './illustrations.mjs';

const guides = [
  ['catalog', 'Product catalogs', 'Look up products by ID and check prices and stock. Compare the result with a retained catalog revision.'],
  ['editors', 'Editors and history', 'Keep editing a document while a worker exports the exact version you saved.'],
  ['data-tables', 'Tables and dashboards', 'Filter, group, and chart the same table in separate workers while the UI displays the visible rows.'],
  ['analytics', 'Search and filtering', 'Build facets and calculate availability across a changing catalog. Keep the filter results on one version.'],
  ['graphs', 'Dependency graphs', 'Calculate layout and find affected modules without a full graph copy for every analysis.'],
  ['simulations', 'Simulations', 'Publish a world snapshot and let rendering and analysis finish independently of the next update.'],
];

export function useCases(base) {
  return `<main id="main" class="wrap use-case-page">
    <div class="page-intro"><div class="eyebrow">${icon('grid')} Use cases</div>
      <h1>What can you share?</h1><p>Look for a large, changing dataset that several workers need to read. These six patterns show where to start.</p>
    </div>
    <div class="use-case-grid">${guides.map(([slug, title, text]) => `<a class="use-case-card" href="${base}docs/${slug}/">
      <div class="case-art ${slug}">${illustration(slug)}</div>
      <div class="case-copy"><h2>${title} ${icon('right', 20)}</h2><p>${text}</p></div>
    </a>`).join('')}</div>
    <div class="case-footnote"><div><h2>Is sharing a good fit?</h2><p>If your data fits comfortably on one thread, start with a native Map or array.</p></div>
      <a class="button secondary" href="${base}docs/use-cases/">Compare alternatives ${icon('right')}</a>
    </div>
  </main>`;
}

// The same snapshot feeds two independent jobs. Label the result of each
// one so that the diagram is useful even when illustrations are disabled.
const flows = {
  catalog: ['Product records', ['Look up an ID', 'One product'], ['Validate prices', 'Flagged IDs']],
  editors: ['Document nodes', ['Build a preview', 'Rendered page'], ['Export a revision', 'Saved file']],
  'data-tables': ['Table columns', ['Filter rows', 'Row indices'], ['Group by region', 'Region totals']],
  analytics: ['Stock by product', ['Filter by stock', 'Matching IDs'], ['Count by brand', 'Facet counts']],
  graphs: ['Nodes and edges', ['Lay out nodes', 'Coordinates'], ['Trace imports', 'Affected modules']],
  simulations: ['World state', ['Render a view', 'One frame'], ['Analyze entities', 'Activity counts']],
};

export function guideFlow(slug) {
  const flow = flows[slug];
  if (!flow) return '';
  const [input, ...readers] = flow;
  return `<figure class="guide-flow" aria-label="One snapshot and two independent readers">
    <div class="flow-input">${illustration(slug)}<small>Shared snapshot</small><strong>${input}</strong></div>
    <div class="flow-readers">${readers.map(([task, result], i) => `<div class="flow-job">
      <small>Reader 0${i+1}</small><strong>${task}</strong>
      <span>${icon('right', 14)}${result}</span>
    </div>`).join('')}</div>
  </figure>`;
}
