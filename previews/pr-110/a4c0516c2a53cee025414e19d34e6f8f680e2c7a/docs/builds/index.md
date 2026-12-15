# npm and source builds

Use the [npm package](https://www.npmjs.com/package/zerocopy) for the [browser](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/getting-started/) and [Node.js](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/nodejs/) quickstarts. Both starters pin `zerocopy@0.2.1`. The API reference, playground and benchmarks follow the repository build identified in the footer.

## What works in npm 0.2.1?

| Task | Published API | Additional options in the source build |
| --- | --- | --- |
| Read a JSON record | `map.get(key)` or `list.get(index)` returns a decoded value | [`getView()`](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/collections/#read-selected-json-fields) reads selected fields from the stored bytes |
| Read records with a fixed shape | Store objects in SharedMap | [RecordMap](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/records/) uses schema-defined field offsets |
| Edit a map | `map.set(key, value)` or `map.setMany(entries)` | The same public methods |
| Edit several list items | Keep the list returned by each `list.set(index, value)` | [`list.setMany(entries)`](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/collections/#lists-stacks-and-queues) applies a batch |
| Import and export numbers | `list.pushMany(array)` and `new Float64Array(list.toArray())` | Typed-array inputs, `toFloat64Array()` and `copyToFloat64Array()` |
| Find the bounds of points | [`bboxXY(points)`](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/points/) reads the entire list | `bboxXY(points, { start, end })` reads a range |
| Send a private copy | [`copy: true`](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/sessions/#memory-and-limits) | `transferCopies: true` can transfer a fresh copy on supported connections |

The shared snapshot pattern works with both builds. For example, a worker on npm 0.2.1 can call `products.get(id)?.price` to read a price. The first access can decode the whole record. With the source build, `products.getView(id)?.get('price')` can read the price directly.

## Check an installed package

Run this from your application directory.

```sh
npm ls zerocopy
```

A local archive can carry the same version number as a published release. To check for a particular method, save this as `check.mjs` and run `node check.mjs`.

```js
import { SharedList, SharedMap } from 'zerocopy';

console.log({
  jsonViews: typeof SharedMap.prototype.getView === 'function',
  listBatchEdits: typeof SharedList.prototype.setMany === 'function',
});
```

Both checks return `false` in the published 0.2.1 package and `true` in the source build used here.

## Try source features

Follow the [source installation steps](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/getting-started/#install-the-source-package). To reproduce a particular deployment, check out the commit linked in its footer before building. Use the same build for the owner and all workers.
