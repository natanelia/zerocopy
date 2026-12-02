import { initWorker } from '/dist/shared.js';
import { ColumnTable, openReader } from '/proofs/persistent-columnar-table-20261127/table-paged-runs.mjs';

let mode;
let current;
let reader;
let currentRevision = -1;
const history = new Map();

function row(snapshot, index) {
  if (mode === 'paged') return snapshot.rowDirect(index);
  return {
    left: snapshot.left.get(index),
    bottom: snapshot.bottom.get(index),
    right: snapshot.right.get(index),
    top: snapshot.top.get(index),
    kind: snapshot.kind.get(index),
    active: snapshot.active.get(index),
  };
}

function query(snapshot, q) {
  if (mode === 'paged') {
    const filters = [
      { column: 'left', min: q.globalMinLeft, max: q.maxX },
      { column: 'right', min: q.minX, max: q.globalMaxRight },
      { column: 'bottom', min: q.globalMinBottom, max: q.maxY },
      { column: 'top', min: q.minY, max: q.globalMaxTop },
      { column: 'active', eq: true },
    ];
    if (q.kind !== null) filters.push({ column: 'kind', eq: q.kind });
    return snapshot.aggregate(filters, 'kind');
  }

  let count = 0;
  let total = 0;
  const { minX, maxX, minY, maxY, kind } = q;
  for (let i = 0; i < snapshot.left.size; i++) {
    const left = snapshot.left.get(i);
    const bottom = snapshot.bottom.get(i);
    const right = snapshot.right.get(i);
    const top = snapshot.top.get(i);
    const rowKind = snapshot.kind.get(i);
    if (!snapshot.active.get(i) || (kind !== null && rowKind !== kind)) continue;
    if (right < minX || left > maxX || top < minY || bottom > maxY) continue;
    count++;
    total += rowKind;
  }
  return { count, total };
}

function work(snapshot, queries, pointIndices) {
  return {
    queries: queries.map(q => query(snapshot, q)),
    points: pointIndices.map(index => {
      const value = row(snapshot, index);
      return [index, value.left, value.bottom, value.right, value.top, value.kind, value.active];
    }),
  };
}

async function digest(snapshot) {
  const size = mode === 'paged' ? snapshot.size : snapshot.left.size;
  const bytes = new Uint8Array(size * 34);
  const view = new DataView(bytes.buffer);
  for (let i = 0, offset = 0; i < size; i++, offset += 34) {
    const value = row(snapshot, i);
    view.setFloat64(offset, value.left, true);
    view.setFloat64(offset + 8, value.bottom, true);
    view.setFloat64(offset + 16, value.right, true);
    view.setFloat64(offset + 24, value.top, true);
    view.setUint8(offset + 32, value.kind);
    view.setUint8(offset + 33, value.active ? 1 : 0);
  }
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
}

function reply(id, value) {
  self.postMessage({ id, ...value });
}

self.addEventListener('message', async ({ data: message }) => {
  const { id, type } = message;
  const started = performance.now();
  try {
    if (type === 'init') {
      if (currentRevision !== -1) throw new Error('worker already initialized');
      mode = message.mode;
      if (mode === 'paged') {
        reader = openReader(message.wire);
        current = reader.snapshot;
      } else if (mode === 'shared') {
        current = await initWorker(message.wire);
      } else {
        throw new Error('unknown storage mode');
      }
      currentRevision = 0;
      history.set(0, current);
      const result = work(current, message.queries, message.pointIndices);
      reply(id, {
        revision: currentRevision,
        size: mode === 'paged' ? current.size : current.left.size,
        ...result,
        serviceMs: performance.now() - started,
      });
      return;
    }

    if (type === 'publish') {
      if (message.revision !== currentRevision + 1) throw new Error('revision sequence');
      if (mode === 'paged') current = reader.accept(message.wire);
      else current = await initWorker(message.wire, { previous: current });
      currentRevision = message.revision;
      history.set(currentRevision, current);
      const result = work(current, message.queries, message.pointIndices);
      reply(id, {
        revision: currentRevision,
        size: mode === 'paged' ? current.size : current.left.size,
        ...result,
        serviceMs: performance.now() - started,
      });
      return;
    }

    if (type === 'negative') {
      if (message.revision !== currentRevision) throw new Error('negative-test revision mismatch');
      let rejected = 0;
      if (mode === 'paged') {
        try {
          reader.accept({ ...message.wire, session: 'wrong-session' });
          throw new Error('accepted wrong session');
        } catch (error) {
          if (error.message === 'accepted wrong session') throw error;
          rejected++;
        }
        try {
          reader.accept({ ...message.wire, root: message.wire.used });
          throw new Error('accepted malformed root');
        } catch (error) {
          if (error.message === 'accepted malformed root') throw error;
          rejected++;
        }
      } else {
        try {
          await initWorker({ ...message.wire, version: 3 }, { previous: current });
          throw new Error('accepted unsupported wire version');
        } catch (error) {
          if (error.message === 'accepted unsupported wire version') throw error;
          rejected++;
        }
      }
      reply(id, {
        revision: currentRevision,
        rejected,
        currentDigest: await digest(current),
      });
      return;
    }

    if (type === 'verify') {
      const digests = [];
      for (const [revision, snapshot] of history) {
        digests.push([revision, await digest(snapshot)]);
      }
      reply(id, {
        revision: currentRevision,
        digests,
        retainedRoots: history.size,
      });
      return;
    }

    throw new Error('unknown worker message');
  } catch (error) {
    reply(id, { error: String(error?.message ?? error), stack: error?.stack });
  }
});
