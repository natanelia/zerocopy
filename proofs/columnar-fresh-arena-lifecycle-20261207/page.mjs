import { configureMemory } from '../../dist/shared.js';
import { Arena } from '../../dist/arena.js';
import { compileSchema } from '../column-allocation-diagnostic-20261206/instrumented-schema-runtime.mjs';
import { key } from '../persistent-columnar-table-20261127/lane-fixture.mjs';
import { decodeRoads } from '../persistent-columnar-table-20261127/road-binary-input.mjs';

const FIXTURE_SHA = 'f4ea04346be80ced7957d982ee7d891c0b18284a670bfc269aa9c8feb22654c7';
const ROWS = 100000;
const GENERATIONS = 8;
const fields = ['id', 'kind', 'active', 'left', 'bottom', 'right', 'top', 'xy',
  'roadName', 'speedLimit', 'reviewed', 'connections'];

function sameValue(actual, expected) {
  if (Array.isArray(expected)) {
    return Array.isArray(actual) && actual.length === expected.length &&
      actual.every((value, index) => Object.is(value, expected[index]));
  }
  return Object.is(actual, expected);
}
function verifyRoot(table, root, rows) {
  if (table.size(root) !== ROWS) throw new Error('index cardinality mismatch');
  for (let i = 0; i < ROWS; i++) {
    const expected = rows[i];
    const actual = table.get(root, expected.id);
    if (!actual) throw new Error('missing keyed row at source index ' + i);
    for (const field of fields) {
      if (!sameValue(actual[field], expected[field])) {
        throw new Error('row ' + i + ', field ' + field + ' differs');
      }
    }
  }
}

function compile(freshArenas, events) {
  return compileSchema({
    id: 'number', kind: 'number', active: 'boolean', left: 'number', bottom: 'number',
    right: 'number', top: 'number', xy: 'number[]', roadName: 'string?',
    speedLimit: 'number?', reviewed: 'boolean', connections: 'number[]?',
  }, key, {
    allowFloat64Arrays: true,
    packedOccupancy: true,
    onDenseAllocation: event => events.push(event),
    ...(freshArenas ? { createArenas: () => ({ index: new Arena(), list: new Arena() }) } : {}),
  });
}

async function runArm(name, freshArenas, rows, decoded) {
  const events = [];
  const table = compile(freshArenas, events);
  const retained = [];
  const builds = [];
  let constructionTotalMs = 0;
  for (let generation = 1; generation <= GENERATIONS; generation++) {
    events.length = 0;
    const started = performance.now();
    const root = table.buildDenseColumns(ROWS, decoded.columns);
    const constructionMs = performance.now() - started;
    constructionTotalMs += constructionMs;
    const arenaUsage = table.arenaUsage(root);
    if (arenaUsage.length !== 2) {
      throw new Error(name + ': expected independent index/list arenas, got ' + arenaUsage.length);
    }
    if (freshArenas && new Set(arenaUsage.map(a => a.id)).size !== 2) {
      throw new Error(name + ': index and list arenas must be distinct');
    }
    retained.push(root);
    builds.push({ generation, constructionMs, arenaUsage,
      allocationEvents: events.length });
  }

  // Verify every historical root only after all later publications have completed.
  // Keeping these roots alive deliberately measures the retained-generation case.
  const verificationStarted = performance.now();
  for (let i = 0; i < retained.length; i++) verifyRoot(table, retained[i], rows);
  const fullReadbackMs = performance.now() - verificationStarted;

  const unique = new Map();
  for (const root of retained) {
    for (const arena of table.arenaUsage(root)) {
      const previous = unique.get(arena.id);
      if (previous && previous.capacity !== arena.capacity) {
        throw new Error(name + ': arena capacity changed while roots were retained');
      }
      unique.set(arena.id, arena);
    }
  }
  const arenas = [...unique.values()];
  return {
    name, freshArenas, generations: retained.length,
    verifiedRoots: retained.length, verifiedRows: retained.length * ROWS,
    verifiedFields: fields, constructionTotalMs, fullReadbackMs,
    uniqueArenaCount: arenas.length,
    aggregateArenaUsedBytes: arenas.reduce((sum, a) => sum + a.used, 0),
    aggregateArenaCapacityBytes: arenas.reduce((sum, a) => sum + a.capacity, 0),
    builds, arenas,
    note: 'All roots remain strongly reachable at measurement time. Arena bytes are logical allocator metrics, not process RSS/PSS.',
  };
}

export async function run() {
  if (!crossOriginIsolated || typeof SharedArrayBuffer !== 'function') {
    throw new Error('browser lifecycle proof requires cross-origin isolation');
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
  const control = await runArm('same-default-arena', false, rows, decoded);
  const candidate = await runArm('fresh-arena-per-generation', true, rows, decoded);
  return {
    fixtureRows: rows.length, fixtureSha256: FIXTURE_SHA, binaryBytes: binary.byteLength,
    generations: GENERATIONS, published: true, verifiedRows: ROWS,
    control, candidate,
    interpretation: 'The candidate gives each generation independent index/list WebAssembly.Memory instances. All eight roots remain retained; this measures isolation and retained-memory cost, not reclamation after reader release.',
  };
}
