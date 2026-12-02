import { fromGeoArrowTable, toGeoArrowTable } from '../../dist/geoarrow.js';
import { lineStringViewXY } from '../../dist/geometry.js';
import { borrowCanonicalBatch } from './borrow-canonical.mjs';

let current;
const retained = [];

function verifyOutput(output, offsets, coordinates, expectSharedOffsets) {
  if (!output || output.offsets.length !== offsets.length) throw new Error('offset length changed');
  for (let i = 0; i < offsets.length; i++) {
    if (output.offsets[i] !== offsets[i]) throw new Error('offset mismatch at row ' + i);
  }
  if (output.coordinates.buffer !== coordinates.buffer ||
      output.coordinates.byteOffset !== coordinates.byteOffset ||
      output.coordinates.length !== coordinates.length) {
    throw new Error('coordinate borrowing changed');
  }
  const shared = output.offsets.buffer === offsets.buffer;
  if (shared !== expectSharedOffsets) {
    throw new Error(expectSharedOffsets ? 'candidate copied canonical offsets' : 'baseline unexpectedly borrowed offsets');
  }
}

function reply(message, type, values = {}) {
  self.postMessage({ requestId: message.requestId, type, ...values });
}

self.onmessage = messageEvent => {
  const message = messageEvent.data;
  try {
    if (message.type === 'init' || message.type === 'revise') {
      const offsets = new Int32Array(message.offsets, 0, message.offsetLength);
      const coordinates = new Float64Array(message.coordinates, 0, message.coordinateLength);
      const tableStarted = performance.now();
      const table = toGeoArrowTable({ offsets, coordinates, validity: null });
      const tableBuildMs = performance.now() - tableStarted;

      if (message.type === 'revise') {
        const previous = current;
        if (offsets.buffer === previous.offsets.buffer || coordinates.buffer === previous.coordinates.buffer) {
          throw new Error('new revision reused an old backing buffer');
        }
        for (const root of retained) {
          verifyOutput(root.output, root.offsets, root.coordinates, root.sharedOffsets);
          if (root.coordinates[0] !== message.oldFirstCoordinate) {
            throw new Error('retained historical coordinates changed');
          }
        }
        const started = performance.now();
        const output = borrowCanonicalBatch(table);
        const importMs = performance.now() - started;
        verifyOutput(output, offsets, coordinates, true);
        if (output.coordinates[0] !== message.newFirstCoordinate) {
          throw new Error('new revision coordinate mismatch');
        }
        const queryRow = Math.floor((offsets.length - 1) / 2);
        const queryStarted = performance.now();
        const path = lineStringViewXY(output, queryRow);
        const queryMs = performance.now() - queryStarted;
        if (!path || path.buffer !== coordinates.buffer ||
            path[0] !== coordinates[offsets[queryRow] * 2]) {
          throw new Error('new revision first-useful query mismatch');
        }
        retained.push({ output, offsets, coordinates, sharedOffsets: true });
        current = { offsets, coordinates, table };
        reply(message, 'revised', {
          tableBuildMs,
          importMs,
          queryMs,
          retainedRoots: retained.length,
          oldFirstCoordinate: previous.coordinates[0],
          newFirstCoordinate: output.coordinates[0],
        });
      } else {
        current = { offsets, coordinates, table };
        reply(message, 'ready', { tableBuildMs });
      }
      return;
    }

    if (message.type === 'run') {
      if (!current) throw new Error('worker was not initialized');
      const candidate = message.arm.startsWith('candidate');
      const started = performance.now();
      const output = candidate
        ? borrowCanonicalBatch(current.table)
        : fromGeoArrowTable(current.table).batches[0];
      const importMs = performance.now() - started;
      const queryStarted = performance.now();
      const row = message.queryRow;
      const path = lineStringViewXY(output, row);
      const queryMs = performance.now() - queryStarted;
      const firstCoordinate = current.offsets[row] * 2;
      if (!path || path.buffer !== current.coordinates.buffer ||
          path.byteOffset !== current.coordinates.byteOffset + firstCoordinate * 8 ||
          path.length !== (current.offsets[row + 1] - current.offsets[row]) * 2 ||
          path[0] !== current.coordinates[firstCoordinate]) {
        throw new Error('first useful path query mismatch');
      }
      verifyOutput(output, current.offsets, current.coordinates, candidate);
      if (message.retain) {
        retained.push({
          output,
          offsets: current.offsets,
          coordinates: current.coordinates,
          sharedOffsets: candidate,
        });
      }
      reply(message, 'result', {
        arm: message.arm,
        importMs,
        queryMs,
        copiedOffsetBytes: candidate ? 0 : output.offsets.byteLength,
      });
      return;
    }

    if (message.type === 'verify') {
      const uniqueCopies = new Set();
      let extraBackingBytes = 0;
      for (const root of retained) {
        verifyOutput(root.output, root.offsets, root.coordinates, root.sharedOffsets);
        const buffer = root.output.offsets.buffer;
        if (buffer !== root.offsets.buffer && !uniqueCopies.has(buffer)) {
          uniqueCopies.add(buffer);
          extraBackingBytes += buffer.byteLength;
        }
      }
      reply(message, 'verified', {
        retainedRoots: retained.length,
        retainedExtraBackingBytes: extraBackingBytes,
        retainedOffsetCopies: uniqueCopies.size,
      });
      return;
    }

    throw new Error('unknown message type: ' + message.type);
  } catch (error) {
    reply(message, 'fatal', { message: String(error), stack: error?.stack });
  }
};
