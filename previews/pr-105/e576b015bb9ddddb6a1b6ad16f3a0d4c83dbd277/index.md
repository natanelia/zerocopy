# zerocopy

zerocopy is a JavaScript and TypeScript library for sharing immutable maps, lists, and sets between Web Workers and Node.js worker threads. In shared mode, workers read from one WebAssembly memory backed by a SharedArrayBuffer.

- Each arena has one writer. Readers keep stable snapshots and read locally. An update publishes a new snapshot asynchronously.
- Sharing avoids cloning the dataset for each worker. Attaching handles, sending descriptors and decoding values can still cost time and allocate memory.
- Browser shared mode requires cross-origin isolation. Bun copies by default. Browser SharedWorker connections require explicit copy mode.

## Share a map with a Node.js worker

Use Node.js 22.12 or newer. Run `npm install zerocopy@0.2.1` and save both files in one directory.

### main.mjs

```js
import { Worker } from 'node:worker_threads';
import { SharedMap } from 'zerocopy';
import { createState } from 'zerocopy/state';

const stock = new SharedMap('number').set('pens', 12);
const state = createState({ stock });
const worker = new Worker(new URL('./worker.mjs', import.meta.url));
worker.once('exit', () => state.dispose());

await state.connect(worker);
state.update('stock', map => map.set('pens', 8));
```

### worker.mjs

```js
import { parentPort } from 'node:worker_threads';
import { connectSharedSession } from 'zerocopy/worker';

const state = await connectSharedSession({
  endpoint: parentPort,
});
const before = state.current.stock;

state.subscribe(({ stock }) => {
  console.log(before.get('pens'), stock.get('pens'));
  state.dispose();
});
```

Run `node main.mjs`. The worker prints `12 8`. The first value comes from the original snapshot, the second from the updated one.

## Continue

- [Start with a Web Worker](https://natanelia.github.io/zerocopy/previews/pr-105/e576b015bb9ddddb6a1b6ad16f3a0d4c83dbd277/docs/getting-started/)
- [Read the collection API](https://natanelia.github.io/zerocopy/previews/pr-105/e576b015bb9ddddb6a1b6ad16f3a0d4c83dbd277/docs/collections/)
- [Browse all guides](https://natanelia.github.io/zerocopy/previews/pr-105/e576b015bb9ddddb6a1b6ad16f3a0d4c83dbd277/docs/)
- [Markdown index](https://natanelia.github.io/zerocopy/previews/pr-105/e576b015bb9ddddb6a1b6ad16f3a0d4c83dbd277/llms.txt)
- [npm](https://www.npmjs.com/package/zerocopy) · [GitHub](https://github.com/natanelia/zerocopy)
