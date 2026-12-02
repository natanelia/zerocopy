import { DataType, Precision } from 'apache-arrow';

// Proof-only prototype. It preserves the importer's schema and data validation,
// but borrows metadata buffers only for a canonical, immutable shared batch.
function planarMetadata(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const { crs, edges } = value;
  if (edges !== undefined) return false;
  return crs === undefined || typeof crs === 'string' ||
    (typeof crs === 'object' && crs !== null && !Array.isArray(crs));
}

function xyLayout(vertices) {
  const double = field => DataType.isFloat(field.type) && field.type.precision === Precision.DOUBLE;
  if (DataType.isFixedSizeList(vertices) && vertices.listSize === 2 && double(vertices.valueField)) return 'interleaved';
  if (DataType.isStruct(vertices) && vertices.children.length === 2 && vertices.children.every(double)) return 'separated';
  return null;
}

function bitmap(data) {
  if (data.nullCount === 0) return null;
  if (!data.nullBitmap || data.nullBitmap.length < Math.ceil((data.offset + data.length) / 8)) {
    throw new RangeError('Incomplete Arrow validity bitmap');
  }
  return data.nullBitmap;
}

function requireValidRange(data, start, end) {
  if (end > data.length) throw new RangeError('Truncated GeoArrow vertices');
  const bits = bitmap(data);
  if (bits) {
    for (let i = data.offset + start; i < data.offset + end; i++) {
      if (!(bits[Math.floor(i / 8)] & (1 << (i % 8)))) {
        throw new TypeError('GeoArrow vertices and coordinates must be valid');
      }
    }
  }
}

export function borrowCanonicalBatch(table, { column = 'geometry', copy = false } = {}) {
  if (copy || typeof SharedArrayBuffer === 'undefined' || table?.batches?.length !== 1) return null;

  const index = table.schema.fields.findIndex(field => field.name === column);
  const field = table.schema.fields[index];
  if (field?.metadata.get('ARROW:extension:name') !== 'geoarrow.linestring') {
    throw new TypeError('Expected geoarrow.linestring column "' + column + '"');
  }
  const metadata = JSON.parse(field.metadata.get('ARROW:extension:metadata') ?? '{}');
  if (!planarMetadata(metadata)) throw new TypeError('Only planar GeoArrow LineStrings are supported');
  if (!(DataType.isList(field.type) || DataType.isLargeList(field.type))) {
    throw new TypeError('Expected a GeoArrow list');
  }
  const layout = xyLayout(field.type.valueType);
  if (layout !== 'interleaved') return null;

  const lines = table.batches[0].data.children[index];
  const rows = lines.length;
  if (rows === 0 || lines.offset !== 0) return null;

  const source = lines.valueOffsets;
  const vertices = lines.children[0];
  if (!vertices || xyLayout(vertices.type) !== layout ||
      !(source instanceof Int32Array) || source.length !== rows + 1 ||
      source.byteOffset !== 0 || !(source.buffer instanceof SharedArrayBuffer) ||
      source[0] !== 0) return null;

  const first = Number(source[0]);
  const last = Number(source[rows]);
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) ||
      first !== 0 || last < first || last > vertices.length) return null;

  const bits = bitmap(lines);
  if (bits && (!(bits instanceof Uint8Array) || bits.byteOffset !== 0 ||
      !(bits.buffer instanceof SharedArrayBuffer) || bits.length !== Math.ceil(rows / 8))) return null;

  let count = 0;
  let previous = first;
  for (let row = 0; row < rows; row++) {
    const next = Number(source[row + 1]);
    if (!Number.isSafeInteger(next) || next < previous || next > last) return null;
    const bit = lines.offset + row;
    const present = !bits || (bits[Math.floor(bit / 8)] & (1 << (bit % 8))) !== 0;
    if (present) {
      count += next - previous;
      if (count > 0x7fffffff) return null;
    } else if (next !== previous) {
      // Null rows with hidden child spans need normalized offsets and coordinates.
      return null;
    }
    previous = next;
  }

  if (count !== last - first || count !== last ||
      vertices.offset !== 0 || vertices.length !== last) return null;

  const axes = vertices.children;
  if (axes.length !== 1) return null;
  const axis = axes[0];
  const values = axis.values;
  if (!(values instanceof Float64Array) || axis.offset !== 0 ||
      values.byteOffset !== 0 || !(values.buffer instanceof SharedArrayBuffer) ||
      values.length !== last * 2) return null;

  requireValidRange(vertices, first, last);
  requireValidRange(axis, first * 2, last * 2);

  // Match the baseline coordinate-view behavior; only offsets/validity backing
  // allocations are removed by this prototype.
  const coordinates = new Float64Array(values.buffer, values.byteOffset + first * 16, count * 2);
  return { offsets: source, coordinates, validity: bits };
}
