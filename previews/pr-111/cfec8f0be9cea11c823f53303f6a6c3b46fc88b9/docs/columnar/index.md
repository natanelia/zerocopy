# Column tables

> **Package support** Use the [source build](https://natanelia.github.io/zerocopy/previews/pr-111/cfec8f0be9cea11c823f53303f6a6c3b46fc88b9/docs/builds/) for `zerocopy/columnar`. This module is unavailable in npm 0.2.1.

Use `ColumnTable` from `zerocopy/columnar` when you repeatedly filter or sum numeric and boolean columns across a fixed set of rows. For example, a dashboard can total the prices of active products by scanning only the price and availability columns. Edits produce new snapshots, and readers can keep using older ones.

If readers look up a product by string ID and read a few fields from a fixed schema, use [RecordMap](https://natanelia.github.io/zerocopy/previews/pr-111/cfec8f0be9cea11c823f53303f6a6c3b46fc88b9/docs/records/). If new rows keep arriving, use [SharedList](https://natanelia.github.io/zerocopy/previews/pr-111/cfec8f0be9cea11c823f53303f6a6c3b46fc88b9/docs/collections/#lists-stacks-and-queues) to append them.

```ts
import { ColumnTable, openPublisher, openReader } from 'zerocopy/columnar';

const prices = ColumnTable.fromColumns(
  { cents: 'uint32', active: 'boolean' },
  { cents: Uint32Array.of(250, 350, 400), active: [true, false, true] },
);
const updated = prices.editMany([[0, { cents: 300 }], [1, { active: true }]]);
const result = updated.aggregate([
  { column: 'active', eq: true },
  { column: 'cents', min: 300, max: 350 },
], 'cents'); // { count: 2, total: 650 }

// In a worker, pass these two messages through postMessage in this order.
const publisher = openPublisher(prices);
const reader = openReader(structuredClone(publisher.initial()));
const previous = reader.snapshot;
const latest = reader.accept(structuredClone(publisher.publish(updated)));
previous.get(0, 'cents'); // 250
latest.row(0); // { cents: 300, active: true }
```

## Construct and query

`fromColumns(schema, columns, options?)` copies equally sized inputs into owned storage. Matching numeric typed arrays use a bulk copy. `fromRows(schema, rows, options?)` reads the declared fields of each input row. Each construction starts a new arena. Use stable input until it returns.

Choose 1–64 named columns. Numeric types are `float64`, `float32`, `int32`, `uint32`, `uint16` and `uint8`. Integers must be in range. Floating point values preserve signed zero and can include NaN and infinities. Float32 values round on input. A `boolean` column accepts booleans, and `fromColumns` also accepts a Uint8Array containing only 0 and 1.

- `size` is the fixed row count. Indices start at zero. `get(index, column)` and `row(index)` return `undefined` for invalid indices. A row is a frozen copy.
- `aggregate(filters, sumColumn)` requires all filters to match. Ranges include both endpoints. Equality uses the column's stored precision. NaN matches no filter. Totals follow JavaScript addition in row order, with boolean values counted as 0 or 1.
- `editMany([[index, patch], ...])` validates each patch and keeps the last write to each cell. Unchanged results reuse the snapshot. Invalid input or an allocation failure leaves previously published snapshots usable.

## Share snapshots

Send `publisher.initial()` once to each trusted worker. That message includes the schema and shared WebAssembly memory. Subsequent calls to `publish` return only a session ID, root address and used length. The reader accepts skipped revisions, forks and older roots from that session. Use application sequence numbers if arrival order matters. After rebuilding a table, start a new publisher and reader.

For one snapshot, pass `table.descriptor()` to `ColumnTable.attach`. A shared reader can validate another root in the same arena with `attachRevision(root, used)`. A private copy uses `descriptor({ copy: true })` and copies the whole used prefix, including earlier allocations. All attached handles are read-only. The column format is separate from collection worker and Redux formats.

Shared memory requires [browser isolation](https://natanelia.github.io/zerocopy/previews/pr-111/cfec8f0be9cea11c823f53303f6a6c3b46fc88b9/docs/transport/) in browsers. Share descriptors only with trusted peers. Anyone with the memory can access its bytes, including other revisions. Reader validation checks bounds and alignment and keeps private directory addresses. It cannot prevent a peer with raw memory access from modifying payloads.

Repeated aggregates can reuse results for immutable blocks. A change to any filter column or the sum column invalidates the affected block. For floating-point sums and large integer sums, the running total entering a block must also match. This preserves row-order rounding across edits, forks and earlier snapshots.

## Budget memory

`blockRows` defaults to 256 and accepts integers from 32 to 65,536. Each batch copies each changed column block once, plus affected address pages and a root. `usedBytes` is the prefix for a snapshot. On a writer, `allocatedBytes` includes every revision in its arena, including forks. `capacityBytes` measures allocated WebAssembly pages. All three exclude JavaScript objects and temporary arrays.

Each writer or attached reader can remember up to eight recent aggregate queries. Each entry uses at most 64 KiB of typed array data, including its directory addresses. The cache is local to that reader or writer and is excluded from arena byte counts. Small tables, queries with more than 16 conditions, and tables over the metadata budget use a direct scan.

`maximumBytes` defaults to 256 MiB per table and must be a multiple of 65,536 between 65,536 and 2,147,418,112. Dropping a snapshot does not reclaim individual blocks. To bound a long edit history, periodically rebuild the rows you need in a fresh arena and release old handles and descriptors.
