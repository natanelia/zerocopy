# HeapLark

HeapLark is a JavaScript and TypeScript library for sharing immutable maps, lists, and sets between Web Workers and Node.js worker threads. In shared mode, workers read from one WebAssembly memory backed by a SharedArrayBuffer.

- Each arena has one writer. Readers keep stable snapshots and read locally. An update publishes a new snapshot asynchronously.
- Sharing avoids cloning the dataset for each worker. Attaching handles, sending descriptors and decoding values can still cost time and allocate memory.
- Browser shared mode requires cross-origin isolation. Bun copies by default. Browser SharedWorker connections require explicit copy mode.

## Share a map with a Node.js worker

Use Node.js 22.12 or newer. Run `npm install heaplark@0.3.0` and save both files in one directory.

### main.mjs

```js
import { Worker } from 'node:worker_threads';
import { SharedMap } from 'heaplark';
import { createState } from 'heaplark/state';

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
import { connectSharedSession } from 'heaplark/worker';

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

- [Start with a Web Worker](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/getting-started/)
- [Read the collection API](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/collections/)
- [Browse all guides](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/)
- [Markdown index](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/llms.txt)
- [npm](https://www.npmjs.com/package/heaplark) · [GitHub](https://github.com/natanelia/heaplark)
