import { parentPort } from 'node:worker_threads';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { openReader } from '../persistent-columnar-table-20261127/table-paged-runs.mjs';

let reader;

function digestSnapshot(snapshot) {
  const hash = createHash('sha256');
  for (let i = 0; i < snapshot.size; i++) {
    const row = snapshot.rowDirect(i);
    hash.update(
      String(i) + '\t' +
      String(row.left) + '\t' +
      String(row.bottom) + '\t' +
      String(row.right) + '\t' +
      String(row.top) + '\t' +
      String(row.kind) + '\t' +
      (row.active ? '1' : '0') + '\n',
    );
  }
  return hash.digest('hex');
}

parentPort.on('message', message => {
  try {
    switch (message.type) {
      case 'init': {
        if (reader) throw new Error('reader already initialized');
        reader = openReader(message.initial);
        parentPort.postMessage({
          type: 'ready',
          id: message.id,
          size: reader.snapshot.size,
          usedBytes: reader.snapshot.usedBytes,
        });
        break;
      }
      case 'publish': {
        const snapshot = reader.accept(message.publication);
        const row = snapshot.rowDirect(message.sampleIndex);
        const aggregate = message.checkAggregate
          ? snapshot.aggregate(message.filters, message.sumColumn)
          : null;
        parentPort.postMessage({
          type: 'ack',
          id: message.id,
          revision: message.revision,
          row,
          aggregate,
          usedBytes: snapshot.usedBytes,
        });
        break;
      }
      case 'query': {
        const snapshot = reader.snapshot;
        const started = performance.now();
        const result = snapshot.aggregate(message.filters, message.sumColumn);
        parentPort.postMessage({
          type: 'query-result',
          id: message.id,
          result,
          serviceMs: performance.now() - started,
        });
        break;
      }
      case 'verify': {
        const snapshot = reader.snapshot;
        parentPort.postMessage({
          type: 'verified',
          id: message.id,
          size: snapshot.size,
          digest: digestSnapshot(snapshot),
          usedBytes: snapshot.usedBytes,
          capacityBytes: snapshot.capacityBytes,
        });
        break;
      }
      case 'close': {
        parentPort.postMessage({ type: 'closed', id: message.id });
        parentPort.close();
        break;
      }
      default:
        throw new Error('unknown worker message: ' + message.type);
    }
  } catch (error) {
    parentPort.postMessage({
      type: 'error',
      id: message && message.id,
      message: String(error && (error.stack || error.message) || error),
    });
  }
});
