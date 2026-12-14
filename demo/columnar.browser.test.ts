import { expect, test } from 'vitest';
import { ColumnTable, openPublisher } from '../dist/columnar.js';

test('a dedicated worker keeps the first table across growth, a fork and a copy', async () => {
  const worker = new Worker(new URL('./columnar.browser-worker.ts', import.meta.url), { type: 'module' });
  const send = (payload: unknown) => new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => resolve(data);
    worker.onerror = event => reject(new Error(event.message));
    worker.postMessage(payload);
  });
  try {
    const a = ColumnTable.fromColumns({ x: 'float64', live: 'boolean' },
      { x: new Float64Array(7000), live: new Uint8Array(7000).fill(1) });
    const p = openPublisher(a), capacity = a.capacityBytes;
    expect(await send(p.initial())).toEqual([0, 0, { count: 7000, total: 0 }]);
    const b = a.editMany(Array.from({ length: 20 }, (_, i) => [i * 256, { x: 3 }]));
    expect(b.capacityBytes).toBeGreaterThan(capacity);
    expect(await send(p.publish(b))).toEqual([0, 3, { count: 7000, total: 60 }]);
    const fork = a.editMany([[0, { live: false, x: 7 }]]);
    expect(await send(p.publish(fork))).toEqual([0, 7, { count: 6999, total: 0 }]);
    expect(await send(b.descriptor({ copy: true }))).toEqual([0, 3, { count: 7000, total: 60 }]);
  } finally { worker.terminate(); }
});
