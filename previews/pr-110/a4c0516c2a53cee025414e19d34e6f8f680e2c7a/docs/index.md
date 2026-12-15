# zerocopy

> zerocopy is a JavaScript and TypeScript library for sharing immutable maps, lists, and sets between Web Workers and Node.js worker threads. In shared mode, workers read from one WebAssembly memory backed by a SharedArrayBuffer.

Install with `npm install zerocopy`. These docs cover [source v0.2.1](https://github.com/natanelia/zerocopy/commit/565bfd39fd5168bda5804978ab0523b999912b47).

The two quickstarts use npm 0.2.1. This source build adds getView(), SharedList.setMany(), typed-array helpers and transferCopies. See the [package comparison](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/builds/index.md) before using those APIs.

Each arena has one writer. Readers keep stable snapshots and read locally. An update publishes a new snapshot asynchronously.

Sharing avoids cloning the dataset for each worker. Attaching handles, sending descriptors and decoding values can still cost time and allocate memory.

Browser shared mode requires cross-origin isolation. Bun copies by default. Browser SharedWorker connections require explicit copy mode.

## Overview

- [Overview and runnable Node.js example](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/index.md): Two files, one shared inventory and a worker that reads both versions.
- [Complete documentation](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/llms-full.txt): All guides in one Markdown file.

## Start here

- [Browser quickstart](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/getting-started/index.md): Share a list of 10,000 events with a Web Worker. Add an event on the main thread and read both versions in the worker.
- [Node.js quickstart](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/nodejs/index.md): Connect a Node.js worker thread to a shared map. Keep the original stock count while the main thread publishes an update.
- [How sharing works](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/mental-model/index.md): One thread writes to shared memory. Every reader gets a stable view of the data, even while the writer is updating it.

## Build with it

- [Collections API](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/collections/index.md): zerocopy API reference for shared immutable maps, lists, sets, typed JSON, and nested collections in JavaScript and TypeScript.
- [Search shared text](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/text-search/index.md): Match UTF-8 text locally without decoding every row. Exact literal search and stable snapshots.
- [Record maps](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/records/index.md): Declare a schema, read selected fields and publish immutable RecordMap snapshots to workers with zerocopy/records.
- [Column tables](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/columnar/index.md): Scan the columns you need, edit rows and share snapshots with workers using zerocopy/columnar in the source build.
- [Numeric ranges](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/numeric/index.md): Count numbers inside an inclusive range without making a temporary array or decoding every value in JavaScript.
- [Coordinates & bounds](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/points/index.md): Find the bounds of a set of points and count how many lie in a viewport. See what changes when you move a point.
- [State & subscriptions](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/sessions/index.md): Connect workers to a state holder, publish immutable snapshots and subscribe to updates.
- [Your own transport](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/transport/index.md): Use getWorkerData() and initWorker() to send shared collection snapshots over an existing message protocol.
- [Optional tasks](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/tasks/index.md): Send a calculation to a worker, read the shared input locally and return a small result.
- [Worker tasks & pools](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/workers/index.md): Run typed tasks with zerocopy in Web Workers and Node.js worker threads. Use worker pools, MessagePorts, and SharedWorker connections.

## Integrations

- [Redux & Redux Toolkit](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/redux/index.md): Keep your Redux store and share selected immutable collections with workers. Connect zerocopy to Redux Toolkit, selectors, and DevTools.
- [TanStack DB](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/tanstack/index.md): Use zerocopy collection wrappers and sync-cache helpers with TanStack DB. Examples, adapter behavior, and current limits.

## Go deeper

- [npm and source builds](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/builds/index.md): Check which methods are in the published package, find alternatives for newer APIs and reproduce a build from source.
- [Memory & ownership](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/memory/index.md): See how a shared memory arena stores data, why snapshots retain space and when to compact.
- [SharedMap memory comparison](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/memory-comparison/index.md): Measured worker memory, shared buffer accounting, reader scaling, retained snapshots and process RAM.
- [SharedList memory archive](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/historical-sharedlist-memory/index.md): Original log-column memory measurements, preserved as a distinct historical workload.
- [Recorded benchmarks](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/benchmarks/index.md): See where zerocopy is faster or slower than native collections, Immutable.js and Immer. Reproduce the timings and compare memory usage.
- [Migration](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/migration/index.md): Update older applications for changes to snapshot formats, ownership and memory lifetime.

## Use cases

- [Choose a use case](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/use-cases/index.md): Compare shared collections with native Map, structured cloning, transferred buffers and a single worker that owns the data.
- [Log explorer archive](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/log-explorer/index.md): Search, summarize and inspect a stream of events from two workers reading shared log columns.
- [Tables & dashboards](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/data-tables/index.md): Use shared columns to filter rows, build a chart and calculate totals from the same table.
- [Graphs & developer tools](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/graphs/index.md): Let workers read the same graph for layout and diagnostics while the editor accepts changes.
- [Simulation & world state](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/simulations/index.md): Give renderers and analysis workers a stable world snapshot while the simulation advances.
- [Catalog filtering](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/analytics/index.md): Read stock directly and filter a large catalog in workers.
- [Shared product catalog](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/catalog/index.md): Look up products, validate prices and stock, and retain earlier catalog revisions across workers.
- [Editors & history](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/editors/index.md): Read an earlier version without stopping new edits.

## Optional

- [npm registry metadata](https://registry.npmjs.org/zerocopy/latest): Current published version, entry points and package integrity as JSON.
- [npm package](https://www.npmjs.com/package/zerocopy): Published versions and installation.
- [Source repository](https://github.com/natanelia/zerocopy): TypeScript, Rust and tests.
- [Interactive playground](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/playground/): Publish an update and inspect retained values in a real browser worker.
- [Live comparison](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/compare/): Compare a shared product catalog with Map, Immutable.js and Immer.
- [Worker benchmarks](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/investigation-benchmark/): Run the same workloads on your machine.
