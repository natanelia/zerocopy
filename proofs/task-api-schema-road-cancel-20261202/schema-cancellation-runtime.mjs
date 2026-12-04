// Cancellation-only adapter for the pinned packed mixed-column schema.
// Deliberately excludes grouped-bounds and sharding proof dependencies.
import { compileSchema } from '../persistent-columnar-table-20261127/schema-runtime.mjs';
import { key } from '../persistent-columnar-table-20261127/lane-fixture.mjs';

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

export function buildRoadColumns(rows, columns) {
  return table.buildDenseColumns(rows, columns);
}

export function edit(mode, root, batch) {
  if (mode !== 'schema-mixed-packed-column-bulk-direct-row-occupancy32-fieldwise-proof') {
    throw new Error('unsupported cancellation proof mode');
  }
  return table.edit(root, batch, true, undefined, false, false);
}

export function get(mode, root, id) {
  if (mode !== 'schema-mixed-packed-column-bulk-direct-row-occupancy32-fieldwise-proof') {
    throw new Error('unsupported cancellation proof mode');
  }
  return table.get(root, id, undefined, true);
}

export function payload(mode, root) {
  if (mode !== 'schema-mixed-packed-column-bulk-direct-row-occupancy32-fieldwise-proof') {
    throw new Error('unsupported cancellation proof mode');
  }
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

export function size(mode, root) {
  if (mode !== 'schema-mixed-packed-column-bulk-direct-row-occupancy32-fieldwise-proof') {
    throw new Error('unsupported cancellation proof mode');
  }
  return table.size(root);
}
