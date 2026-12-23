# HeapLark

> HeapLark is a JavaScript and TypeScript library for sharing immutable maps, lists, and sets between Web Workers and Node.js worker threads. In shared mode, workers read from one WebAssembly memory backed by a SharedArrayBuffer.

Install with `npm install heaplark`. These docs cover [source v0.3.0](https://github.com/natanelia/heaplark/commit/1c29b7a4b8dd77d71495c37e268ee62bd8161761).

Both quickstarts use `heaplark@0.3.0`. The [npm package](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/builds/index.md) includes heaplark/records, heaplark/columnar, getView(), SharedList.setMany(), typed-array helpers and transferCopies.

Each arena has one writer. Readers keep stable snapshots and read locally. An update publishes a new snapshot asynchronously.

Sharing avoids cloning the dataset for each worker. Attaching handles, sending descriptors and decoding values can still cost time and allocate memory.

Browser shared mode requires cross-origin isolation. Bun copies by default. Browser SharedWorker connections require explicit copy mode.

## Overview

- [Overview and runnable Node.js example](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/index.md): Two files, one shared inventory and a worker that reads both versions.
- [Complete documentation](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/llms-full.txt): All guides in one Markdown file.

## Start here

- [Browser quickstart](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/getting-started/index.md): Share a list of 10,000 events with a Web Worker. Add an event on the main thread and read both versions in the worker.
- [Node.js quickstart](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/nodejs/index.md): Connect a Node.js worker thread to a shared map. Keep the original stock count while the main thread publishes an update.
- [How sharing works](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/mental-model/index.md): One thread writes to shared memory. Every reader gets a stable view of the data, even while the writer is updating it.

## Build with it

- [Collections API](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/collections/index.md): Choose a collection for your data, then see its methods and examples. Compare maps, lists, sets, stacks and queues in JavaScript and TypeScript.
- [Search shared text](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/text-search/index.md): Match UTF-8 text locally without decoding every row. Exact literal search and stable snapshots.
- [Record maps](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/records/index.md): Declare a schema, read selected fields and publish immutable RecordMap snapshots to workers with heaplark/records.
- [Column tables](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/columnar/index.md): Scan the columns you need, edit rows and share snapshots with workers using heaplark/columnar.
- [Numeric ranges](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/numeric/index.md): Count numbers inside an inclusive range without making a temporary array or decoding every value in JavaScript.
- [Coordinates & bounds](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/points/index.md): Find the bounds of a set of points and count how many lie in a viewport. See what changes when you move a point.
- [State & subscriptions](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/sessions/index.md): Connect workers to a state holder, publish immutable snapshots and subscribe to updates.
- [Your own transport](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/transport/index.md): Use getWorkerData() and initWorker() to send shared collection snapshots over an existing message protocol.
- [Optional tasks](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/tasks/index.md): Send a calculation to a worker, read the shared input locally and return a small result.
- [Worker tasks & pools](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/workers/index.md): Run typed tasks with heaplark in Web Workers and Node.js worker threads. Use worker pools, MessagePorts, and SharedWorker connections.

## Integrations

- [Redux & Redux Toolkit](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/redux/index.md): Keep your Redux store and share selected immutable collections with workers. Connect heaplark to Redux Toolkit, selectors, and DevTools.
- [TanStack DB](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/tanstack/index.md): Use heaplark collection wrappers and sync-cache helpers with TanStack DB. Examples, adapter behavior, and current limits.

## Go deeper

- [npm and source builds](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/builds/index.md): Explore the new APIs in 0.3.0, check your installed package and reproduce the website build.
- [Memory & ownership](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/memory/index.md): See how a shared memory arena stores data, why snapshots retain space and when to compact.
- [SharedMap memory comparison](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/memory-comparison/index.md): Measured worker memory, shared buffer accounting, reader scaling, retained snapshots and process RAM.
- [SharedList memory archive](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/historical-sharedlist-memory/index.md): Original log-column memory measurements, preserved as a distinct historical workload.
- [Recorded benchmarks](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/benchmarks/index.md): See where heaplark is faster or slower than native collections, Immutable.js and Immer. Reproduce the timings and compare memory usage.
- [Migration](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/migration/index.md): Update older applications for changes to snapshot formats, ownership and memory lifetime.

## Use cases

- [Choose a use case](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/use-cases/index.md): Compare shared collections with native Map, structured cloning, transferred buffers and a single worker that owns the data.
- [Log explorer archive](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/log-explorer/index.md): Search, summarize and inspect a stream of events from two workers reading shared log columns.
- [Tables & dashboards](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/data-tables/index.md): Use shared columns to filter rows, build a chart and calculate totals from the same table.
- [Graphs & developer tools](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/graphs/index.md): Let workers read the same graph for layout and diagnostics while the editor accepts changes.
- [Simulation & world state](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/simulations/index.md): Give renderers and analysis workers a stable world snapshot while the simulation advances.
- [Catalog filtering](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/analytics/index.md): Read stock directly and filter a large catalog in workers.
- [Shared product catalog](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/catalog/index.md): Look up products, validate prices and stock, and retain earlier catalog revisions across workers.
- [Editors & history](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/docs/editors/index.md): Read an earlier version without stopping new edits.

## Optional

- [npm registry metadata](https://registry.npmjs.org/heaplark/latest): Current published version, entry points and package integrity as JSON.
- [npm package](https://www.npmjs.com/package/heaplark): Published versions and installation.
- [Source repository](https://github.com/natanelia/heaplark): TypeScript, Rust and tests.
- [Interactive playground](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/playground/): Publish an update and inspect retained values in a real browser worker.
- [Live comparison](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/compare/): Compare a shared product catalog with Map, Immutable.js and Immer.
- [Worker benchmarks](https://natanelia.github.io/zerocopy/previews/pr-113/b76104f4babd2705a64a5c3e4dbfab82313f2b04/investigation-benchmark/): Run the same workloads on your machine.
