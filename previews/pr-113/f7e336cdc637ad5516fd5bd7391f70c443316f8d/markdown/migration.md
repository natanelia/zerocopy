# Migration to v0.3

[Documentation](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/) · [Architecture](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/memory/) · [Worker sharing](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/transport/)

## Move from ZeroCopy to HeapLark

Existing installations of `zerocopy@0.3.0` can stay pinned. Once the HeapLark release is available, replace the dependency with `heaplark@0.3.0` and update the lockfile. Change imports from `zerocopy` to `heaplark`, keeping subpaths such as `/worker` and `/redux`. Rebuild the owner and workers together. Avoid loading both package copies in the same application.

Redux exports such as `createZerocopyCodec` remain available under their original names and as aliases such as `createHeapLarkCodec`. Leave stored checkpoints, codec keys and worker protocol strings unchanged.

## Upgrade from 0.2.1

Run `npm install heaplark@0.3.0` and rebuild the owner and worker bundles together. Use the public package imports in Node.js, Bun and the browser. The package ships compiled JavaScript with embedded WebAssembly. Remove any direct imports of TypeScript or WASM files from inside the package.

Existing collection snapshots use wire version 4. Keep using `get()` for a full object or switch to [`getView()`](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/collections/#read-selected-json-fields) for individual fields. Use [`SharedList.setMany()`](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/collections/#lists-stacks-and-queues) to apply several edits in one update.

For a fixed schema, import [RecordMap](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/records/) from `heaplark/records` for keyed lookups or [ColumnTable](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/columnar/) from `heaplark/columnar` for scans. Each has its own worker transport. Build these structures from your application data and follow the corresponding guide to share them.

## Upgrade from v0.1

The persistent engine introduced in v0.2 changes memory lifetime and binary representation. Recreate your collections from application data before sharing them.

## Keep returned snapshots

Assign the result of every update:

```ts
map = map.set('headphones', 12);
queue = queue.dequeue();
```

Earlier handles remain valid. Collection fields are frozen. `pop()` and `dequeue()` return collections rather than removed values.

## Rebuild producer and reader together

The current `WorkerData.version` is **4**. Older v0.1 pointers and intermediate v0.2 wire formats are incompatible. Rebuild worker and owner bundles together and recreate collection data. Do not mix old WASM files, stored roots, or snapshot descriptors with a new engine.

Use `getWorkerData()` and `initWorker()` rather than reconstructing a collection from a bare root. For saved application state, use the logical value codec described in the [Redux guide](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/redux/#save-and-restore-application-state), then validate the application schema. That codec copies values; it is not zero-copy persistence.

## Replace disposal assumptions

`dispose()` and `configureAutoGC()` are deprecated no-ops. Reset functions select fresh default arenas without destroying earlier snapshots. There is no automatic per-node reclamation or update-count disposal.

For long editing sessions, compact live state at a controlled boundary and release unused history, worker views, payloads, and default references. Compaction is explicit and can temporarily keep source and destination memory alive.

## Keep writes with the owner

An arena has one allocating writer. Worker attachments are read-only. Use `compact()` to create a writable owned copy when a reader must begin an independent branch of updates. Do not treat that copy as a transfer of exclusive ownership while other readers still hold the old arena.

Bun defaults to used-prefix copy transport. Node.js and compatible isolated browsers support shared transport. Test the transport used by your application; copy fallback does not provide zero-copy sharing.

## Review implementation assumptions

Linked-list APIs now use indexed block sequences. Sorted maps no longer use the earlier red-black-tree implementation. Custom comparator functions stay local and cannot be transported to workers. Refer to the current [source map](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/memory/#source-map), not early design reports, for implementation details.

Low-level buffer exports can become stale after memory growth. Prefer the current memory buffer or the public worker transport. Legacy scratch exports and raw pointer constructors are not a concurrent reader protocol.

## Adopt typed JSON values

Existing primitive and `'object'` constructors keep their runtime behavior. Use [`json<T>()`](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/collections/#typed-json-objects) for compile-time object-field checks and deeply read-only results. The helper returns `'object'` at runtime. It adds no serializer, automatic runtime validation, or new storage type.

Typed values use the existing object codec and wire version 4. Existing object readers can read these snapshots without a format migration. Consumers need the updated package to use the new TypeScript helpers. Validate unknown data before assigning it an application type; a type assertion does not check or transform existing stored values.

The Rust engine migration also preserves this object encoding, the arena record layout, and wire version 4. Installed-package users do not need Rust. Source builds now require the pinned Rust compiler and WASM target; follow [Contributing](https://github.com/natanelia/heaplark/blob/main/CONTRIBUTING.md#set-up-and-test) and rebuild through `bun run build:wasm`.

For selective reads, object maps and lists now provide [`getView()`](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/collections/#read-selected-json-fields). It returns a view over stored UTF-8 JSON without decoding and freezing the full object. Existing `get()` retains its cached, deeply frozen results. A view's `toObject()` explicitly creates a fresh mutable copy; request `{ freeze: true }` only when that detached result needs freezing.

An earlier draft of this change used a separate `'json'` descriptor with strict serialization. That draft-only descriptor has been removed. Re-create draft snapshots and worker payloads from the original application data, and re-export draft persistence data with the updated package. Native JSON rules now apply, including omitted `undefined` properties, non-finite numbers becoming `null`, negative zero becoming zero, and calls to getters or `toJSON`.

String-form nested collection types no longer resolve to `any`. Previously unchecked invalid calls can now produce compile errors. Fix those calls or use the typed descriptor helpers. `getWorkerData()` carries its producer's types to `initWorker()`, whose returned record is read-only, as it already was at runtime.

### Stricter shapes and descriptor composition

`json()` without an argument now defaults to `JsonObject | readonly JsonValue[]`, rather than leaving the shape unspecified. Use `json<Product>()` for application-field completion, or `json<Record<string, JsonValue>>()` for a general JSON dictionary. Recursive object and union shapes are supported; fixed and variadic tuples retain their positions in read types.

Declared `any` fields, including optional ones, are rejected with `exactOptionalPropertyTypes` both enabled and disabled. Broad `object` and `{}` shapes, `unknown`, methods, bigint, symbol fields, non-JSON containers, and `never` are not valid typed descriptors. Replace broad fields with a concrete JSON shape or `JsonValue`; the legacy `'object'` descriptor remains available with its existing contract.

Required `undefined` fields, undefined array elements, extra array properties, and optional tuple slots do not preserve their declared shape under JSON serialization. Model tuple alternatives as a union of complete tuples, or use an explicit `null` element. Ordinary optional object properties remain supported; omit them instead of assigning `undefined`. TypeScript cannot check finite numbers, array density, hidden prototypes, or runtime input from another process. Application validation is still required at those boundaries.

Helper results preserve their exact wire literal as well as application types. For example, `list(json<Product>())` is assignable to `'SharedList<object>'`, and `WireType<typeof descriptor>` extracts a descriptor's exact runtime string. Keep the branded value when constructing collections: widening it to a wire literal intentionally loses the application's field information. Invalid literal descriptors and unsupported set leaves are rejected by helper types and by the shared runtime parser. Parsed descriptor metadata is immutable; its cache is bounded by both entry count and key length.

### Named worker-state interfaces

`getWorkerData()`, `WorkerData<T>`, `initWorker()`, and `compactMany()` accept named state interfaces without a string index signature. Producer payloads retain collection names and each collection's `toWorkerData()` metadata type. A record must contain collections, and symbol-named entries are rejected instead of silently omitted. The explicit `initWorker<State>(untypedData)` compatibility overload remains a caller assertion, not payload validation.

Dependency collection uses an explicit stack, so deeply nested arena graphs do not consume the JavaScript call stack. This does not remove the native JSON depth limit or change the worker wire format.

### Reproduce descriptor timings

After installing development dependencies in a checkout with PR history, run `node proofs/descriptor-bench.mjs`. It compares the previous PR revision with the current source, warms both implementations, and reports interleaved median timings. These measure descriptor handling only, not end-to-end collection or JSON throughput. Timing is not a correctness gate. Existing recorded README benchmarks are unchanged.
