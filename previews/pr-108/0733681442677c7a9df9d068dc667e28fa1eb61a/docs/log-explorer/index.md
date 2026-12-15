# Historical SharedList: A live log explorer

This is the original log-column workload. The current example is [the product catalog](https://natanelia.github.io/zerocopy/previews/pr-108/0733681442677c7a9df9d068dc667e28fa1eb61a/docs/catalog/). Its live timings and the separate recorded memory figures describe different workloads.

[All use cases](https://natanelia.github.io/zerocopy/previews/pr-108/0733681442677c7a9df9d068dc667e28fa1eb61a/docs/use-cases/) · [Try the explorer](https://natanelia.github.io/zerocopy/previews/pr-108/0733681442677c7a9df9d068dc667e28fa1eb61a/historical/log-explorer/) · [Compare architectures](https://natanelia.github.io/zerocopy/previews/pr-108/0733681442677c7a9df9d068dc667e28fa1eb61a/historical/log-benchmark/)

Search application events, inspect an error spike, and retain an investigation while new events arrive. This is a working example of zerocopy's shared-data model, not a claim that zerocopy is a log-specific library.

## What the demo runs

The sample contains up to 100,000 generated events across four services. A payment timeout spike appears in the full dataset. You can search message text, filter level and service, select a time bucket, inspect rows, and page through results.

Start live events to append 2,000 events every 1.5 seconds. Freeze an investigation to retain the displayed snapshot. The live count continues to grow while your selected view stays fixed. Search and page navigation still work on the retained version.

No production data is loaded or uploaded. Data generation is deterministic. This site is not a production log viewer, persistence service, or advertised maximum-capacity test.

## One writer, three readers

```text
Ingestion worker (allocating owner)
           │ shared snapshot session
           ▼
UI (read-only snapshot and visible rows)
           │ same captured root descriptors
           ├───────────────┐
           ▼               ▼
     Search worker    Summary worker
       row indices      small aggregates
           └───────────────┘
             one view revision
```

The owner creates five shared columns: time, service, level, latency, and message. It publishes the columns as one root group, so readers never receive mismatched column versions.

Search and summary workers receive the exact same captured collection record for each query. They do not allocate in the owner's arena. Their replies contain a page of at most 50 row indices, counts, and 60 timeline buckets. The UI uses its retained snapshot to read the selected rows directly.

Numeric columns let a summary avoid decoding messages when there is no text filter. A text search still reads strings and can allocate decoded values. This is a deliberate representation choice, not a claim that arbitrary JSON becomes zero-allocation shared records.

## The code behind the view

The simple [getting-started example](https://natanelia.github.io/zerocopy/previews/pr-108/0733681442677c7a9df9d068dc667e28fa1eb61a/docs/getting-started/) uses a list of event messages to teach connection and direct reads. The live application uses columns so each calculation reads the fields it needs.

```ts
import { SharedList } from 'zerocopy';

const before = {
  level: new SharedList('number').push(0).push(2),
  message: new SharedList('string')
    .push('Request completed')
    .push('Upstream timeout'),
};
const next = {
  level: before.level.push(2),
  message: before.message.push('Retry failed'),
};

// A local read from an earlier immutable snapshot.
before.message.get(1); // 'Upstream timeout'
before.message.size;   // 2
next.message.size;     // 3
```

The runtime modules are [owner](https://github.com/natanelia/zerocopy/blob/main/website/assets/explorer-owner.mjs), [shared column storage](https://github.com/natanelia/zerocopy/blob/main/website/assets/explorer-storage.mjs), [reader operations](https://github.com/natanelia/zerocopy/blob/main/website/assets/explorer-reader.mjs), and [UI](https://github.com/natanelia/zerocopy/blob/main/website/assets/explorer.mjs). The UI never calls a task to fetch one field.

This example uses its own small message protocol for whole search/summary requests and the library's snapshot transport. It does not require `defineTasks()`. The optional [task API](https://natanelia.github.io/zerocopy/previews/pr-108/0733681442677c7a9df9d068dc667e28fa1eb61a/docs/tasks/) is another way to schedule calculations.

## Freeze without an imaginary API

Freeze retains the actual collection record and its revision. Each calculation receives those handles. New snapshots can still arrive on the live session without replacing the retained record.

This does not use a task `.at(snapshot)` method. That method is not implemented. The ordinary task executor only guarantees at least the requested publication revision; this application's explicit snapshot transport establishes a fixed calculation input.

The UI allows one search/summary pair in flight and keeps only the latest pending request. It applies a completed result only when the user intent still matches. A new filter cannot display an old filter's late result. New live snapshots may coalesce; the displayed revision shows which one the result actually used.

## Bound the lifetime

The demo stops at 200,000 events. It retains at most one frozen investigation, one displayed result, one running query, and one pending query. A stop or reset terminates all three workers, disposes the reader connection, and drops retained handles. It does not force garbage collection or reclaim individual nodes.

The shared arena can grow while a snapshot is pinned. Retaining an earlier root does not keep memory use equal to the earlier dataset size. A production stream needs rotated segments, retention limits, and planned compaction; the demo intentionally uses a bounded session instead of pretending to solve indefinite retention.

## Measure the alternatives

The investigation benchmark compares:

- Shared columns with two independent readers and local visible-row reads.
- Immutable.js List replicas with incremental copy: batched persistent appends and only new values sent on updates.
- Immutable.js List replicas with full copy: all updated columns sent and rebuilt in each reader on every append.
- Native array replicas with incremental copy: only appended events sent on updates.
- Native array replicas with full copy: all updated columns sent to each reader on every append.
- One native-data-owning worker that returns the results and visible rows.

Both copy strategies run automatically, for six cases and 42 measured samples. They describe worker data transfer, separate from local collection updates. It measures initial sharing, a query on an attached dataset, and append + publish + query. Queries do not resend the dataset. Construction, worker startup, and DOM rendering are reported separately or excluded explicitly. Every answer is checked against an independent native-array reference. The raw export includes all samples and the build source.

For append-only arrays, an earlier view can also be retained by a length boundary. This workload does not establish that zerocopy is uniquely necessary for freezing logs. It demonstrates the uniform shared-collection model and lets you compare costs.

## Apply the pattern elsewhere

Replace events with document nodes, table rows, product records, or graph edges. The ownership model remains: one producer publishes immutable versions; multiple components read locally. See [all use cases and alternatives](https://natanelia.github.io/zerocopy/previews/pr-108/0733681442677c7a9df9d068dc667e28fa1eb61a/docs/use-cases/), not just this example.

## Watch all four implementations

Open the [four-way comparison](https://natanelia.github.io/zerocopy/previews/pr-108/0733681442677c7a9df9d068dc667e28fa1eb61a/historical/log-compare/) to apply the same controls to shared snapshots, Immutable.js Lists, Immer arrays and native arrays. All three replica baselines use **incremental copy** by default: the full initial dataset, then only appended events. Select **full copy** to resend the complete updated dataset to each reader on every append. Queries read already attached data.

All four answers are independently checked. Immutable.js queries read real Lists directly; publication includes column encoding and List reconstruction. Immer uses `produce` and freezes received arrays. Frozen views retain real immutable roots. Local structural sharing is separate from copying data between workers. Transport counters count logical event copies, not memory bytes. Use the [investigation benchmark](https://natanelia.github.io/zerocopy/previews/pr-108/0733681442677c7a9df9d068dc667e28fa1eb61a/historical/log-benchmark/) for rotated samples of both copy strategies for native arrays and Immutable.js Lists.
