import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const temporary = mkdtempSync(join(tmpdir(), 'heaplark-package-'));
const run = (command, args, cwd = temporary) => execFileSync(command, args, { cwd, encoding: 'utf8', timeout: 120000 });
try {
  // Inspect the actual archive, not imports resolved against the source checkout.
  const [archive] = JSON.parse(run('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', temporary], root));
  const paths = new Set(archive.files.map(file => file.path));
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  for (const conditions of Object.values(pkg.exports)) {
    for (const path of Object.values(conditions)) assert.ok(paths.has(path.replace(/^\.\//, '')), `Missing export: ${path}`);
  }
  for (const path of paths) {
    if (path.endsWith('.ts')) assert.match(path, /^dist\/types\/.+\.d\.ts$/, path);
    assert.doesNotMatch(path, /\.wasm$/, path);
    assert.doesNotMatch(path, /(?:^|\/)(?:node_modules|website|proofs|scripts|rust|\.github)\//, path);
    assert.doesNotMatch(path, /(?:\.test\.ts|\.as\.ts|\.wat|\.tgz)$|^tsconfig.*\.json$|^rust-toolchain\.toml$/, path);
  }
  writeFileSync(join(temporary, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
  run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', join(temporary, archive.filename)]);

  const imports = Object.keys(pkg.exports).map(path => path === '.' ? pkg.name : pkg.name + path.slice(1));
  const smoke = `import assert from 'node:assert/strict';
import { SharedList, SharedMap, resetOrderedMap, resetOrderedSet } from 'heaplark';
import { isSharedCollection, isHeapLarkCollection, isZerocopyCollection } from 'heaplark/redux';
import { connect, createSharedState } from 'heaplark/worker';
import { createState } from 'heaplark/state';
assert.equal(createState, createSharedState);
assert.equal(resetOrderedMap, resetOrderedSet);
if (typeof Bun !== 'undefined') {
  assert.equal(SharedMap.name, 'SharedMap');
  assert.equal(SharedList.name, 'SharedList');
  assert.equal(connect.name, 'connect');
  assert.equal(createState.name, 'createSharedState');
  assert.equal(resetOrderedSet.name, 'resetOrderedMap');
}
assert.equal(isSharedCollection, isHeapLarkCollection, isZerocopyCollection);
assert.equal(isSharedCollection.name, 'isSharedCollection');
assert.equal(Object.hasOwn(connect, 'prototype'), false);
assert.equal(Object.prototype.toString.call(connect), '[object AsyncFunction]');
${imports.map((name, index) => `import * as entry${index} from ${JSON.stringify(name)}; assert.ok(Object.keys(entry${index}).length > 0);`).join('\n')}
const before = new SharedList('number').pushMany([1, 2]);
const after = before.push(3);
assert.deepEqual(before.toArray(), [1, 2]);
assert.deepEqual(after.toArray(), [1, 2, 3]);
`;
  writeFileSync(join(temporary, 'smoke.mjs'), smoke);
  run(process.execPath, ['smoke.mjs']);
  run('bun', ['smoke.mjs']);

  // Reuse the real shared-memory worker proof through the installed package.
  const workerProof = readFileSync(join(root, 'proofs/node-worker.mjs'), 'utf8').replace("'../dist/shared.js'", "'heaplark'");
  writeFileSync(join(temporary, 'worker.mjs'), workerProof);
  run(process.execPath, ['worker.mjs']);

  writeFileSync(join(temporary, 'columnar.mjs'), `import assert from 'node:assert/strict';
import { Worker, workerData, parentPort } from 'node:worker_threads';
import { once } from 'node:events';
import { ColumnTable, openPublisher, openReader } from 'heaplark/columnar';
if (parentPort) {
  const reader = openReader(workerData), held = reader.snapshot;
  parentPort.once('message', next => parentPort.postMessage([reader.accept(next).row(0), held.row(0)]));
} else {
  const snapshot = ColumnTable.fromRows({ x: 'uint32' }, [{ x: 1 }]), publisher = openPublisher(snapshot);
  const worker = new Worker(new URL(import.meta.url), { workerData: publisher.initial() });
  try {
    const reply = once(worker, 'message');
    worker.postMessage(publisher.publish(snapshot.editMany([[0, { x: 2 }]])));
    assert.deepEqual(await reply, [[{ x: 2 }, { x: 1 }]]);
  } finally { await worker.terminate(); }
}`);
  run(process.execPath, ['columnar.mjs']);

  writeFileSync(join(temporary, 'records.mjs'), `import assert from 'node:assert/strict';
import { Worker, workerData, parentPort } from 'node:worker_threads';
import { once } from 'node:events';
import { RecordMap } from 'heaplark/records';
if (parentPort) {
  const held = RecordMap.fromWorkerData(workerData);
  parentPort.once('message', data => {
    assert.ok(data.layers.every(layer => layer instanceof SharedArrayBuffer));
    const next = RecordMap.fromWorkerData(data);
    parentPort.postMessage([held.get('1'), next.getView('1').get('n'), next.has('2'), next.size]);
  });
} else {
  const before = RecordMap.from({ n: 'uint32' }, Array.from({ length: 20 }, (_, n) => [String(n), { n }]));
  const worker = new Worker(new URL(import.meta.url), { workerData: before.toWorkerData() });
  try {
    const reply = once(worker, 'message');
    worker.postMessage(before.set('1', { n: 44 }).delete('2').toWorkerData());
    assert.deepEqual(await reply, [[{ n: 1 }, 44, false, 19]]);
  } finally { await worker.terminate(); }
}`);
  run(process.execPath, ['records.mjs']);

  const consumer = join(temporary, 'consumer.ts');
  writeFileSync(consumer, imports.map((name, index) => `import * as entry${index} from ${JSON.stringify(name)}; void entry${index};`).join('\n') + `
import { SharedList } from 'heaplark';
import { ColumnTable, openPublisher, openReader } from 'heaplark/columnar';
import { RecordMap } from 'heaplark/records';
const rows = RecordMap.from({ coords: ['float64'], child: { active: 'boolean' }, note: ['nullable', 'string'] },
  [['x', { coords: [1], child: { active: true }, note: null }]]);
const record = RecordMap.fromWorkerData(rows.toWorkerData()).getView('x');
const x: number | undefined = record?.get('coords').at(0);
const active: boolean | undefined = record?.get('child').get('active');
const note: string | null | undefined = rows.get('x')?.note;
// @ts-expect-error A view only exposes declared fields.
record?.get('other');
// @ts-expect-error Nested fields are checked.
rows.set('x', { coords: [], child: { active: 1 }, note: null });
// @ts-expect-error Array results are read-only.
rows.get('x')?.coords.push(3);
// @ts-expect-error Expected a string or null.
record?.equals('note', 2);
const list: SharedList<'number'> = new SharedList('number');
const value: number | undefined = list.get(0);
const table = ColumnTable.fromColumns({ id: 'uint32', live: 'boolean' }, { id: [1], live: Uint8Array.of(1) });
const reader = openReader(openPublisher(table).initial());
const live: boolean | undefined = reader.snapshot.get(0, 'live');
const id: number | undefined = table.row(0)?.id;
// @ts-expect-error Only declared columns can be read.
table.get(0, 'missing');
// @ts-expect-error Booleans are distinct from numeric cells.
table.editMany([[0, { live: 1 }]]);
// @ts-expect-error Numeric predicates require a numeric column.
table.aggregate([{ column: 'live', min: 0, max: 1 }], 'id');
`);
  const program = ts.createProgram([consumer], {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true, noEmit: true, skipLibCheck: false, types: [], lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
  });
  const diagnostics = ts.getPreEmitDiagnostics(program);
  assert.equal(diagnostics.length, 0, ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCanonicalFileName: file => file, getCurrentDirectory: () => temporary, getNewLine: () => '\n',
  }));
  if (process.env.CHECKED_PACKAGE_DIR) {
    const output = process.env.CHECKED_PACKAGE_DIR;
    mkdirSync(output, { recursive: true });
    copyFileSync(join(temporary, archive.filename), join(output, archive.filename));
    console.log(`Checked archive integrity: ${archive.integrity}`);
  }
  console.log(`Package ${archive.name}@${archive.version}: ${paths.size} files, ${archive.size} bytes. Node/Bun exports, immutable snapshots, Node worker sharing, and TypeScript consumer passed.`);
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
