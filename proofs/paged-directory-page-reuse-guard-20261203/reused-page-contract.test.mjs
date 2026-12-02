import test from 'node:test';
import assert from 'node:assert/strict';
import { ColumnTable, openPublisher, openReader } from '../persistent-columnar-table-20261127/table-paged-runs.mjs';

test('same-address page reuse relies on immutable published shared memory', () => {
  const schema = { x: 'float64', speed: 'uint8', active: 'boolean' };
  const rows = Array.from({ length: 4097 }, (_, i) => ({
    x: i,
    speed: i % 255,
    active: i % 2 === 0,
  }));
  const table = ColumnTable.fromRows(schema, rows, {
    blockRows: 32,
    maximumBytes: 8 * 65536,
  });
  const publisher = openPublisher(table);
  const initial = structuredClone(publisher.initial());
  const reuseReader = openReader(initial, { reuse: true });
  const fullReader = openReader(initial, { reuse: false });

  const fork = table.editMany([[4096, { x: 123456 }]]);
  const descriptor = fork.descriptor();
  const slots = Math.ceil(rows.length / 32) * Object.keys(schema).length;
  const pageCount = Math.ceil(slots / 64);
  const initialTop = new Uint32Array(initial.full.memory.buffer, initial.full.root, pageCount);
  const nextTop = new Uint32Array(descriptor.memory.buffer, descriptor.root, pageCount);

  // Editing the last block in column x copies directory page 2 but reuses page 0.
  assert.equal(nextTop[0], initialTop[0], 'page 0 should be structurally shared');
  assert.notEqual(nextTop[2], initialTop[2], 'the edited column page should be copied');

  const pageAddress = nextTop[0];
  const page = new Uint32Array(descriptor.memory.buffer, pageAddress, 64);
  const originalBlockAddress = page[0];
  assert.notEqual(originalBlockAddress, pageAddress);

  // This is deliberately outside the supported table writer API. It probes the
  // writable SharedArrayBuffer exposed by descriptor(), not a normal edit.
  page[0] = pageAddress;
  const publication = structuredClone(publisher.publish(fork));

  // Independent attachment checks the corrupted block pointer and rejects it.
  assert.throws(
    () => fullReader.accept(publication),
    /invalid column block/,
    'full validation should reject the corrupted reused page',
  );

  // The already-retained root observes the shared-memory write.
  const oldRowAfterWrite = reuseReader.snapshot.rowDirect(0);
  assert.notEqual(oldRowAfterWrite.x, rows[0].x, 'the retained root should expose the aliasing');

  // Same-address reuse skips the block loop for page 0 and accepts the root.
  const accepted = reuseReader.accept(publication);
  assert.notEqual(accepted.rowDirect(0).x, rows[0].x);

  console.log(JSON.stringify({
    finding: 'reused directory page content is trusted immutable',
    reuseFalseRejected: true,
    reuseTrueAccepted: true,
    retainedRootObservedWrite: true,
    pageAddress,
    originalBlockAddress,
    corruptedRow0X: oldRowAfterWrite.x,
    originalRow0X: rows[0].x,
  }));
});
