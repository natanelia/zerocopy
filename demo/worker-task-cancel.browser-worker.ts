import { defineTasks, serve } from '../dist/worker.js';
import type { Model, ScanInput, ScanResult } from './worker-task-cancel.types';

let last: ScanResult = { iterations: 0, cancelled: false };

const tasks = defineTasks<Model>()({
  scan(context, input: ScanInput) {
    const gate = new Int32Array(input.gate);
    const isCancelled = () => context.isCancelled?.() ?? context.signal.aborted;
    let iterations = 0;
    while (iterations < input.limit && !isCancelled()) {
      iterations++;
      if (iterations === 1) {
        (globalThis as unknown as { postMessage(message: unknown): void })
          .postMessage({ workerTask: 'first-iteration' });
        // Hold the worker after one unit so the test can cancel a running loop.
        Atomics.wait(gate, 0, 0);
      }
    }
    last = { iterations, cancelled: isCancelled() };
    return last;
  },
  stats() {
    return last;
  },
});

await serve(tasks);
