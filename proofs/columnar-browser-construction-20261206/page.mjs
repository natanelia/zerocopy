import { configureMemory } from '../../dist/shared.js';
import { compileSchema } from '../column-allocation-diagnostic-20261206/instrumented-schema-runtime.mjs';
import { key } from '../persistent-columnar-table-20261127/lane-fixture.mjs';
import { decodeRoads } from '../persistent-columnar-table-20261127/road-binary-input.mjs';

const FIXTURE_SHA = 'f4ea04346be80ced7957d982ee7d891c0b18284a670bfc269aa9c8feb22654c7';
const ROWS = 100000;
const MAX_BUILDS = 20;
const fields = ['id', 'kind', 'active', 'left', 'bottom', 'right', 'top', 'xy',
  'roadName', 'speedLimit', 'reviewed', 'connections'];

function sameValue(actual, expected) {
  if (Array.isArray(expected)) {
    return Array.isArray(actual) && actual.length === expected.length &&
      actual.every((value, index) => Object.is(value, expected[index]));
  }
  return Object.is(actual, expected);
}
function verifyRow(table, root, expected, index) {
  const actual = table.get(root, expected.id);
  if (!actual) throw new Error('missing keyed row at source index ' + index);
  for (const field of fields) {
    if (!sameValue(actual[field], expected[field])) {
      throw new Error('column readback mismatch at row ' + index + ', field ' + field);
    }
  }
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

  let currentEvents = [];
  const table = compileSchema({
    id: 'number', kind: 'number', active: 'boolean', left: 'number', bottom: 'number',
    right: 'number', top: 'number', xy: 'number[]', roadName: 'string?',
    speedLimit: 'number?', reviewed: 'boolean', connections: 'number[]?',
  }, key, {
    allowFloat64Arrays: true,
    packedOccupancy: true,
    onDenseAllocation: event => currentEvents.push(event),
  });

  const builds = [];
  let root;
  let totalConstructionMs = 0;
  for (let attempt = 1; attempt <= MAX_BUILDS; attempt++) {
    currentEvents = [];
    const started = performance.now();
    try {
      const next = table.buildDenseColumns(ROWS, decoded.columns);
      const constructionMs = performance.now() - started;
      totalConstructionMs += constructionMs;
      root = next;
      const events = currentEvents;
      const arenaUsage = table.arenaUsage(root);
      if (events.length !== 20) throw new Error('expected 20 physical allocation events, got ' + events.length);
      if (new Set(events.map(event => event.arenaId)).size !== 1) {
        throw new Error('physical roots within a build did not share one list arena');
      }
      builds.push({ attempt, constructionMs, published: true, events, arenaUsage });
      if (attempt === 1) {
        const readStarted = performance.now();
        if (table.size(root) !== ROWS) throw new Error('index cardinality mismatch');
        for (let i = 0; i < ROWS; i++) verifyRow(table, root, rows[i], i);
        builds[0].fullReadbackMs = performance.now() - readStarted;
        builds[0].verifiedRows = ROWS;
        builds[0].fieldsVerified = fields;
      } else {
        for (const i of [0, 49999, 99999]) verifyRow(table, root, rows[i], i);
        builds[builds.length - 1].sampledRowsVerified = [0, 49999, 99999];
      }
    } catch (error) {
      builds.push({ attempt, constructionMs: performance.now() - started,
        published: false, events: currentEvents,
        failure: { name: error?.name ?? 'Error', message: String(error?.message ?? error),
          stack: error?.stack ?? null } });
      break;
    }
  }
  const successful = builds.filter(build => build.published);
  const arenaIdsStable = successful.length > 1 &&
    successful.every(build => build.arenaUsage.map(arena => arena.id).join(',') ===
      successful[0].arenaUsage.map(arena => arena.id).join(','));
  return {
    fixtureRows: rows.length, fixtureSha256: FIXTURE_SHA, binaryBytes: binary.byteLength,
    published: successful.length > 0, verifiedRows: successful[0]?.verifiedRows ?? 0,
    maximumBytes: 512 * 1024 * 1024, maxBuilds: MAX_BUILDS,
    successfulBuilds: successful.length, totalConstructionMs, arenaIdsStable,
    builds, finalArenaUsage: root ? table.arenaUsage(root) : [],
    note: 'Repeated builds use the same module instance and default arenas; no workers or cancellation are created.',
  };
}
