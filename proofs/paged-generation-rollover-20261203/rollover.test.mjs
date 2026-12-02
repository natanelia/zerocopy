import test from 'node:test';
import assert from 'node:assert/strict';
import { ColumnTable, openPublisher, openReader } from '../persistent-columnar-table-20261127/table-paged-runs.mjs';

const schema = {
  left: 'float64',
  bottom: 'float64',
  right: 'float64',
  top: 'float64',
  kind: 'uint8',
  active: 'boolean',
};

function digest(table) {
  const values = [];
  for (let i = 0; i < table.size; i++) values.push(table.rowDirect(i));
  return JSON.stringify(values);
}

test('fresh generation preserves the current root and leaves retained old roots unchanged', () => {
  const rows = Array.from({ length: 1025 }, (_, i) => ({
    left: i,
    bottom: -i,
    right: i + 10,
    top: 10 - i,
    kind: i % 4,
    active: i % 2 === 0,
  }));
  const initialRows = rows.map(row => ({ ...row }));
  const initial = ColumnTable.fromRows(schema, rows, { blockRows: 32, maximumBytes: 16 * 1024 * 1024 });
  const publisher = openPublisher(initial);
  const reader = openReader(publisher.initial());
  const initialDigest = digest(initial);
  let current = initial;

  for (let revision = 0; revision < 20; revision++) {
    const edits = [];
    for (let j = 0; j < 40; j++) {
      const index = (revision * 31 + j * 17 + 7) % rows.length;
      const row = rows[index];
      const delta = (revision + j + 1) / 128;
      edits.push([index, {
        left: row.left + delta,
        right: row.right + delta,
        kind: (row.kind + 1) % 4,
        active: !row.active,
      }]);
    }
    const next = current.editMany(edits);
    for (const [index, patch] of edits) Object.assign(rows[index], patch);
    current = next;
    const attached = reader.accept(publisher.publish(current));
    assert.equal(digest(attached), JSON.stringify(rows.map(row => ({
      left: row.left,
      bottom: row.bottom,
      right: row.right,
      top: row.top,
      kind: row.kind,
      active: row.active,
    }))));
  }

  const compacted = ColumnTable.fromRows(schema, rows, { blockRows: 32, maximumBytes: 16 * 1024 * 1024 });
  assert.notEqual(compacted.descriptor().memory, current.descriptor().memory);
  assert.equal(digest(compacted), digest(current));
  assert.equal(digest(initial), initialDigest);
  assert(compacted.allocatedBytes < current.allocatedBytes, 'fresh generation should discard unreachable append-only history');
  for (let i = 0; i < rows.length; i++) {
    assert.deepEqual(initial.rowDirect(i), initialRows[i]);
    assert.deepEqual(compacted.rowDirect(i), current.rowDirect(i));
  }
});
