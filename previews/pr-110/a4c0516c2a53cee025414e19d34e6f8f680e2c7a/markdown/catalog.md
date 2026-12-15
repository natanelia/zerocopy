# Shared product catalog

Use a string-keyed `SharedMap` when several workers need selected records from a large, changing catalog. The live comparison stores generated product records as JSON objects. Workers look up selected IDs and validate prices, stock and availability.

## Try the replacement

Open the [live comparison](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/compare/), load the sample and inspect `product/000000`.

1. Revision 0 has a zero price. The validation worker reports an invalid record.
2. Select **Replace 100 products**. The product gets a price of 2,500 cents, unavailable status and zero stock.
3. Select **Initial · retained**. Both workers read the original revision, including the invalid price.
4. Return to **Current**. The changed attributes are still present.

The same controls work across SharedMap, native Map, Immutable.js Map and Immer Map. Each path has a real owning worker and two real reader workers. Every result is checked against a separate generated reference. The UI receives at most 12 product records and 12 validation issues, plus counts and fingerprints.

## Store objects at stable keys

The example uses the current object codec and public batch API:

```ts
import { SharedMap, getWorkerData, json } from 'zerocopy';

type Product = {
  name: string;
  status: 'available' | 'unavailable';
  revision: number;
  attributes: { priceCents: number; stock: number };
};

const ProductValue = json<Product>();
const initial = new SharedMap(ProductValue).setMany([
  ['product/000000', {
    name: 'Product 0', status: 'available', revision: 0,
    attributes: { priceCents: 0, stock: 12 },
  }],
]);
const current = initial.setMany([
  ['product/000000', {
    name: 'Product 0', status: 'unavailable', revision: 1,
    attributes: { priceCents: 2500, stock: 0 },
  }],
]);

console.log(initial.get('product/000000')?.attributes.priceCents); // 0
console.log(current.get('product/000000')?.attributes.priceCents); // 2500

// Send this message with an existing Worker or MessagePort.
const message = getWorkerData({ products: current }, { copy: false });
```

A reader worker can attach to the supplied shared memory:

```js
import { initWorker } from 'zerocopy';

self.onmessage = async ({ data }) => {
  const { products } = await initWorker(data);
  const product = products.get('product/000000');
  self.postMessage({ priceCents: product?.attributes.priceCents });
};
```

Each `.get(id)` is a local read. JSON values decode into deeply frozen JavaScript objects in the reading thread. They are not direct binary field views. The current implementation can retain up to 2,048 decoded objects and 2 MiB of encoded object content in each arena's read cache. That byte budget is not a limit on decoded JavaScript heap. The benchmark separates first and repeated queries because the selected IDs can fit that cache. `getView(id)` is an explicitly different API for reading selected fields from bytes; a faster view query does not demonstrate faster `.get()`.

## Give every design equivalent work

The live comparison generates the same ID/object pairs for all four implementations and uses **incremental copy** for native Map, Immutable.js Map and Immer Map. Initial publication clones a native Map to each native or Immer reader, and entry pairs to each Immutable.js reader. Later publications clone only the 100 changed pairs. SharedMap sends new root descriptors backed by existing shared memory.

Every owner and reader keeps initial and current revisions. Native makes one shallow `new Map(initial)` when the first edit must preserve the initial collection. It then mutates its exclusively owned current Map on later edits. Changed objects are replaced, never mutated. Immutable.js uses `withMutations`; Immer uses one `produce` batch. These local update mechanisms are separate from data copying between workers. Sharing unchanged objects or collection structure within one worker does not share that worker’s JavaScript heap with another worker.

The benchmark's preserved legacy control measures the four baseline implementations across all phases and adds the three full-copy cases **only** for **Publish the edited revision** and **Replace and publish 100 products**:

- **Incremental copy:** clone the full catalog at load, then only the 100 changed ID/object pairs per edit.
- **Full copy:** clone the full catalog at load and the entire updated catalog to each reader on every edit, including unchanged objects. Readers rebuild or freeze the received collection and preserve their retained initial revision.

SharedMap publishes shared descriptors and appears first. For the two edited-publication phases, full-copy Native Map, Immutable.js and Immer appear immediately after SharedMap, followed by the three incremental-copy baselines. Other phases show SharedMap and incremental-copy baselines only. Full-copy samples still load identical data and verify current and retained reader snapshots; they do not duplicate construction or query measurements. The owner performs the same collection update for both copy strategies.

SharedMap uses generic object `setMany` for initial construction and replacement. This exercises object serialization and bulk object staging. The demo runs the source build identified in the footer.

## Read the measurements

> **Package support** The selective `getView()` and `toObject()` cases use the [source build](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/builds/). With npm 0.2.1, use `get()` to read object values.

The read benchmark also runs [RecordMap](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/records/) from the source build. It uses the same products and IDs with an explicit schema. A worker can read selected fields directly from the packed rows. SharedMap keeps its general object encoding. Both pay for full decoding and freezing on a cold `.get()`.

The browser benchmark starts fresh owner and reader workers for every sample and API. Its primary charts distinguish full-object `.get()`, the immediate cached repeat, and an identical selective projection using either `.get()` or `getView()`. The selective query returns ID, name, price and revision for available books; it never computes a full-record fingerprint. Explicit mutable and frozen `toObject()` materialization appears separately.

Local read times include output capture and exclude messaging. Both readers run in parallel; the chart uses the slower local duration and exports both. Construction through first answer adds construction, publication and the first complete worker round-trip **within each sample**, then computes the median. It excludes input generation and separately reported worker/module startup. Correctness checks inspect captured first and repeat answers only after both timings, then verify current and retained revisions after 100 edits.

The legacy control retains four baseline cases across input generation, construction, initial publication, first/repeated queries, owner edits and edit publication. Three additional full-copy cases measure **only** edited publication and the directly measured edit-plus-publication duration. Two warm-ups and seven measured samples per case run in rotating order: 49 measured legacy samples across seven cases. The version 4 export includes all 63 legacy records under a nested v3 workload, plus 99 records for eleven read cases. Unrelated full-copy metrics remain absent. Build and workload hashes, exact APIs, timer boundaries, raw order and failures accompany the results.

The same 1,000 IDs, 100 edits and two readers apply to every path within each workload. Baseline first queries use fresh attachments; repeated queries can use local caches. All paths, including full-copy cases, verify current and retained records against the independent reference after measured operations. Legacy fingerprints cover every requested ID and all relevant record fields; **fingerprint generation is timed**, while the independent comparison is untimed. Browser timings exclude DOM painting and do not measure memory.

The separate [recorded memory report](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/memory-comparison/) preserves the earlier synthetic-record fixture with **incremental copy only** for native, Immutable.js and Immer replicas. It does not measure this product catalog or full-copy updates. It uses fresh Node processes, 100,000 records, zero/two/four readers plus a separate eight-reader cohort and three trials per case. It reports JavaScript retention, tracked buffers, unique backing capacity, arena-used bytes and RSS separately. The original [SharedList memory report](https://natanelia.github.io/zerocopy/previews/pr-110/a4c0516c2a53cee025414e19d34e6f8f680e2c7a/docs/historical-sharedlist-memory/) remains historical evidence for its log-column workload.

## Keep the limits visible

The sample accepts no uploads. It has at most 100,000 products and 12 sparse edit revisions per session. Stop and navigation terminate the owner and reader workers. Releasing references permits collection; it does not promise immediate GC or per-node arena reclamation.

One allocating owner writes each arena. Compare a single native owner first if the UI only needs small answers and other workers do not need local data access.

## Read the live timings

The live comparison uses incremental copy and highlights milliseconds for one selected phase: the latest read and validation, collection construction, initial handoff, or replacing 100 products and handing the revision to readers. Each relative result compares that phase with native Map in the same operation. “Less time” and “more time” describe this observation only; all four implementations run concurrently. Initial-load values remain labeled revision 0 after later edits.

Worker startup and module loading are excluded. Build and handoff have separate timers. The combined replace-and-handoff value comes from its own direct timer; it does not add parallel worker times. Reads include the lookup and validation replies, but exclude the owner’s reference check and UI rendering. Matching counts and fingerprints appear under the verification details. Use the separate benchmark for repeated samples.
