# Record maps

Use `RecordMap` when many records have the same shape and workers need to look them up by string key. A schema gives each field a fixed offset. A reader can check a status or fetch a nested price without parsing JSON or constructing the other fields.

Choose [SharedMap with typed JSON](https://natanelia.github.io/zerocopy/previews/pr-111/cfec8f0be9cea11c823f53303f6a6c3b46fc88b9/docs/collections/#typed-json-objects) if products have different fields or you usually replace whole objects. Choose [ColumnTable](https://natanelia.github.io/zerocopy/previews/pr-111/cfec8f0be9cea11c823f53303f6a6c3b46fc88b9/docs/columnar/) if you need a total across a fixed set of products, such as the sum of prices for available items.

Import `zerocopy/records` from the [source build](https://natanelia.github.io/zerocopy/previews/pr-111/cfec8f0be9cea11c823f53303f6a6c3b46fc88b9/docs/builds/). The published 0.2.1 package does not include this entry point.

## Build and read a snapshot

```ts
import { RecordMap } from 'zerocopy/records';

const inventory = RecordMap.from({
  name: 'string',
  available: 'boolean',
  pricing: { cents: 'uint32', discount: ['nullable', 'float64'] },
  tags: ['string'],
}, [
  ['book', {
    name: 'Field guide', available: true,
    pricing: { cents: 1800, discount: null }, tags: ['nature', 'travel'],
  }],
]);

const view = inventory.getView('book');
const cents = view?.equals('available', true)
  ? view.get('pricing').get('cents')
  : undefined;
const firstTag = view?.get('tags').at(0);

const book = inventory.get('book')!;
const updated = inventory.set('book', { ...book, available: false });
const message = updated.toWorkerData();
const reader = RecordMap.fromWorkerData(message);
```

`get(key)` returns a deeply frozen object. `getView(key)` returns a read-only view. Both return `undefined` for a missing key. A view reads individual fields with `get`, compares scalars with `equals` using strict equality and materializes a frozen record with `toObject()`. Array views expose `length`, zero-based `at(index)` and frozen `toArray()` results. An invalid index returns `undefined`.

Full reads may reuse decoded objects. Each layer caches up to 2,048 records with a combined encoded footprint of at most 2 MiB, plus up to 1,024 repeated short strings. Decoded heap size can be larger. Use keys and field values for comparisons because object identity can change.

## Declare the shape

| Field | Accepted values |
| --- | --- |
| `'string'` | JavaScript strings, preserving all UTF-16 code units |
| `'boolean'` | `true` or `false` |
| `'int32'`, `'uint32'` | Integers in the signed or unsigned 32-bit range. Both encode negative zero as zero. |
| `'float64'` | JavaScript numbers including negative zero, infinities and NaN |
| `{ field: type }` | A nonempty nested record |
| `[type]` | A dense array, possibly empty |
| `['nullable', type]` | The declared type or `null` |

Use plain records with exactly the declared fields. Every field is required, including nullable fields. The writer validates the final value of each key and owns the encoded data. It rejects missing fields, extra fields and invalid types before publishing a snapshot. For a separately declared TypeScript schema, use `as const` to preserve field types. A schema can have up to 2,048 nodes and 32 levels below the root.

## Edit and publish

`set`, `setMany`, `delete` and `deleteMany` return immutable snapshots. Keep the returned map. Repeated keys in a batch use the last value. The old snapshot and views remain valid. Use `size`, `has`, `keys()`, `values()`, `entries()` or iteration in unspecified order.

Batch related writes. A small edit usually allocates one new hash table and shares older layers. Readers check newer layers first. Writes merge similarly sized layers automatically and keep the chain at 32 layers or fewer. A merge can rewrite many records. Call `compact()` on the owner to rebuild a single layer ahead of a read-heavy phase. Each encoded layer must fit in less than 2 GiB. Construction also uses temporary private memory.

Send `message` with `worker.postMessage(message)` and call `RecordMap.fromWorkerData(event.data)` in the worker. Each message includes the schema and every layer needed to read that snapshot. Attachments are read-only and start with fresh caches. Keep a previous attachment to read an older revision. Use an application sequence number if message order matters.

Shared transport requires `SharedArrayBuffer` and [browser isolation](https://natanelia.github.io/zerocopy/previews/pr-111/cfec8f0be9cea11c823f53303f6a6c3b46fc88b9/docs/transport/). For a private snapshot, call `toWorkerData({ copy: true })` explicitly. This copies every layer into an `ArrayBuffer` and the reader takes its own copy on attachment. The default transport refuses to silently copy.

**Only exchange descriptors with trusted peers running the same build.** A descriptor grants access to all bytes, including superseded records in older layers. A peer can modify shared buffers directly. Header, schema and bounds checks cannot authenticate the contents. Use the descriptor for worker communication within an application, and use a separate format for persistent storage.
