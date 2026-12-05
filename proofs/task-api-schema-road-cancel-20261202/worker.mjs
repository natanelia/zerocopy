import { defineTasks, serve } from '../../dist/worker.js';
import {
  attach,
  get,
  size,
  scanMixedBlocksCooperative,
} from './schema-cancellation-runtime.mjs';
import { digest as digestSnapshot } from '../persistent-columnar-table-20261127/lane-fixture.mjs';

const CHANNEL = 'task-api-schema-road-cancel-proof';
const MODE = 'schema-mixed-packed-column-bulk-direct-row-occupancy32-fieldwise-proof';
let current;
let initial;
let revision = -1;
let serial = Promise.resolve();
const history = new Map();

function enqueue(work) {
  const result = serial.then(work);
  serial = result.catch(() => {});
  return result;
}

async function digestRows(rows) {
  const bytes = new TextEncoder().encode(JSON.stringify(rows));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, value => value.toString(16).padStart(2, '0')).join('');
}

function waitAtFirstBlock(input) {
  if (input.barrier === undefined) return 0;
  if (!(input.barrier instanceof SharedArrayBuffer) ||
      input.barrier.byteLength !== Int32Array.BYTES_PER_ELEMENT) {
    throw new TypeError('invalid scan barrier');
  }
  self.postMessage({
    kind: 'scan-progress',
    id: input.id,
    visited: 256,
    revision: input.revision,
  });
  const started = performance.now();
  const result = Atomics.wait(new Int32Array(input.barrier), 0, 0, 10000);
  const waitedMs = performance.now() - started;
  if (result === 'timed-out') throw new Error('scan barrier timed out');
  return waitedMs;
}

const tasks = defineTasks()({
  install(_context, input) {
    return enqueue(async () => {
      if (input.mode !== MODE || !Number.isSafeInteger(input.revision) ||
          input.revision !== revision + 1 || !input.wire) {
        throw new Error('invalid schema publication');
      }
      const next = await attach(MODE, input.wire, current);
      current = next;
      revision = input.revision;
      if (revision === 0) initial = current;
      return { revision, rows: size(MODE, current) };
    });
  },

  scan(context, input) {
    return enqueue(async () => {
      if (!current || input.revision !== revision || typeof input.id !== 'string') {
        throw new Error('stale schema scan');
      }
      self.postMessage({
        kind: 'scan-started',
        id: input.id,
        revision,
        generation: input.generation,
      });
      const started = performance.now();
      let barrierWaitMs = 0;
      const shouldCancel = input.cancelMode === 'signal'
        ? () => context.signal.aborted
        : input.cancelMode === 'flag'
          ? () => context.isCancelled?.() ?? context.signal.aborted
          : () => false;
      const result = scanMixedBlocksCooperative(
        MODE,
        current,
        input.query,
        () => {
          const cancelled = shouldCancel();
          if (cancelled) return true;
          return false;
        },
        visited => {
          if (visited !== 256) throw new Error('unexpected first-block boundary');
          barrierWaitMs = waitAtFirstBlock(input);
        },
      );
      // The first-block barrier is part of the deterministic supersession
      // harness. Re-run is not permitted: the scan adapter owns the bounded
      // traversal, so the barrier is injected by the callback below instead.
      const scanMs = performance.now() - started - barrierWaitMs;
      let digest = null;
      let hashMs = 0;
      if (!result.cancelled) {
        const hashStart = performance.now();
        digest = await digestRows(result.rows);
        hashMs = performance.now() - hashStart;
      }
      const record = {
        id: input.id,
        revision,
        generation: input.generation,
        cancelled: result.cancelled,
        visited: result.visited,
        count: result.rows.length,
        digest,
        scanMs,
        barrierWaitMs,
        hashMs,
      };
      history.set(input.id, record);
      return record;
    });
  },

  stats(_context, input) {
    return enqueue(() => {
      const record = history.get(input.id);
      if (!record) throw new Error('missing scan record');
      return record;
    });
  },

  verify(_context, input) {
    return enqueue(async () => {
      if (!initial || !current || revision !== input.revision) {
        throw new Error('retained-root revision mismatch');
      }
      const initialDigest = await digestSnapshot(input.rows, i => get(MODE, initial, i));
      const currentDigest = await digestSnapshot(input.rows, i => get(MODE, current, i));
      return {
        revision,
        rows: size(MODE, current),
        initialDigest,
        currentDigest,
      };
    });
  },
});

await serve(tasks, { channel: CHANNEL });
