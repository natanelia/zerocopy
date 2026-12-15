/** One route registry for navigation, search, Markdown links, and the sitemap. */
export const pages = [
  { source: 'docs/getting-started.md', slug: 'getting-started', searchTitle: 'Share data with a Web Worker in TypeScript', title: 'Browser quickstart', group: 'Start here', description: 'Share a list of 10,000 events with a Web Worker. Add an event on the main thread and read both versions in the worker.' },
  { source: 'website/content/nodejs.md', slug: 'nodejs', searchTitle: 'Share a Map between Node.js worker threads', title: 'Node.js quickstart', group: 'Start here', description: 'Connect a Node.js worker thread to a shared map. Keep the original stock count while the main thread publishes an update.' },
  { source: 'website/content/mental-model.md', slug: 'mental-model', searchTitle: 'Cloning, transferring and sharing data across workers', title: 'How sharing works', group: 'Start here', description: 'One thread writes to shared memory. Every reader gets a stable view of the data, even while the writer is updating it.' },
  { source: 'docs/api.md', slug: 'collections', searchTitle: 'SharedMap, SharedList and SharedSet API', title: 'Collections API', group: 'Build with it', description: 'Choose a collection for your data, then see its methods and examples. Compare maps, lists, sets, stacks and queues in JavaScript and TypeScript.' },
  { source: 'docs/text-search.md', slug: 'text-search', searchTitle: 'Search UTF-8 text in shared memory', title: 'Search shared text', group: 'Build with it', description: 'Match UTF-8 text locally without decoding every row. Exact literal search and stable snapshots.' },
  { source: 'docs/records.md', slug: 'records', searchTitle: 'Read typed records by key with RecordMap', title: 'Record maps', group: 'Build with it', description: 'Declare a schema, read selected fields and publish immutable RecordMap snapshots to workers with zerocopy/records.' },
  { source: 'docs/columnar.md', slug: 'columnar', searchTitle: 'Query numeric and boolean columns with ColumnTable', title: 'Column tables', group: 'Build with it', description: 'Scan the columns you need, edit rows and share snapshots with workers using zerocopy/columnar in the source build.' },
  { source: 'docs/numeric.md', slug: 'numeric', searchTitle: 'Count values in a numeric SharedList with countInRange', title: 'Numeric ranges', group: 'Build with it', description: 'Count numbers inside an inclusive range without making a temporary array or decoding every value in JavaScript.' },
  { source: 'website/content/points.md', slug: 'points', searchTitle: 'Count points in a box and find bounds with bboxXY', title: 'Coordinates & bounds', group: 'Build with it', description: 'Find the bounds of a set of points and count how many lie in a viewport. See what changes when you move a point.' },
  { source: 'docs/worker-sessions.md', slug: 'sessions', searchTitle: 'Share state and subscribe to snapshots in workers', title: 'State & subscriptions', group: 'Build with it', description: 'Connect workers to a state holder, publish immutable snapshots and subscribe to updates.' },
  { source: 'docs/worker-sharing.md', slug: 'transport', searchTitle: 'Send shared snapshots with postMessage', title: 'Your own transport', group: 'Build with it', description: 'Use getWorkerData() and initWorker() to send shared collection snapshots over an existing message protocol.' },
  { source: 'docs/task-quickstart.md', slug: 'tasks', searchTitle: 'Run typed tasks in a worker', title: 'Optional tasks', group: 'Build with it', description: 'Send a calculation to a worker, read the shared input locally and return a small result.' },
  { source: 'docs/workers.md', slug: 'workers', searchTitle: 'Worker pools, MessagePorts and SharedWorker', title: 'Worker tasks & pools', group: 'Build with it', description: 'Run typed tasks with zerocopy in Web Workers and Node.js worker threads. Use worker pools, MessagePorts, and SharedWorker connections.' },
  { source: 'docs/redux.md', slug: 'redux', searchTitle: 'Share Redux Toolkit state with workers', title: 'Redux & Redux Toolkit', group: 'Integrations', description: 'Keep your Redux store and share selected immutable collections with workers. Connect zerocopy to Redux Toolkit, selectors, and DevTools.' },
  { source: 'docs/tanstack.md', slug: 'tanstack', searchTitle: 'TanStack DB shared collections and sync cache', title: 'TanStack DB', group: 'Integrations', description: 'Use zerocopy collection wrappers and sync-cache helpers with TanStack DB. Examples, adapter behavior, and current limits.' },
  { source: 'website/content/builds.md', slug: 'builds', searchTitle: 'npm 0.2.1 and source build API differences', title: 'npm and source builds', group: 'Go deeper', description: 'Check which methods are in the published package, find alternatives for newer APIs and reproduce a build from source.' },
  { source: 'docs/architecture.md', slug: 'memory', searchTitle: 'WebAssembly memory, ownership and compaction', title: 'Memory & ownership', group: 'Go deeper', description: 'See how a shared memory arena stores data, why snapshots retain space and when to compact.' },
  { source: 'docs/feature-map-memory.md', slug: 'memory-comparison', searchTitle: 'SharedMap vs Map and Immutable.js memory usage', title: 'SharedMap memory comparison', group: 'Go deeper', description: 'Measured worker memory, shared buffer accounting, reader scaling, retained snapshots and process RAM.' },
  { source: 'docs/memory-comparison.md', slug: 'historical-sharedlist-memory', searchTitle: 'SharedList worker memory measurements (archive)', title: 'SharedList memory archive', group: 'Go deeper', description: 'Original log-column memory measurements, preserved as a distinct historical workload.' },
  { source: 'docs/benchmarks.md', slug: 'benchmarks', searchTitle: 'JavaScript collection benchmarks and methodology', title: 'Recorded benchmarks', group: 'Go deeper', description: 'See where zerocopy is faster or slower than native collections, Immutable.js and Immer. Reproduce the timings and compare memory usage.' },
  { source: 'docs/migration.md', slug: 'migration', searchTitle: 'Migration to zerocopy v0.2', title: 'Migration', group: 'Go deeper', description: 'Update older applications for changes to snapshot formats, ownership and memory lifetime.' },
  { source: 'docs/use-cases.md', slug: 'use-cases', searchTitle: 'When to share a collection across JavaScript workers', title: 'Choose a use case', group: 'Use cases', description: 'Compare shared collections with native Map, structured cloning, transferred buffers and a single worker that owns the data.' },
  { source: 'website/content/log-explorer.md', slug: 'log-explorer', searchTitle: 'Search shared logs with two readers (archive)', title: 'Log explorer archive', group: 'Use cases', description: 'Search, summarize and inspect a stream of events from two workers reading shared log columns.' },
  { source: 'website/content/data-tables.md', slug: 'data-tables', searchTitle: 'Filter and summarize shared tables in Web Workers', title: 'Tables & dashboards', group: 'Use cases', description: 'Use shared columns to filter rows, build a chart and calculate totals from the same table.' },
  { source: 'website/content/graphs.md', slug: 'graphs', searchTitle: 'Share a dependency graph between workers', title: 'Graphs & developer tools', group: 'Use cases', description: 'Let workers read the same graph for layout and diagnostics while the editor accepts changes.' },
  { source: 'website/content/simulations.md', slug: 'simulations', searchTitle: 'Publish simulation snapshots for rendering and analysis', title: 'Simulation & world state', group: 'Use cases', description: 'Give renderers and analysis workers a stable world snapshot while the simulation advances.' },
  { source: 'website/content/analytics.md', slug: 'analytics', searchTitle: 'Filter a shared product catalog in workers', title: 'Catalog filtering', group: 'Use cases', description: 'Read stock directly and filter a large catalog in workers.' },
  { source: 'website/content/catalog.md', slug: 'catalog', searchTitle: 'Look up and validate products with SharedMap', title: 'Shared product catalog', group: 'Use cases', description: 'Look up products, validate prices and stock, and retain earlier catalog revisions across workers.' },
  { source: 'website/content/editors.md', slug: 'editors', searchTitle: 'Keep stable document snapshots during edits', title: 'Editors & history', group: 'Use cases', description: 'Read an earlier version without stopping new edits.' },
];
export const projectName = 'natanelia/zerocopy';
export const repository = `https://github.com/${projectName}`;
export const npmPackage = 'https://www.npmjs.com/package/zerocopy';
/** Restrict a deployment prefix to clean URL path segments. */
export function basePath(value = '/') {
  if (!/^\/(?:[A-Za-z0-9_-]+\/)*$/.test(value)) throw new Error('SITE_BASE must be / or a path such as /zerocopy/');
  return value;
}

// Each symbol below points to its main guide or reference section. Many more
// sections mention these names in examples, including historical reports.
export const searchTerms = {
  'getting-started': 'browser quickstart vite install npm web worker',
  'getting-started#set-up-the-browser': 'coop coep crossoriginisolated isolation headers',
  'nodejs': 'node node.js worker_threads',
  'mental-model': 'sharedarraybuffer snapshot snapshots clone cloning copy postmessage',
  'mental-model#clone-transfer-or-share': 'structuredclone transferable arraybuffer transfer clone postmessage',
  'mental-model#one-writer-many-readers': 'writer readers',
  'collections': 'collections api',
  'collections#choose-a-collection': 'choose choosing collection structure structures ordered vs sorted',
  'builds': 'versions release releases availability published missing',
  'numeric': 'numeric countinrange zerocopy/numeric',
  'points': 'geometry bboxxy countpointsinbox coordinates zerocopy/geometry',
  'collections#lists-stacks-and-queues': 'sharedlist sharedstack sharedqueue tofloat64array copytofloat64array',
  'collections#maps': 'sharedmap sharedorderedmap sharedsortedmap',
  'collections#sets': 'sharedset sharedorderedset sharedsortedset',
  'collections#linked-list-interfaces': 'sharedlinkedlist shareddoublylinkedlist',
  'collections#priority-queues': 'sharedpriorityqueue',
  'collections#typed-json-objects': 'json json<t>',
  'collections#read-selected-json-fields': 'getview toobject',
  'sessions#automatic-shared-state': 'createstate connectsharedsession',
  'sessions#subscriptions-and-async-work': 'subscribe unsubscribe',
  'workers#use-a-worker-pool': 'pool',
  'workers#connect-a-sharedworker': 'sharedworker',
  'transport#getworkerdatastructures-options': 'getworkerdata',
  'transport#initworkerdata': 'initworker',
  'redux': 'redux toolkit',
  'tanstack': 'tanstack',
  'memory#rust-wasm-engine': 'wasm webassembly',
  'memory#compact-at-an-application-boundary': 'compact compaction',
};
