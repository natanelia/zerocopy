// Proof-only prototype. It is deliberately stricter than the production importer.
export function borrowCanonicalBatch(table, { copy = false } = {}) {
  if (copy || typeof SharedArrayBuffer === 'undefined' || table?.batches?.length !== 1) return null;

  const lines = table.batches[0]?.data?.children?.[0];
  if (!lines || lines.offset !== 0 || !Number.isSafeInteger(lines.length) || lines.length < 1) return null;

  const rows = lines.length;
  const offsets = lines.valueOffsets;
  const vertices = lines.children?.[0];
  const axes = vertices?.children;
  if (!(offsets instanceof Int32Array) || offsets.length !== rows + 1 ||
      offsets.byteOffset !== 0 || !(offsets.buffer instanceof SharedArrayBuffer) ||
      offsets[0] !== 0 || !vertices || vertices.offset !== 0 ||
      !axes || axes.length !== 1) return null;

  const axis = axes[0];
  const coordinates = axis.values;
  if (!(coordinates instanceof Float64Array) || axis.offset !== 0 ||
      coordinates.byteOffset !== 0 || !(coordinates.buffer instanceof SharedArrayBuffer)) return null;

  const last = offsets[rows];
  if (!Number.isSafeInteger(last) || last < 0 || vertices.length !== last ||
      coordinates.length !== last * 2) return null;

  const validity = lines.nullCount === 0 ? null : lines.nullBitmap;
  if (lines.nullCount > 0 &&
      (!(validity instanceof Uint8Array) || validity.byteOffset !== 0 ||
       !(validity.buffer instanceof SharedArrayBuffer) ||
       validity.length !== Math.ceil(rows / 8))) return null;

  let previous = 0;
  let visibleVertices = 0;
  let nullRows = 0;
  for (let row = 0; row < rows; row++) {
    const next = offsets[row + 1];
    if (!Number.isSafeInteger(next) || next < previous || next > last) return null;

    const present = validity === null || (validity[row >>> 3] & (1 << (row & 7))) !== 0;
    if (present) {
      visibleVertices += next - previous;
    } else {
      nullRows++;
      // Arrow permits null rows to own hidden child spans. Such rows need normalization.
      if (next !== previous) return null;
    }
    previous = next;
  }

  if (visibleVertices !== last || nullRows !== lines.nullCount) return null;
  return { offsets, coordinates, validity };
}
