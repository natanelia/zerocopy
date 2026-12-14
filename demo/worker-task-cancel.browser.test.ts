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
    let controller: AbortController | undefined;
    let releaseGate = () => {};
    let removeStarted = () => {};
    try {
      executor = await spawn<Tasks>(() => {
        worker = new Worker(new URL('./worker-task-cancel.browser-worker.ts', import.meta.url), { type: 'module' });
        return worker;
      }, { state });

      const gate = new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT);
      const gateView = new Int32Array(gate);
      releaseGate = () => {
        Atomics.store(gateView, 0, 1);
        Atomics.notify(gateView, 0);
      };
      const started = new Promise<void>((resolve, reject) => {
        const target = worker!;
        const timer = setTimeout(() => {
          target.removeEventListener('message', receive);
          reject(new Error('worker did not enter the synchronous loop'));
        }, 2000);
        const receive = (event: MessageEvent) => {
          if (event.data?.workerTask !== 'first-iteration') return;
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
      controller = new AbortController();
      const pending = executor.run.scan({ limit, gate }, { signal: controller.signal });
      await started;
      controller.abort(new Error('cancel synchronous browser scan'));
      releaseGate();
      await expect(pending).rejects.toThrow('cancel synchronous browser scan');

      const result = await executor.run.stats();
      expect(result.cancelled).toBe(true);
      expect(result.iterations).toBe(1);
    } finally {
      controller?.abort(new Error('test cleanup'));
      releaseGate();
      removeStarted();
      executor?.dispose();
      state.dispose();
    }
  }, 10000);
});
