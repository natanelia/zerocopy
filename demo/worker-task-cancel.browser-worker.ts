import { defineTasks, serve } from '../dist/worker.js';
import type { Model, ScanResult } from './worker-task-cancel.types';

let last: ScanResult = { iterations: 0, cancelled: false };

const tasks = defineTasks<Model>()({
  scan(context, limit: number) {
    (globalThis as unknown as { postMessage(message: unknown): void })
      .postMessage({ workerTask: 'started' });
    const isCancelled = () => context.isCancelled?.() ?? context.signal.aborted;
    let iterations = 0;
    while (iterations < limit && !isCancelled()) iterations++;
    last = { iterations, cancelled: isCancelled() };
    return last;
  },
  stats() {
    return last;
  },
});

await serve(tasks);
