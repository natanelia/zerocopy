// Cancellation-only adapter for the pinned packed mixed-column schema.
// Deliberately excludes grouped-bounds and sharding proof dependencies.
import { compileSchema } from '../persistent-columnar-table-20261127/schema-runtime.mjs';
import { key } from '../persistent-columnar-table-20261127/lane-fixture.mjs';

const MODE = 'schema-mixed-packed-column-bulk-direct-row-occupancy32-fieldwise-proof';
const table = compileSchema({
  id: 'number',
  kind: 'number',
  active: 'boolean',
  left: 'number',
  bottom: 'number',
  right: 'number',
  top: 'number',
  xy: 'number[]',
  roadName: 'string?',
  speedLimit: 'number?',
  reviewed: 'boolean',
  connections: 'number[]?',
}, key, { allowFloat64Arrays: true, packedOccupancy: true });
const cooperativeReader = table.compileNumericBlockReader(
  ['id', 'kind', 'left', 'bottom', 'right', 'top'],
  'xy',
  ['active', 'reviewed', 'speedLimit', 'roadName', 'connections'],
  { blockSize: 256 },
);

function assertMode(mode) {
  if (mode !== MODE) throw new Error('unsupported cancellation proof mode');
}

export function buildRoadColumns(rows, columns) {
  return table.buildDenseColumns(rows, columns);
}

export function edit(mode, root, batch) {
  assertMode(mode);
  return table.edit(root, batch, true, undefined, true, false);
}

export function get(mode, root, id) {
  assertMode(mode);
  return table.get(root, id, undefined, true);
}

export function payload(mode, root) {
  assertMode(mode);
  const wire = table.wire(root);
  const arenas = wire.data.arenas;
  return {
    wire,
    memory: {
      used: arenas.reduce((sum, arena) => sum + arena.used, 0),
      capacity: arenas.reduce((sum, arena) => sum + arena.memory.buffer.byteLength, 0),
      slots: table.slotCount(root),
      coordinateSlots: null,
      free: 0,
    },
  };
}

export async function attach(mode, wire, previous) {
  assertMode(mode);
  return table.attach(wire, previous);
}

export function size(mode, root) {
  assertMode(mode);
  return table.size(root);
}

// Same bounded packed-column scan as the shared lane adapter, kept local so
// worker bootstrap does not load unrelated grouped-bounds or sharding modules.
// No partial rows are returned after cancellation.
export function scanMixedBlocksCooperative(mode, root, query, shouldCancel) {
  assertMode(mode);
  if (typeof shouldCancel !== 'function') throw TypeError('cancellation check required');
  const slots = table.slotCount(root);
  const rows = [];
  let word = 0;
  let wordIndex = -1;
  let visited = 0;
  for (let start = 0; start < slots; start += cooperativeReader.blockSize) {
    if (start > 0 && shouldCancel()) return { cancelled: true, visited, rows: [] };
    const end = Math.min(slots, start + cooperativeReader.blockSize);
    const values = cooperativeReader.load(start, end);
    for (let j = 0; j < end - start; j++) {
      const i = start + j;
      const nextWord = Math.floor(i / 32);
      if (nextWord !== wordIndex) {
        word = table.occupancyWord(root, nextWord);
        wordIndex = nextWord;
      }
      if (!(word & (1 << (i % 32))) ||
          values.kind[j] !== query.kind ||
          !(values.left[j] <= query.right && values.right[j] >= query.left &&
            values.bottom[j] <= query.top && values.top[j] >= query.bottom) ||
          !cooperativeReader.scalar('active', j)) continue;

      const reviewed = cooperativeReader.scalar('reviewed', j);
      if (query.reviewedOnly && reviewed !== true) continue;
      const speed = cooperativeReader.scalar('speedLimit', j);
      if (query.minimumSpeed && (speed === null || !(speed >= query.minimumSpeed))) continue;

      const xy = cooperativeReader.arrayAt(j);
      let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity, zero = 0;
      for (let k = 0; k < xy.length; k += 2) {
        const x = xy[k], y = xy[k + 1];
        left = Math.min(left, x);
        bottom = Math.min(bottom, y);
        right = Math.max(right, x);
        top = Math.max(top, y);
        if (k && x === xy[k - 2] && y === xy[k - 1]) zero++;
      }
      const valid = Number.isFinite(left) && Number.isFinite(bottom) &&
        Number.isFinite(right) && Number.isFinite(top) &&
        xy.length >= 4 && xy.length % 2 === 0 &&
        left === values.left[j] && right === values.right[j] &&
        bottom === values.bottom[j] && top === values.top[j];
      rows.push([
        values.id[j], xy.length / 2, zero, valid, left, bottom, right, top,
        cooperativeReader.scalar('roadName', j), speed, reviewed,
        cooperativeReader.scalar('connections', j),
      ]);
    }
    visited = end;
  }
  return { cancelled: false, visited, rows: rows.sort((a, b) => a[0] - b[0]) };
}
