# Where zerocopy fits

[Get started](https://natanelia.github.io/zerocopy/previews/pr-106/d389a18fe7d6178e2d722cfd4ff3f3947bfd919e/docs/getting-started/) · [Collections](https://natanelia.github.io/zerocopy/previews/pr-106/d389a18fe7d6178e2d722cfd4ff3f3947bfd919e/docs/collections/) · [Memory and ownership](https://natanelia.github.io/zerocopy/previews/pr-106/d389a18fe7d6178e2d722cfd4ff3f3947bfd919e/docs/memory/)

Zerocopy is a shared-collection library, not a log engine, editor framework, or database. The product catalog is one working demonstration of a general access pattern: **large data, several readers, and versions that must remain stable**.

## Start with the problem, not the demo

| Application | What can be shared | Independent work | Why versions matter |
| --- | --- | --- | --- |
| Product catalog by ID | Product prices, stock and validation inputs | Keyed lookups and record validation | Inspect an earlier revision while sparse edits replace current objects. |
| Logs, traces, and observability | Event columns and indexes | Search, timeline counts, service summaries, visible-row inspection | Keep an investigation stable while ingestion continues. |
| Document, diagram, and design editors | Nodes, properties, and document indexes | Layout, validation, export, search | Finish work on an earlier document without blocking new edits. |
| Large tables and dashboards | Rows or primitive columns | Filters, grouping, charts, export previews | Different views can finish reading one consistent input. |
| Large product catalogs | Product records, category indexes, and availability | Facets, filtering, recommendations, UI inspection | Update the catalog without changing a running calculation's input. |
| Graphs and developer tools | Nodes, adjacency lists, symbols, dependencies | Traversal, layout, diagnostics, impact analysis | Keep results tied to the graph version that produced them. |
| Simulations and game tools | Published world state, entities, and event history | Analysis, inspection, planning, visual previews | Readers inspect a stable frame while the owner creates the next one. |

These are design patterns, not customer testimonials, measured production case studies, or guarantees of a speedup.

## The strongest fit

Consider zerocopy when the input is large enough that copying it to several workers is a meaningful cost. Those workers should need local access to the same collections, not just a small answer from one central service.

Stable versions add value when inputs change during background work. Capture a collection record for one calculation and keep it until that calculation finishes. Use a result revision check before applying output to a newer UI state.

One thread allocates in each arena. Several readers can work independently. This is not a multi-writer mutable heap or a lock-free replacement for every JavaScript object.

## Choose the simpler alternative when it fits

| Requirement | Consider first |
| --- | --- |
| Small data on one thread | Native `Map`, arrays, and ordinary objects. |
| One worker owns data and the UI only needs small results | A data-owning worker with a small message API. |
| Existing workers already apply cheap deltas | Keep the incremental replication design; measure before replacing it. |
| A binary buffer has one owner at a time | Transfer the buffer rather than creating a shared collection model. |
| SQL scans, joins, and column analytics | A database or query engine designed for those operations. |
| Persistence, recovery, or offline storage | A storage layer. Shared memory alone is not persistence. |
| Concurrent user editing or conflict resolution | A collaboration protocol or CRDT. Zerocopy does not merge edits. |
| Audio samples, video frames, tensors, or GPU data | Their native buffer/compute APIs. General collections are not automatically the best representation. |

A product catalog can also work well with one data-owning worker or native Maps with incremental replicas. The live example explains shared access; the benchmark compares alternatives instead of claiming this application can only work with zerocopy.

## Explore the implementations

[Product catalog by ID](https://natanelia.github.io/zerocopy/previews/pr-106/d389a18fe7d6178e2d722cfd4ff3f3947bfd919e/docs/catalog/): the current browser example uses a string-keyed SharedMap of JSON objects, separate lookup and validation workers, sparse replacements and a retained initial revision. It compares native Map, Immutable.js Map and Immer Map with equivalent delta publication.

[Historical log explorer](https://natanelia.github.io/zerocopy/previews/pr-106/d389a18fe7d6178e2d722cfd4ff3f3947bfd919e/docs/log-explorer/): the earlier SharedList demonstration and its original measurements remain separate historical references.

[Editors and history](https://natanelia.github.io/zerocopy/previews/pr-106/d389a18fe7d6178e2d722cfd4ff3f3947bfd919e/docs/editors/), [large tables](https://natanelia.github.io/zerocopy/previews/pr-106/d389a18fe7d6178e2d722cfd4ff3f3947bfd919e/docs/data-tables/), [catalogs](https://natanelia.github.io/zerocopy/previews/pr-106/d389a18fe7d6178e2d722cfd4ff3f3947bfd919e/docs/analytics/), [graphs](https://natanelia.github.io/zerocopy/previews/pr-106/d389a18fe7d6178e2d722cfd4ff3f3947bfd919e/docs/graphs/), and [simulations](https://natanelia.github.io/zerocopy/previews/pr-106/d389a18fe7d6178e2d722cfd4ff3f3947bfd919e/docs/simulations/): application designs with ownership and lifetime guidance. These are not full applications shipped by the library.

## Budget for the real costs

Shared backing bytes still need JavaScript handles, worker messages, and read caches. Strings and JSON can decode into local allocations. JSON values are not direct binary field access. Immutable updates allocate new nodes; storage is append-only.

Use bounded retention and planned compaction for long-running applications. Retained snapshots can keep an entire arena alive. Browser use requires cross-origin isolation. See [memory and ownership](https://natanelia.github.io/zerocopy/previews/pr-106/d389a18fe7d6178e2d722cfd4ff3f3947bfd919e/docs/memory/) before building an unbounded stream or edit history.
