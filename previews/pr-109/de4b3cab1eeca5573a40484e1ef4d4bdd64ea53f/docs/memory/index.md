# Architecture and memory

[Documentation](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/) · [API](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/collections/) · [Migration](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/migration/)

A collection is a frozen JavaScript handle over persistent nodes in a WebAssembly memory arena. An update allocates new storage and reuses unchanged nodes. The earlier handle keeps its root and remains readable.

## Source map

The runtime is kept in flat, focused modules. Tests sit next to the modules they exercise; browser examples and checks live under `demo/`.

| Module or directory | Responsibility |
| --- | --- |
| [`shared.ts`](https://github.com/natanelia/zerocopy/blob/main/shared.ts), [`shared-registry.ts`](https://github.com/natanelia/zerocopy/blob/main/shared-registry.ts) | Public collection exports, class identity, and worker payload encoding/attachment |
| [`shared-map.ts`](https://github.com/natanelia/zerocopy/blob/main/shared-map.ts) and other `shared-*.ts` wrappers | Collection methods, snapshot descriptors, and per-class default arenas |
| [`arena.ts`](https://github.com/natanelia/zerocopy/blob/main/arena.ts) | Arena identity, allocation, WASM access, value storage, read caches, and snapshot ownership |
| [`rust/src/maps.rs`](https://github.com/natanelia/zerocopy/blob/main/rust/src/maps.rs), [`rust/src/collections.rs`](https://github.com/natanelia/zerocopy/blob/main/rust/src/collections.rs) | Hash lookups and persistent map, sequence, and heap operations |
| [`rust/src/readers.rs`](https://github.com/natanelia/zerocopy/blob/main/rust/src/readers.rs), [`rust/src/json.rs`](https://github.com/natanelia/zerocopy/blob/main/rust/src/json.rs) | Read-only text and selective JSON kernels |
| [`rust/src/numeric.rs`](https://github.com/natanelia/zerocopy/blob/main/rust/src/numeric.rs), [`rust/src/geometry.rs`](https://github.com/natanelia/zerocopy/blob/main/rust/src/geometry.rs) | Scalar/SIMD numeric reductions and geometry bounds |
| [`rust/src/memory.rs`](https://github.com/natanelia/zerocopy/blob/main/rust/src/memory.rs), [`rust/src/lib.rs`](https://github.com/natanelia/zerocopy/blob/main/rust/src/lib.rs) | Raw arena access, allocation, and Rust module selection |
| [`json-view.ts`](https://github.com/natanelia/zerocopy/blob/main/json-view.ts) | Selective JSON views and explicit materialization into JavaScript values |
| [`codec.ts`](https://github.com/natanelia/zerocopy/blob/main/codec.ts), [`types.ts`](https://github.com/natanelia/zerocopy/blob/main/types.ts) | Value types and nested-collection reconstruction |
| [`read-cache.ts`](https://github.com/natanelia/zerocopy/blob/main/read-cache.ts), [`shared-scan.ts`](https://github.com/natanelia/zerocopy/blob/main/shared-scan.ts), [`utf8.ts`](https://github.com/natanelia/zerocopy/blob/main/utf8.ts), [`set-key.ts`](https://github.com/natanelia/zerocopy/blob/main/set-key.ts) | Bounded read caching, UTF-8 support, and set-key encoding |
| [`compaction.ts`](https://github.com/natanelia/zerocopy/blob/main/compaction.ts) | Copy selected live snapshots into fresh storage |
| [`redux.ts`](https://github.com/natanelia/zerocopy/blob/main/redux.ts), [`redux-codec.ts`](https://github.com/natanelia/zerocopy/blob/main/redux-codec.ts), [`redux-heap-codec.ts`](https://github.com/natanelia/zerocopy/blob/main/redux-heap-codec.ts) | Redux integration and portable value encoding |
| [`tanstack-db-collection.ts`](https://github.com/natanelia/zerocopy/blob/main/tanstack-db-collection.ts) | Collection wrapper and sync-cache adapters |
| [`scripts/`](https://github.com/natanelia/zerocopy/blob/main/scripts) | Build and documentation checks |
| [`demo/`](https://github.com/natanelia/zerocopy/blob/main/demo) | Browser demo, module workers, and Chromium tests |
| [`proofs/`](https://github.com/natanelia/zerocopy/blob/main/proofs) | Benchmark drivers, correctness experiments, and recorded results |

## Rust WASM engine

> **Package support** This section describes the [source build](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/builds/), including JSON field views. The npm 0.2.1 package uses `get()` for JSON values.

The engine is a Rust `no_std` crate: it uses Rust's core library without its standard library or a Rust heap allocator. Its exported functions pass byte offsets, lengths, numeric values, and flags directly. This scalar ABI—the calling convention between JavaScript and WASM—does not pass Rust strings, vectors, or serialized Rust objects across the boundary. The crate has no Cargo dependencies or generated host bindings.

The Rust kernels operate on the existing shared arena records. Persistent updates allocate new path nodes where required and reuse unchanged nodes and value bytes. Read-only operations inspect published spans directly. Moving the implementation to Rust does not change the record layout, JSON encoding, snapshot descriptors, or transport version 4.

`scripts/build-wasm.mjs` builds the collection engine, scalar and SIMD numeric kernels, and geometry kernel with the toolchain pinned in `rust-toolchain.toml`. Its Binaryen pass converts compiler state placeholders into instance-local WASM globals. Build audits reject data segments, start functions, linear-memory stack use, residual state placeholders, and shared-memory writes reachable from designated reader exports. A new reader instance therefore does not initialize or overwrite the writer's shared memory.

The JavaScript API still decides when to decode a value. Ordinary object `get()` returns a cached, deeply frozen JavaScript value. [`getView()`](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/collections/#read-selected-json-fields) scans the existing UTF-8 JSON bytes and converts only requested scalars; nested objects and arrays remain views. Native JSON serialization is still used for writes, and a requested JavaScript string still needs decoding.

## Storage choices

Maps use persistent hash tries. Sets reuse map storage with encoded keys. Lists and queues use block vectors with tail storage. Queues also track a read offset. Both linked lists use the same [indexed block sequence](https://github.com/natanelia/zerocopy/blob/main/shared-block-sequence.ts). Sorted maps use a sorted-key index. Custom comparators sort entries locally during iteration. Priority queues use persistent heap nodes.

Each arena can reuse two normalized primitive map batches for reads. Each batch is limited to 16,384 entries, 131,072 UTF-16 key units and 1 MiB of value data. Creating the general address cache releases the second batch. Both linked list types share one lazily allocated 16 KiB table per arena. Each entry checks the immutable root and the exact range of a block, including partial blocks created by insertions and removals. These tables stay local to the JavaScript runtime and never enter worker payloads.

A hash lookup can reuse an immutable prefix subtrie. For a reused prefix, the reader follows the remaining packed branches in its existing data view, then checks the hash and the complete key. Collisions still require a byte comparison. The prefix directory belongs to one exact root. Sorted membership checks share the primitive lookup index with reads, and a presence-only entry never supplies a value.

An attached read-only arena uses a direct kernel lookup outside its active primitive root, including sparse JSON and view reads. For unsorted numeric maps, it caches the first 256 entries eagerly. After that, an 8 KiB bitset tracks the low 16 hash bits of successful lookups. A second encounter admits the verified value to the bounded cache. A collision can admit an entry early. It cannot substitute another key's value. A single scan stores fewer JavaScript entries, at the cost of repeating some lookups on the second pass.

A queue reader keeps the address of its last 32-element vector block. A hit requires the same root, depth and block index. Each peek still decodes the requested element, and the tail is read directly.

Ordered maps keep a persistent insertion log and store each key's insertion position in its live leaf. A staged write finds the previous leaf while inserting its replacement, so it can reuse the original position in one traversal. Iteration and compaction read the log directly for append-only snapshots. After replacements or deletions, they order the live leaves by position. They sort the remaining leaves when the log is sparse, keeping temporary storage proportional to the number of live keys. Reinserting a deleted key gives it a new position.

Repeated `SharedOrderedMap.forEach` and natural `SharedSortedMap.keys` scans can reuse one traversal per arena. The first scan retains no rows. The second records the immutable leaf order and decoded strings only if it completes. An interrupted traversal cannot publish a partial result. The cache uses a weak snapshot key, accepts 64 to 16,384 rows and holds at most 262,144 UTF-16 units of text plus addresses and array storage. A different eligible snapshot replaces the slot. Object values still go through their normal decoder, and custom comparators still run on every sort.

These choices have different costs. A scalar update can allocate path nodes, a string write needs encoding, and a JSON read can allocate decoded values. Repeated reads can hit a process-local cache. First-use construction includes memory and WASM-instance setup. None of these costs disappears because transport shares memory.

## Ownership and publication

Each arena has one allocating owner. Worker attachment creates a read-only view. The owner can create new versions while workers read old published nodes. Application messages publish complete snapshot descriptors; a reader does not follow the owner's latest JavaScript variable automatically.

The immutable contract applies to supported collection APIs. Allocation scratch, caches, and unpublished construction are mutable implementation details. Raw memory is writable by code that holds it. Shared memory is not an authentication or isolation boundary; use it only with trusted application workers.

The current transport format is **4**. Producer and reader must use compatible bundles. A descriptor needs both its matching arena and the correct collection layout. A numerical root alone is not a portable reference or a saved collection.

## Memory initialization and limits

Importing the collection, state, or worker entry point does not allocate a default arena. A collection type creates its default arena when first used. Read-only workers attach the supplied memory without allocating an unused writer for each registered type.

A new writable arena starts with **128 KiB** of backing memory and has a default maximum of **256 MiB**. The maximum is a growth ceiling, not the initial buffer size. Some browser engines reserve address space for that ceiling at creation. Requesting many large ceilings can therefore fail even for small datasets.

For incremental writes, a one-page extension can reserve up to seven additional 64 KiB pages. Larger extensions request the exact number of pages needed. If the extra capacity would exceed the memory limit, the allocator retries with the exact request. The allocation cursor and copied snapshot length include only the used prefix.

Applications that need a different ceiling can configure future arenas in each allocating thread:

```ts
import { configureMemory, SharedList } from 'zerocopy';

configureMemory({ maximumBytes: 512 * 1024 * 1024 });
const events = new SharedList('number');
```

Call `configureMemory()` before that thread creates its collections. It does not resize existing arenas or change attached memory. The limit must be a whole number of 64 KiB pages, from 128 KiB through `0x7fff0000` bytes. Higher ceilings can still fail under browser or operating-system limits. Read-only copy attachments allocate only enough pages for the received snapshot.

The source-module legacy `sharedMemory` and `sharedBuffer` bindings are populated on first collection use, explicit reset, or attachment. Use collection handles and the transport APIs instead of reading those bindings before initialization.

## Arena lifetime

Arenas are append-only and have an allocation ceiling below 2 GiB. There is no per-node reclamation. Retaining a single snapshot can retain the full arena, including unreachable intermediate nodes. Nested dependencies can retain other arenas. Queues can retain consumed prefixes, and ordered collections can retain old log entries.

An arena becomes eligible for garbage collection only when every holder releases it. Holders include collection handles, worker views, transport payloads, selectors, nested dependencies, and module-default references. Garbage collection is not immediate or guaranteed at a particular time.

`resetMap()` and the other reset functions select fresh default arenas for future collections. They do not compact existing collections or invalidate earlier snapshots. `dispose()` and `configureAutoGC()` are deprecated no-ops; they do not free individual snapshots.

## Compact at an application boundary

```ts
import { SharedMap, compact, compactMany } from 'zerocopy';

const original = new SharedMap('number').set('headphones', 12);
const owned = compact(original);
const updated = owned.set('headphones', 0);
const group = compactMany({ original, updated });

original.get('headphones');       // 12
owned.get('headphones');          // 12
group.updated.get('headphones');  // 0
```

Compaction copies live data into a fresh writable arena. Group compaction can retain shared live blobs and nested snapshots within the copied group. The source remains valid. Compaction can temporarily retain both arenas and requires CPU time, so do not put it on every Redux dispatch or frame.

After replacing live state, release old history, worker views, and payloads when the application no longer needs them. Replace relevant default arena references where applicable. Dropping a local variable alone does not prove that all other holders are gone.

A store can start with `compact(new SharedMap('number'))` to give its data a separate arena lifetime. This is a deliberate allocation, not free initialization.

## Measuring memory

Distinguish allocated payload bytes, retained backing buffers, JavaScript heap, peak temporary memory, and total process RSS. The [README measurements](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/benchmarks/#memory-shared-vs-immutablejs-vs-native) count post-GC heap plus full retained buffers, not payload bytes alone. Compaction results exclude the time and temporary peak of the copy.
