import { describe, expect, it } from 'vitest';
import { ColumnTable } from './table-paged-runs.mjs';
import { measureHistory } from './accounting.mjs';

describe('paged retained-root reachability accounting', () => {
  it('deduplicates shared blocks and directory pages across retained roots', () => {
    const schema = { x: 'float64', speed: 'uint8', active: 'boolean' };
    const rows = Array.from({ length: 4097 }, (_, i) => ({
      x: i, speed: i % 255, active: i % 2 === 0,
    }));
    const initial = ColumnTable.fromRows(schema, rows, {
      blockRows: 32,
      maximumBytes: 8 * 65536,
    });
    const initialMetrics = measureHistory([initial]);

    expect(initialMetrics.latestRootReachableBytes).toBe(42546);
    expect(initialMetrics.retainedRootsReachableBytes).toBe(42546);
    expect(initialMetrics.historyOnlyReachableBytes).toBe(0);
    expect(initialMetrics.latestRootBytesByKind['column-block']).toBe(40970);

    const edited = initial.editMany([[4096, { x: 123456 }]]);
    const retained = measureHistory([initial, edited]);
    expect(retained.retainedRootsReachableBytes).toBeGreaterThan(retained.latestRootReachableBytes);
    expect(retained.retainedRootsReachableBytes).toBe(
      retained.latestRootReachableBytes + retained.historyOnlyReachableBytes,
    );
    expect(retained.usedPrefixBytes).toBeGreaterThanOrEqual(retained.retainedRootsReachableBytes);
    expect(retained.capacityBytes).toBeGreaterThanOrEqual(retained.usedPrefixBytes);

    const duplicate = measureHistory([initial, edited, edited]);
    expect(duplicate.retainedRootsReachableBytes).toBe(retained.retainedRootsReachableBytes);
    expect(duplicate.latestRootReachableBytes).toBe(retained.latestRootReachableBytes);
  });
});
