import test from 'node:test';
import assert from 'node:assert/strict';
import { ColumnTable } from '../persistent-columnar-table-20261127/table-paged-runs.mjs';
import { measureHistory } from './accounting.mjs';

test('reachable-byte accounting deduplicates shared blocks and pages across retained roots', () => {
  const schema = { x: 'float64', speed: 'uint8', active: 'boolean' };
  const rows = Array.from({ length: 4097 }, (_, i) => ({
    x: i, speed: i % 255, active: i % 2 === 0,
  }));
  const initial = ColumnTable.fromRows(schema, rows, { blockRows: 32, maximumBytes: 8 * 65536 });
  const initialMetrics = measureHistory([initial]);
  assert.equal(initialMetrics.latestRootReachableBytes, 42546);
  assert.equal(initialMetrics.retainedRootsReachableBytes, 42546);
  assert.equal(initialMetrics.historyOnlyReachableBytes, 0);
  assert.equal(initialMetrics.latestRootBytesByKind['column-block'], 40970);

  const edited = initial.editMany([[4096, { x: 123456 }]]);
  const retained = measureHistory([initial, edited]);
  assert(retained.retainedRootsReachableBytes > retained.latestRootReachableBytes);
  assert.equal(
    retained.retainedRootsReachableBytes,
    retained.latestRootReachableBytes + retained.historyOnlyReachableBytes,
  );
  assert(retained.usedPrefixBytes >= retained.retainedRootsReachableBytes);
  assert(retained.capacityBytes >= retained.usedPrefixBytes);

  const duplicate = measureHistory([initial, edited, edited]);
  assert.equal(duplicate.retainedRootsReachableBytes, retained.retainedRootsReachableBytes);
  assert.equal(duplicate.latestRootReachableBytes, retained.latestRootReachableBytes);
});
