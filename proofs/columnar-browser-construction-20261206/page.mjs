import { configureMemory } from '../../dist/shared.js';
import { compileSchema } from '../column-allocation-diagnostic-20261206/instrumented-schema-runtime.mjs';
import { key } from '../persistent-columnar-table-20261127/lane-fixture.mjs';
import { decodeRoads } from '../persistent-columnar-table-20261127/road-binary-input.mjs';

const FIXTURE_SHA = 'f4ea04346be80ced7957d982ee7d891c0b18284a670bfc269aa9c8feb22654c7';
const ROWS = 100000;
const fields = ['id', 'kind', 'active', 'left', 'bottom', 'right', 'top', 'xy',
  'roadName', 'speedLimit', 'reviewed', 'connections'];

function sameValue(actual, expected) {
  if (Array.isArray(expected)) {
    return Array.isArray(actual) && actual.length === expected.length &&
      actual.every((value, index) => Object.is(value, expected[index]));
  }
  return Object.is(actual, expected);
}

export async function run() {
  if (!crossOriginIsolated || typeof SharedArrayBuffer !== 'function') {
    throw new Error('browser construction proof requires cross-origin isolation');
  }
  const [jsonResponse, binaryResponse] = await Promise.all([
    fetch('/road-fixture.json'), fetch('/road-fixture.bin'),
  ]);
  if (!jsonResponse.ok || !binaryResponse.ok) throw new Error('pinned fixture unavailable');
  const rows = await jsonResponse.json();
  const binary = await binaryResponse.arrayBuffer();
  if (!Array.isArray(rows) || rows.length !== ROWS) throw new Error('fixture row count mismatch');
  const decoded = decodeRoads(binary, ROWS);
  configureMemory({ maximumBytes: 512 * 1024 * 1024 });

  const events = [];
  const table = compileSchema({
    id: 'number', kind: 'number', active: 'boolean', left: 'number', bottom: 'number',
    right: 'number', top: 'number', xy: 'number[]', roadName: 'string?',
    speedLimit: 'number?', reviewed: 'boolean', connections: 'number[]?',
  }, key, {
    allowFloat64Arrays: true,
    packedOccupancy: true,
    onDenseAllocation: event => events.push(event),
  });

  const started = performance.now();
  let root;
  let failure = null;
  try {
    root = table.buildDenseColumns(ROWS, decoded.columns);
  } catch (error) {
    failure = { name: error?.name ?? 'Error', message: String(error?.message ?? error),
      stack: error?.stack ?? null };
  }
  const constructionMs = performance.now() - started;
  if (!root) {
    return { fixtureRows: rows.length, fixtureSha256: FIXTURE_SHA, maximumBytes: 512 * 1024 * 1024,
      constructionMs, published: false, events, failure, verifiedRows: 0 };
  }

  const readStarted = performance.now();
  if (table.size(root) !== ROWS) throw new Error('index cardinality mismatch');
  for (let i = 0; i < ROWS; i++) {
    const expected = rows[i];
    const actual = table.get(root, expected.id);
    if (!actual) throw new Error('missing keyed row at source index ' + i);
    for (const field of fields) {
      if (!sameValue(actual[field], expected[field])) {
        throw new Error('column readback mismatch at row ' + i + ', field ' + field);
      }
    }
  }
  const readbackMs = performance.now() - readStarted;
  const arenas = table.arenaUsage(root);
  if (events.length !== 20) throw new Error('expected 20 physical allocation events, got ' + events.length);
  if (new Set(events.map(event => event.arenaId)).size !== 1) {
    throw new Error('physical list roots did not report one shared arena identity');
  }
  for (let i = 1; i < events.length; i++) {
    if (events[i].usedBefore < events[i - 1].usedAfter) {
      throw new Error('shared arena accounting is not monotonic');
    }
  }
  return {
    fixtureRows: rows.length, fixtureSha256: FIXTURE_SHA, binaryBytes: binary.byteLength,
    maximumBytes: 512 * 1024 * 1024, constructionMs, readbackMs,
    published: true, verifiedRows: ROWS, fieldsVerified: fields,
    events, arenaUsage: arenas,
  };
}
