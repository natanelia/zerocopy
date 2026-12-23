# npm and source builds

The [browser](../../docs/getting-started.md) and [Node.js](nodejs.md) starters both use [`heaplark@0.3.0`](https://www.npmjs.com/package/heaplark/v/0.3.0). Install it in your application with:

```sh
npm install --save-exact heaplark@0.3.0
```

## What changed since 0.2.1?

| Task | API in 0.3.0 |
| --- | --- |
| Read one field from a JSON object | [`products.getView(id)?.get('price')`](../../docs/api.md#read-selected-json-fields) reads the price without decoding the whole record. |
| Look up records with a fixed shape | [RecordMap](../../docs/records.md) from `heaplark/records` locates fields by schema. |
| Filter and sum columns | [ColumnTable](../../docs/columnar.md) from `heaplark/columnar` scans numeric and boolean columns. |
| Edit several list items | [`list.setMany(entries)`](../../docs/api.md#lists-stacks-and-queues) applies a batch and returns the updated list. |
| Import and export numbers | Pass a typed array to `pushMany()`. Use `toFloat64Array()` or reuse a buffer with `copyToFloat64Array(target)`. |
| Find bounds for part of a list | [`bboxXY(points, { start, end })`](points.md) reads a range of coordinate pairs. |
| Send a private copy | In a [copy session](../../docs/worker-sessions.md#memory-and-limits), connect with `transferCopies: true` on endpoints that support transfer lists. |

Rebuild the owner and workers together when you [upgrade from 0.2.1](../../docs/migration.md#upgrade-from-021).

## Check an installed package

Run this from your application directory.

```sh
npm ls heaplark
```

A local archive can carry the same version number as a published release. To check for a particular method, save this as `check.mjs` and run `node check.mjs`.

```js
import { SharedList, SharedMap } from 'heaplark';

console.log({
  jsonViews: typeof SharedMap.prototype.getView === 'function',
  listBatchEdits: typeof SharedList.prototype.setMany === 'function',
});
```

Both checks return `true` in 0.3.0 and `false` in 0.2.1.

## Reproduce the website build

The playground and live benchmarks use the repository build identified in the footer. Follow the [source installation steps](../../docs/getting-started.md#install-the-source-package). To reproduce a particular deployment, check out the commit linked in its footer before building. Use the same build for the owner and all workers.
