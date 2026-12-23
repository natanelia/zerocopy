# Node.js quickstart

Use Node.js 22.12 or newer and npm. This example uses the built-in `worker_threads` module and ES modules. It runs directly in Node.js without a bundler.

## Install heaplark

Make a folder for the two files and install the [npm package](https://www.npmjs.com/package/heaplark).

```sh
mkdir heaplark-node
cd heaplark-node
npm init -y
npm install --save-exact heaplark@0.3.0
```

## Create the owner

Save this file as **main.mjs**. The main thread owns the map. It starts with 12 pens in stock and waits for the worker to attach before updating the count.

Use a [SharedMap](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/collections/#maps) here because each product ID has a stock count. If the worker only needs to check which products are available, a [SharedSet](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/collections/#sets) of in-stock IDs is enough.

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

`state.connect(worker)` sends the initial snapshot. Each update publishes a new snapshot. The worker can keep using the previous one.

## Read both snapshots

Save **worker.mjs** beside `main.mjs`. Pass `parentPort` as the endpoint for the [session](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/sessions/).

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

The worker captures `before` once. Inside the subscription, `stock` points to the new snapshot. Both calls to `.get()` run locally. The subscription reports the result once and disposes the session so the worker can exit.

## Run the example

```sh
node main.mjs
```

The worker prints the original count and the updated count.

```text
12 8
```

Change `8` in `main.mjs` and run the command again. The first number stays at 12 because updates preserve earlier snapshots.

## Keep building

- [Choose a collection](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/collections/#choose-a-collection) for your own data.
- [Connect more workers](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/sessions/) or [schedule typed tasks](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/workers/#nodejs-workers).
- [Manage memory](https://natanelia.github.io/zerocopy/previews/pr-113/f7e336cdc637ad5516fd5bd7391f70c443316f8d/docs/memory/#arena-lifetime) when a service keeps publishing new versions.
