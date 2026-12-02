import { parentPort, workerData } from 'node:worker_threads';
import { toGeoArrowTable, fromGeoArrowTable } from '../../dist/geoarrow.js';
import { borrowCanonicalBatch } from './borrow-canonical.mjs';

const offsets = new Int32Array(workerData.offsets, 0, workerData.offsetLength);
const coordinates = new Float64Array(workerData.coordinates, 0, workerData.coordinateLength);
const tableStarted = performance.now();
const table = toGeoArrowTable({ offsets, coordinates, validity: null });
const tableBuildMs = performance.now() - tableStarted;
const retained = [];

function verifyOffsets(output) {
  if (output.offsets.length !== offsets.length) throw new Error('offset length changed');
  for (let i = 0; i < offsets.length; i++) {
    if (output.offsets[i] !== offsets[i]) throw new Error('offset mismatch at row ' + i);
  }
  if (output.coordinates.buffer !== coordinates.buffer ||
      output.coordinates.byteOffset !== coordinates.byteOffset ||
      output.coordinates.length !== coordinates.length) {
    throw new Error('coordinate borrowing changed');
  }
  if (output.validity !== null) throw new Error('unexpected validity bitmap for real road fixture');
}

parentPort.postMessage({ type: 'ready', tableBuildMs });

parentPort.on('message', message => {
  try {
    if (message.type === 'run') {
      const candidate = message.arm.startsWith('candidate');
      const started = performance.now();
      const output = candidate
        ? borrowCanonicalBatch(table)
        : fromGeoArrowTable(table).batches[0];
      const importMs = performance.now() - started;
      if (!output) throw new Error('canonical borrow guard rejected pinned road table');
      verifyOffsets(output);
      const offsetShared = output.offsets.buffer === offsets.buffer;
      if (offsetShared !== candidate) {
        throw new Error(candidate ? 'candidate copied canonical offsets' : 'baseline unexpectedly borrowed offsets');
      }
      if (message.retain) retained.push({ arm: message.arm, output });
      parentPort.postMessage({
        type: 'result',
        arm: message.arm,
        importMs,
        copiedOffsetBytes: offsetShared ? 0 : output.offsets.byteLength,
        offsetShared,
      });
      return;
    }

    if (message.type === 'verify') {
      const unique = new Set();
      let extraBackingBytes = 0;
      for (const root of retained) {
        verifyOffsets(root.output);
        const buffer = root.output.offsets.buffer;
        if (buffer !== offsets.buffer && !unique.has(buffer)) {
          unique.add(buffer);
          extraBackingBytes += buffer.byteLength;
        }
      }
      parentPort.postMessage({
        type: 'verified',
        retainedRoots: retained.length,
        retainedExtraBackingBytes: extraBackingBytes,
        retainedOffsetCopies: unique.size,
      });
    }
  } catch (error) {
    parentPort.postMessage({ type: 'fatal', message: String(error), stack: error?.stack });
  }
});
