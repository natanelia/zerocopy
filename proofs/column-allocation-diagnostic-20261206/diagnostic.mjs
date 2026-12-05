import { readFileSync, writeFileSync } from 'node:fs';
import { configureMemory } from '../../dist/shared.js';
import { compileSchema } from './instrumented-schema-runtime.mjs';
import { key } from '../persistent-columnar-table-20261127/lane-fixture.mjs';
import { encodeRoads, decodeRoads } from '../persistent-columnar-table-20261127/road-binary-input.mjs';

const fixturePath = 'road-input/roads-100000.json';
const bytes = readFileSync(fixturePath);
const rows = JSON.parse(bytes.toString('utf8'));
const binary = encodeRoads(rows);
const decoded = decodeRoads(binary, 100000);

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

let published = false;
let failure = null;
try {
  const root = table.buildDenseColumns(100000, decoded.columns);
  published = true;
  writeFileSync(process.env.DIAGNOSTIC_OUTPUT || 'allocation-results.json',
    JSON.stringify({
      fixtureRows: rows.length,
      fixtureBytes: bytes.byteLength,
      fixtureSha256: 'f4ea04346be80ced7957d982ee7d891c0b18284a670bfc269aa9c8feb22654c7',
      maximumBytes: 512 * 1024 * 1024,
      events,
      published,
      arenaUsage: table.arenaUsage(root),
    }, null, 2) + '\n');
} catch (error) {
  failure = { name: error?.name, message: error?.message, stack: error?.stack };
  writeFileSync(process.env.DIAGNOSTIC_OUTPUT || 'allocation-results.json',
    JSON.stringify({
      fixtureRows: rows.length,
      fixtureBytes: bytes.byteLength,
      fixtureSha256: 'f4ea04346be80ced7957d982ee7d891c0b18284a670bfc269aa9c8feb22654c7',
      maximumBytes: 512 * 1024 * 1024,
      events,
      published,
      failure,
    }, null, 2) + '\n');
  console.error(JSON.stringify({ published, events, failure }, null, 2));
  process.exitCode = 1;
}
