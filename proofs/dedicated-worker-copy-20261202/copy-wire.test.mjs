import test from 'node:test';
import assert from 'node:assert/strict';
import { Arena, configureMemory, getWorkerData } from '../../dist/shared.js';
import { compileSchema } from '../persistent-columnar-table-20261127/schema-runtime.mjs';
import { copyWireForWorker, copyTransferList } from './copy-wire.mjs';

configureMemory({ maximumBytes: 64 * 1024 * 1024 });

test('per-reader copy owns exact used prefixes and transferable buffers', () => {
  const table = compileSchema({ id: 'number', value: 'number', label: 'string?' }, undefined, {
    createArenas: () => ({ index: new Arena(), list: new Arena() })
  });
  const owner = table.build([
    { id: 1, value: 12.5, label: 'road/北' },
    { id: 2, value: -0, label: null }
  ]);
  const shared = table.wire(owner);
  const copied = copyWireForWorker(owner, shared, getWorkerData);

  assert.equal(copied.signature, shared.signature);
  assert.deepEqual(
    copied.data.arenas.map(({ id, used }) => [id, used]),
    shared.data.arenas.map(({ id, used }) => [id, used])
  );
  assert.equal(copied.data.arenas.every(a => a.memory === undefined && a.copy instanceof Uint8Array), true);
  for (let i = 0; i < copied.data.arenas.length; i++) {
    const source = shared.data.arenas[i];
    const expected = new Uint8Array(source.memory.buffer, 0, source.used);
    assert.deepEqual(copied.data.arenas[i].copy, expected);
  }

  const transfers = copyTransferList(copied);
  assert.equal(transfers.length, copied.data.arenas.length);
  assert.equal(new Set(transfers).size, transfers.length);
  assert.equal(transfers.every(x => x instanceof ArrayBuffer), true);
});

test('copy boundary rejects unknown roots and aliased transfer buffers', () => {
  const table = compileSchema({ id: 'number', value: 'number' }, undefined, {
    createArenas: () => ({ index: new Arena(), list: new Arena() })
  });
  const owner = table.build([{ id: 1, value: 2 }]);
  const shared = table.wire(owner);
  assert.throws(
    () => copyWireForWorker(owner, {
      ...shared,
      data: { ...shared.data, structures: { ...shared.data.structures, missing: {} } }
    }, getWorkerData),
    /unknown column/
  );

  const copied = copyWireForWorker(owner, shared, getWorkerData);
  const [first] = copied.data.arenas;
  assert.throws(() => copyTransferList({
    data: { arenas: [first, { ...first }] }
  }), /aliased copy buffer/);
});
