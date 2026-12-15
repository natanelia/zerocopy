import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

const site = new URL('../_site/', import.meta.url);
const metadata = JSON.parse(readFileSync(new URL('build.json', site)));
const sha256 = file => createHash('sha256').update(readFileSync(file)).digest('hex');

test('benchmark build identifies every copied library chunk and workload', () => {
  assert.match(metadata.sourceCommit, /^[a-f0-9]{40}$/);
  assert.equal(metadata.librarySHA256, metadata.libraryFilesSHA256['shared.js']);
  assert.deepEqual(Object.keys(metadata.libraryFilesSHA256).sort(), readdirSync(new URL('library/', site)).filter(name => name.endsWith('.js')).sort());
  for (const [name, expected] of Object.entries(metadata.libraryFilesSHA256)) {
    assert.equal(sha256(new URL(`library/${name}`, site)), expected, name);
    assert.equal(sha256(new URL(`investigation-benchmark/library/${name}`, site)), expected, `scoped ${name}`);
  }
  for (const name of ['catalog-core.mjs', 'catalog-read-workloads.mjs', 'catalog-read-reference.mjs', 'read-benchmark-reader.mjs', 'read-benchmark-owner.mjs', 'catalog-benchmark-results.mjs']) {
    assert.match(metadata.benchmarkFilesSHA256[name], /^[a-f0-9]{64}$/);
  }
  for (const [name, expected] of Object.entries(metadata.benchmarkFilesSHA256)) {
    assert.equal(sha256(new URL(`investigation-benchmark/assets/${name}`, site)), expected, name);
  }
  for (const [name, expected] of Object.entries(metadata.vendorFilesSHA256)) {
    assert.equal(sha256(new URL(`investigation-benchmark/vendor/${name}`, site)), expected, name);
  }
  assert.match(metadata.buildEnvironment.node, /^v\d+\./);
  assert.equal(metadata.buildEnvironment.rustToolchain, /channel\s*=\s*"([^"]+)"/.exec(readFileSync(new URL('../../rust-toolchain.toml', import.meta.url), 'utf8'))[1]);
  assert.ok(Object.keys(metadata.wasmFilesSHA256).includes('persistent-core.wasm'));
});

test('catalog workers link verified modules once and release all URLs, including on failure', async t => {
  const { createWorkerModules } = await import('../assets/catalog-worker-modules.mjs');
  const { resolveObjectURL } = await import('node:buffer');
  const revoke = t.mock.method(URL, 'revokeObjectURL');
  const sources = new Map();
  for (const [path] of metadata.workerModules) {
    const [directory, name] = path.split('/');
    const hashes = { assets: metadata.benchmarkFilesSHA256, library: metadata.libraryFilesSHA256, vendor: metadata.vendorFilesSHA256 };
    const url = new URL('investigation-benchmark/' + path, site);
    assert.equal(sha256(url), hashes[directory][name]);
    sources.set(path, readFileSync(url));
  }
  for (const path of ['assets/read-benchmark-reader.mjs', 'assets/feature-reader.mjs', 'library/shared.js',
    'library/records.js', 'vendor/immutable.mjs', 'vendor/immer.mjs']) assert.ok(sources.has(path), path);
  const workers = createWorkerModules(metadata.workerModules, sources);
  for (const url of [workers.reads, workers.legacy]) {
    const body = await resolveObjectURL(url.href).text();
    assert.match(body, /new URL\(['"]blob:/);
    assert.doesNotMatch(body, /from ['"]\.\//);
  }
  workers.close(); workers.close();
  assert.equal(revoke.mock.callCount(), sources.size);
  for (const call of revoke.mock.calls) assert.equal(resolveObjectURL(call.arguments[0]), undefined);

  const broken = structuredClone(metadata.workerModules);
  broken.at(-1)[1][0][0]++;
  assert.throws(() => createWorkerModules(broken, sources), /mismatch/);
  assert.equal(revoke.mock.callCount(), sources.size * 2 - 1);
  sources.delete('library/records.js');
  assert.throws(() => createWorkerModules(metadata.workerModules, sources), /Unverified/);
});
