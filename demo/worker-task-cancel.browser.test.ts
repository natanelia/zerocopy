import { describe, expect, it } from 'vitest';
import { SharedMap } from './shared-browser';
import { createSharedState, spawn, type Executor } from '../dist/worker.js';
import type { Model, Tasks } from './worker-task-cancel.types';

describe('worker task cooperative cancellation', () => {
  it('interrupts synchronous work through the shared cancellation flag', async () => {
    expect(crossOriginIsolated).toBe(true);
    expect(typeof SharedArrayBuffer).toBe('function');
    await SharedMap.init();

    const state = createSharedState<Model>({ map: new SharedMap('number') });
    let worker: Worker | undefined;
    let executor: Executor<Tasks> | undefined;
    let removeStarted = () => {};
    try {
      executor = await spawn<Tasks>(() => {
        worker = new Worker(new URL('./worker-task-cancel.browser-worker.ts', import.meta.url), { type: 'module' });
        return worker;
      }, { state });

      const started = new Promise<void>((resolve, reject) => {
        const target = worker!;
        const timer = setTimeout(() => {
          target.removeEventListener('message', receive);
          reject(new Error('worker did not start the synchronous task'));
        }, 2000);
        const receive = (event: MessageEvent) => {
          if (event.data?.workerTask !== 'started') return;
          clearTimeout(timer);
          target.removeEventListener('message', receive);
          resolve();
        };
        target.addEventListener('message', receive);
        removeStarted = () => {
          clearTimeout(timer);
          target.removeEventListener('message', receive);
        };
      });

      const limit = 1_000_000_000;
      const controller = new AbortController();
      const pending = executor.run.scan(limit, { signal: controller.signal });
      await started;
      controller.abort(new Error('cancel synchronous browser scan'));
      await expect(pending).rejects.toThrow('cancel synchronous browser scan');

      const result = await executor.run.stats();
      expect(result.cancelled).toBe(true);
      expect(result.iterations).toBeGreaterThan(0);
      expect(result.iterations).toBeLessThan(limit);
    }, 10000);
    } finally {
      removeStarted();
      executor?.dispose();
      state.dispose();
    }
  });
});
