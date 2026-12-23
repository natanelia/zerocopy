# Worker sharing

[Documentation](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/) · [API](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/collections/) · [Memory and ownership](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/memory/)

Use `getWorkerData()` to describe snapshots and their arenas. Use `initWorker()` to attach read-only collection views in another worker. This guide covers the transport exported by `heaplark`.

## Browser setup

Shared browser memory requires a secure context and cross-origin isolation. For a typical same-origin application, serve the document with:

```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

Check `crossOriginIsolated` in the application. Review third-party scripts, images, and frames before enabling these headers; resources may need compatible CORS or Cross-Origin-Resource-Policy settings. The [local demo server](https://github.com/natanelia/heaplark/blob/main/demo/serve.ts) supplies isolation headers.

Use a bundler that supports TypeScript module workers and `new URL(..., import.meta.url)`. Build the package first. These are two separate files. Load the library with a dynamic import after the isolation check so unsupported browsers receive a clear error before setup. Default arenas are allocated on first collection use, not on import.

**main.ts**

```ts
if (!crossOriginIsolated) {
  throw new Error('Shared worker memory requires cross-origin isolation');
}

const { SharedMap, getWorkerData } = await import('heaplark');
const worker = new Worker(new URL('./worker.ts', import.meta.url), {
  type: 'module',
});
worker.addEventListener('message', event => console.log(event.data));
worker.addEventListener('error', event => console.error(event.message));

const stock = new SharedMap('number').set('headphones', 12);
worker.postMessage(getWorkerData({ stock }, { copy: false }));
// Terminate the worker when the application no longer needs it.
```

**worker.ts**

```ts
import { initWorker, type SharedMap, type WorkerData } from 'heaplark';

self.addEventListener('message', async (event: MessageEvent<WorkerData>) => {
  try {
    const { stock } = await initWorker<{ stock: SharedMap<'number'> }>(event.data);
    self.postMessage({ ok: true, value: stock.get('headphones') });
  } catch (error) {
    self.postMessage({ ok: false, error: String(error) });
  }
});
```

Do not put the shared memory in a transfer list. Shared transport shares its backing storage; it does not detach it from the owner.

## Reading successive publications

When a worker already holds the previous attachment, pass it to `initWorker` on the next publication. For example, `const next = await initWorker(payload, { previous: current })` lets `next.products.get(id)` reuse a deeply frozen JSON value that the worker already read at the same address. `connectSharedSession` does this automatically. A standalone `initWorker(payload)` starts a fresh reader.

Reuse is limited to the existing decoded-record budget. It requires a matching arena ID, address and length. For different memory handles the reader also compares the complete byte range. Changed records decode on demand. Nested collection handles bind to the new attachment, and a weak reference lets an earlier reader be collected once the application releases it.

## Node.js

Node workers do not use browser isolation headers. Save the files below together and run `node main.mjs` from an application with the built package installed.

**main.mjs**

```js
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { SharedMap, getWorkerData } from 'heaplark';

const stock = new SharedMap('number').set('headphones', 12);
const worker = new Worker(new URL('./worker.mjs', import.meta.url), {
  workerData: getWorkerData({ stock }, { copy: false }),
});

try {
  const [value] = await once(worker, 'message');
  console.log(value); // 12
} finally {
  await worker.terminate();
}
```

**worker.mjs**

```js
import { parentPort, workerData } from 'node:worker_threads';
import { initWorker } from 'heaplark';

if (!parentPort) throw new Error('Run this file as a Node worker');
const { stock } = await initWorker(workerData);
parentPort.postMessage(stock.get('headphones'));
```

## API

### getWorkerData(structures, options?)

`structures` is a record of built-in shared collections. Record keys become names in the attached result. The payload includes the dependent arenas needed by nested snapshots.

| Option | Behavior |
| --- | --- |
| `{ copy: false }` | Send shared WebAssembly memory handles and snapshot descriptors |
| `{ copy: true }` | Copy each arena's used prefix into transport data |
| Omitted | Copy mode in Bun; shared mode otherwise |

Copy mode is not zero-copy. It also does not turn the library into a non-shared-memory browser fallback: the runtime still uses WebAssembly shared-memory arenas.

A shared payload contains metadata and memory handles, not a serialized copy of every entry. Creating JavaScript descriptors, posting the message, attaching a WASM instance, and decoding read values still cost time. Do not interpret zero-copy storage transport as zero work.

### initWorker(data)

`initWorker()` returns a promise for a frozen record of attached collection handles. In TypeScript, specify the expected record type, as in the browser example. This type parameter is not runtime schema validation or authentication.

The current wire version is 4. Attachment checks the envelope, version, arena lengths, and known structure types. Use only trusted producers with compatible builds; these checks do not validate every possible hostile pointer graph.

## Publish a new version

An attached handle is a snapshot, not a subscription. Updating a collection on the owner does not change data reachable from the worker's previous root. Send a new `getWorkerData()` payload and attach it to read the new version.

Keep publication outside reducers. Include an application revision or request ID when results can arrive out of order, and reject stale results. The transport does not schedule jobs, cancel calculations, or merge concurrent writes.

There is one allocating writer per arena. An attached worker cannot allocate updates in that arena. Use `compact()` for an independent writable copy when necessary. A copy does not alter old snapshots or revoke another worker's view.

## Lifetime and limits

Retained worker views and message payloads can keep full arenas alive. Release them when a job ends. Terminating a worker does not release references that remain on the owner. Follow the [compaction guidance](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/memory/#compact-at-an-application-boundary) for long-lived data.

Custom comparator functions cannot be transported. Strings and JSON still require decoding; some runtimes copy a requested byte range before UTF-8 decoding. Objects returned by decoding are JavaScript values local to the reader, not shared object identities.

For the transport tests, see [`workers.test.ts`](https://github.com/natanelia/heaplark/blob/main/workers.test.ts), the [Node worker check](https://github.com/natanelia/heaplark/blob/main/proofs/node-worker.mjs), and the [Chromium tests](https://github.com/natanelia/heaplark/blob/main/demo/workers.browser.test.ts). Documentation checks execute the Node pair and both browser examples directly from Markdown. The browser checks cover shared transport with isolation headers and rejection before library loading without those headers.

## Minimal browser pair

This shorter pair sends one snapshot and returns one value. It uses the same [browser setup](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/transport/#browser-setup) as the example above. Use a [state session](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/sessions/) instead when workers need later updates automatically.

**main.ts**

```ts
if (!crossOriginIsolated) {
  throw new Error('Shared worker memory requires cross-origin isolation');
}

const { SharedMap, getWorkerData } = await import('heaplark');
const worker = new Worker(new URL('./worker.ts', import.meta.url), {
  type: 'module',
});
const stock = new SharedMap('number').set('headphones', 12);

worker.postMessage(getWorkerData({ stock }, { copy: false }));
```

**worker.ts**

```ts
import { initWorker, type SharedMap, type WorkerData } from 'heaplark';

self.addEventListener('message', async (event: MessageEvent<WorkerData>) => {
  const { stock } = await initWorker<{ stock: SharedMap<'number'> }>(event.data);
  self.postMessage(stock.get('headphones'));
});
```

The worker posts `12` to the owner. Add your application's error and result handlers as needed. Terminate the worker when it is no longer needed. `getWorkerData()` and `initWorker()` control attachment; the later `.get()` is a local read.
