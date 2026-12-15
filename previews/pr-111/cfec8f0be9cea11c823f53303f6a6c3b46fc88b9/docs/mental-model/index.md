# How sharing works

Sending a JavaScript `Map` through `postMessage()` makes a copy for each worker. In shared mode, zerocopy stores the collection in WebAssembly memory backed by a `SharedArrayBuffer`. Each connected worker has a local handle that points to the same bytes.

With three readers, cloning creates four stores including the writer’s original. Sharing uses one. The number of local JavaScript handles still grows with the reader count.

## Clone, transfer or share?

Suppose three workers need the same catalog and the main thread still needs to display prices. The question is who needs access after a message arrives.

| Approach | What the sender keeps | A good fit |
| --- | --- | --- |
| Clone a native `Map` with `postMessage(map)` | Its original map. Each worker gets a separate copy. | Small inputs or infrequent updates |
| Transfer an `ArrayBuffer` with `postMessage(buffer, [buffer])` | A detached buffer. The receiver takes ownership of its bytes. | A pipeline where only one thread needs the bytes at a time |
| Share a zerocopy `SharedMap` through a session | A writable owner and stable snapshots for readers, all backed by the same arena | Repeated reads from a large, changing collection |

The first option uses the [structured clone algorithm](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Structured_clone_algorithm). A native `Map` cannot be put on the [transfer list](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects). With a raw `SharedArrayBuffer`, you can design your own data layout and synchronization. zerocopy provides a collection API and immutable snapshots on top of shared storage.

For a browser app, check [cross-origin isolation](https://natanelia.github.io/zerocopy/previews/pr-111/cfec8f0be9cea11c823f53303f6a6c3b46fc88b9/docs/getting-started/#set-up-the-browser) before choosing shared mode. To try the same idea without a web server, [run the Node.js example](https://natanelia.github.io/zerocopy/previews/pr-111/cfec8f0be9cea11c823f53303f6a6c3b46fc88b9/docs/nodejs/).

## Three things, three jobs

**Collections hold data.** A `SharedMap`, `SharedList`, or `SharedSet` has ordinary synchronous read methods. Collections work without a state holder.

**Sessions distribute snapshots.** A state holder tracks the current collection handles. A session makes new snapshots available to connected workers.

**Tasks schedule calculations.** They are optional. Use them to run a whole catalog filter or analysis. Keep individual `.get()` calls local.

[Watch actual snapshots in the playground](https://natanelia.github.io/zerocopy/previews/pr-111/cfec8f0be9cea11c823f53303f6a6c3b46fc88b9/playground/).

## Connect once. Read locally.

After the [initial connection](https://natanelia.github.io/zerocopy/previews/pr-111/cfec8f0be9cea11c823f53303f6a6c3b46fc88b9/docs/getting-started/), a worker can capture its received state and read it directly:

```ts
const snapshot = shared.current;
const first = snapshot.stock.get('headphones');
const second = snapshot.stock.get('keyboard');
```

This is an excerpt inside an already connected worker. No request goes to the owner for either lookup. The library may still decode a string or JSON value locally.

## One writer. Many readers.

An arena is a region of backing memory. Each arena has one allocating writer. Other threads attach read-only snapshots. Shared memory does not make allocating writes safe from several threads.

An update stores the changed parts and reuses unchanged nodes. The previous version still points to the original values. A worker can finish a calculation on that snapshot while the owner keeps editing.

To change data, send a command to its owner. To create an independent writable copy, use explicit compaction. Both decisions belong in your application's ownership model.

## Current means received, not instantaneous

On the owner, `state.current` changes synchronously. A worker's `shared.current` means the newest snapshot **that worker has received**. Publication and delivery take place asynchronously.

Capturing `const snapshot = shared.current` keeps a stable read view. Reading `shared.current` again later can return a different snapshot.

A task waits for at least its requested publication. It can use a newer revision. Pool jobs select state on assignment, so a batch does not have one automatically pinned snapshot.

## Shared storage is not shared JavaScript identity

The collection's backing bytes can be shared. JavaScript handles, decoded strings, and decoded objects belong to the reading thread. A typed JSON object is not a live mutable object shared between realms.

Use `json<T>()` for typed object values. Use the [collection guide](https://natanelia.github.io/zerocopy/previews/pr-111/cfec8f0be9cea11c823f53303f6a6c3b46fc88b9/docs/collections/) for supported nesting. Do not put arbitrary UI objects into a state record that expects shared collections.

## What still costs time

Connections send messages and attach views. Publications send descriptors and may create fresh WASM instances. Task calls add messages and Promises. Decoding can allocate. Appending versions retains storage until you compact and release old holders.

Sharing helps most when the cost of cloning a large collection for every reader outweighs these overheads.

Read [memory and ownership](https://natanelia.github.io/zerocopy/previews/pr-111/cfec8f0be9cea11c823f53303f6a6c3b46fc88b9/docs/memory/) before keeping a large history. Use the [live benchmark](https://natanelia.github.io/zerocopy/previews/pr-111/cfec8f0be9cea11c823f53303f6a6c3b46fc88b9/lab/) to inspect a specific workload, then measure your own application.
