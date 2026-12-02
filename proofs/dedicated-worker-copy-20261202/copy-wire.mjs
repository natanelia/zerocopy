// Proof-only per-reader copy of the schema snapshot descriptor.
// Each reader gets independent owned ArrayBuffers; no source arena is transferred.
export function copyWireForWorker(owner, template, getWorkerData) {
  if (!owner || !owner.index || !owner.columns || typeof getWorkerData !== 'function') {
    throw new TypeError('invalid copy source');
  }
  const structures = template?.data?.structures;
  const sourceArenas = template?.data?.arenas;
  if (!structures || typeof structures !== 'object' || !Array.isArray(sourceArenas) || sourceArenas.length === 0) {
    throw new TypeError('invalid shared wire template');
  }

  const owned = Object.create(null);
  for (const name of Object.keys(structures)) {
    if (name === 'index') owned.index = owner.index;
    else if (Object.hasOwn(owner.columns, name)) owned[name] = owner.columns[name];
    else throw new TypeError('wire references an unknown column');
  }
  if (Object.keys(owned).length !== Object.keys(structures).length) {
    throw new TypeError('wire structure mismatch');
  }

  const data = getWorkerData(owned, { copy: true });
  if (!Array.isArray(data.arenas) || data.arenas.length !== sourceArenas.length) {
    throw new TypeError('copied arena count mismatch');
  }
  for (let i = 0; i < data.arenas.length; i++) {
    const source = sourceArenas[i], copy = data.arenas[i];
    if (copy.id !== source.id || copy.used !== source.used ||
        !(copy.copy instanceof Uint8Array) || copy.memory !== undefined ||
        copy.copy.byteOffset !== 0 || copy.copy.byteLength !== copy.copy.buffer.byteLength) {
      throw new TypeError('invalid copied arena');
    }
  }
  return { ...template, data };
}

export function copyTransferList(wire) {
  const arenas = wire?.data?.arenas;
  if (!Array.isArray(arenas) || arenas.length === 0) throw new TypeError('missing copied arenas');
  const buffers = [], seen = new Set();
  for (const arena of arenas) {
    const copy = arena?.copy;
    if (!(copy instanceof Uint8Array) || !(copy.buffer instanceof ArrayBuffer) ||
        copy.byteOffset !== 0 || copy.byteLength !== copy.buffer.byteLength || seen.has(copy.buffer)) {
      throw new TypeError('invalid or aliased copy buffer');
    }
    seen.add(copy.buffer);
    buffers.push(copy.buffer);
  }
  return buffers;
}
