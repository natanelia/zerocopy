import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Field, Float64, List, RecordBatch, Schema, Struct, Table, makeData,
} from 'apache-arrow';
import { SharedList } from '../../dist/shared.js';
import { fromGeoArrowTable, packLineStringsXY, toGeoArrowTable } from '../../dist/geoarrow.js';
import { borrowCanonicalBatch } from './borrow-canonical.mjs';

const path = values => new SharedList('number').pushMany(values);
const metadata = new Map([
  ['ARROW:extension:name', 'geoarrow.linestring'],
  ['ARROW:extension:metadata', '{}'],
]);

function tableWith(data) {
  const field = new Field('geometry', data.type, true, metadata);
  const schema = new Schema([field]);
  return new Table(new RecordBatch(schema, makeData({
    type: new Struct(schema.fields),
    length: data.length,
    children: [data],
  })));
}

test('borrows canonical shared offsets, coordinates and validity without changing values', () => {
  const packed = packLineStringsXY([
    path([1, 2, 3, 4]),
    null,
    path([]),
    path([5, 6]),
  ]);
  const table = toGeoArrowTable(packed);
  const baseline = fromGeoArrowTable(table).batches[0];
  const borrowed = borrowCanonicalBatch(table);

  assert.ok(borrowed);
  assert.strictEqual(borrowed.offsets.buffer, packed.offsets.buffer);
  assert.strictEqual(borrowed.coordinates.buffer, packed.coordinates.buffer);
  assert.strictEqual(borrowed.validity.buffer, packed.validity.buffer);
  assert.deepEqual([...borrowed.offsets], [...baseline.offsets]);
  assert.deepEqual([...borrowed.coordinates], [...baseline.coordinates]);
  assert.deepEqual([...borrowed.validity], [...baseline.validity]);
});

test('does not borrow sliced batches or batches requiring offset normalization', () => {
  const packed = packLineStringsXY([path([1, 2, 3, 4]), null, path([5, 6])]);
  const table = toGeoArrowTable(packed);
  assert.equal(borrowCanonicalBatch(table.slice(1, 3)), null);

  const source = toGeoArrowTable({
    offsets: Int32Array.of(0, 4),
    coordinates: Float64Array.of(1, 2, -999, -888, 3, 4, 5, 6),
    validity: null,
  }).getChild('geometry').data[0];
  const type = new List(source.type.valueField);
  const hiddenNullSpan = makeData({
    type,
    length: 4,
    child: source.children[0],
    nullBitmap: Uint8Array.of(13),
    valueOffsets: Int32Array.of(0, 1, 2, 2, 4),
  });
  assert.equal(borrowCanonicalBatch(tableWith(hiddenNullSpan)), null);
});

test('does not borrow ordinary ArrayBuffer input or explicit independent-copy requests', () => {
  const table = toGeoArrowTable({
    offsets: Int32Array.of(0, 2),
    coordinates: Float64Array.of(1, 2, 3, 4),
    validity: null,
  });
  assert.equal(borrowCanonicalBatch(table), null);

  const shared = packLineStringsXY([path([1, 2])]);
  const sharedTable = toGeoArrowTable(shared);
  assert.equal(borrowCanonicalBatch(sharedTable, { copy: true }), null);
});

test('documents that borrowed metadata follows source mutation while baseline metadata is detached', () => {
  const packed = packLineStringsXY([path([1, 2, 3, 4]), path([5, 6])]);
  const table = toGeoArrowTable(packed);
  const baseline = fromGeoArrowTable(table).batches[0];
  const borrowed = borrowCanonicalBatch(table);
  assert.ok(borrowed);

  packed.offsets[1] = 0;
  assert.equal(borrowed.offsets[1], 0);
  assert.equal(baseline.offsets[1], 2);

  const nullable = packLineStringsXY([path([1, 2]), null, path([3, 4])]);
  const nullableTable = toGeoArrowTable(nullable);
  const nullableBaseline = fromGeoArrowTable(nullableTable).batches[0];
  const nullableBorrowed = borrowCanonicalBatch(nullableTable);
  assert.ok(nullableBorrowed?.validity);

  nullable.validity[0] ^= 1;
  assert.notEqual(nullableBorrowed.validity[0], nullableBaseline.validity[0]);
});
