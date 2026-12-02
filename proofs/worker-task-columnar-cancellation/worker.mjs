import { defineTasks, serve } from '../../dist/worker.js';

const CHANNEL = 'columnar-task-cancel-proof';
const BLOCK_ROWS = 256;
const history = new Map();

function hashIds(ids) {
  let hash = 2166136261;
  for (const id of ids) hash = Math.imul(hash ^ id, 16777619) >>> 0;
  return hash;
}

function shouldStop(context, mode) {
  if (mode === 'signal') return context.signal.aborted;
  if (mode === 'flag') return context.isCancelled?.() ?? context.signal.aborted;
  return false;
}

function scan(context, input, mode, retain) {
  const state = context.state;
  const rows = state.active.size;
  if (state.revision.get(0) !== input.revision) {
    throw new Error('task received the wrong shared-state revision');
  }

  self.postMessage({ kind: 'scan-started', id: input.id, revision: input.revision });
  const started = performance.now();
  const ids = [];
  let visited = 0;

  for (let block = 0; block < rows; block += BLOCK_ROWS) {
    if (mode !== 'none' && shouldStop(context, mode)) {
      const record = {
        id: input.id,
        revision: input.revision,
        generation: input.generation,
        visited,
        cancelled: true,
        count: ids.length,
        digest: hashIds(ids),
        serviceMs: performance.now() - started,
      };
      if (retain) history.set(input.id, record);
      return { ...record, ids: [] };
    }

    const end = Math.min(rows, block + BLOCK_ROWS);
    for (let i = block; i < end; i++) {
      visited++;
      if (state.active.get(i) === 0 || state.kind.get(i) !== input.kind) continue;

      const left = state.left.get(i);
      const bottom = state.bottom.get(i);
      const right = state.right.get(i);
      const top = state.top.get(i);
      if (left > input.right || right < input.left || bottom > input.top || top < input.bottom) continue;

      const offset = state.start.get(i);
      if (state.count.get(i) !== 2) throw new Error('invalid geometry span');
      const x = state.xy.get(offset);
      const y = state.xy.get(offset + 1);
      if (x < left || x > right || y < bottom || y > top) {
        throw new Error('geometry escaped its row bounds');
      }
      ids.push(i);
    }
    if (block === 0 && input.barrier !== undefined) {
      if (!(input.barrier instanceof SharedArrayBuffer) ||
          input.barrier.byteLength !== Int32Array.BYTES_PER_ELEMENT) {
        throw new TypeError('invalid scan progress barrier');
      }
      const gate = new Int32Array(input.barrier);
      self.postMessage({ kind: 'scan-progress', id: input.id, visited });
      if (Atomics.wait(gate, 0, 0, 10000) === 'timed-out') {
        throw new Error('scan progress barrier timed out');
      }
    }
  }

  const record = {
    id: input.id,
    revision: input.revision,
    generation: input.generation,
    visited,
    cancelled: false,
    count: ids.length,
    digest: hashIds(ids),
    serviceMs: performance.now() - started,
  };
  if (retain) history.set(input.id, { ...record, ids });
  return { ...record, ids };
}

const tasks = defineTasks()({
  scanDrain(context, input) {
    return scan(context, input, 'signal', true);
  },
  scanPoll(context, input) {
    return scan(context, input, 'flag', true);
  },
  scanCooperative(context, input) {
    return scan(context, input, 'flag', true);
  },
  scanFinal(context, input) {
    return scan(context, input, 'none', false);
  },
  stats(_context, input) {
    const record = history.get(input.id);
    if (!record) throw new Error('missing completed scan record');
    history.delete(input.id);
    return record;
  },
});

await serve(tasks, { channel: CHANNEL });
