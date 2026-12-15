// Run without arguments to read the archive, or pass a new recording directory.
// Only the rows above the historical measurements in docs/benchmarks.md use this run.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

const folder = process.argv[2];
const archived = !folder && JSON.parse(gunzipSync(readFileSync(new URL('samples.json.gz', import.meta.url))));
const data = file => archived ? archived[file] : JSON.parse(readFileSync(join(folder, file)));
const median = values => {
  assert(values.every(v => Number.isFinite(v) && v > 0));
  return [...values].sort((a, b) => a - b)[values.length >> 1];
};
const format = v => v === undefined ? '—' : v.toFixed(v < 0.01 ? 6 : 4);
const header = '\n| Workload | Before | Shared | Before / Shared | Immutable.js | Native |\n|---|---:|---:|---:|---:|---:|';
function print(name, before, shared, immutable, native) {
  console.log('| ' + [name, format(before), format(shared), (before / shared).toFixed(2) + '×', format(immutable), format(native)].join(' | ') + ' |');
}
function timing(rows, variant) {
  const selected = rows.filter(r => (r.variant ?? r.kind) === variant);
  if (!selected.length && variant === 'immutable') return;
  assert.deepEqual(selected.map(r => r.round), [1, 2, 3]);
  for (const r of selected) assert.equal(r.samplesMs.length, 15);
  return median(selected.flatMap(r => r.samplesMs));
}
const source = data('after/run1.json');
if (folder) {
  const hash = createHash('sha256');
  for (const file of source.engineFiles) hash.update(file + '\0').update(readFileSync(new URL('../../' + file, import.meta.url))).update('\0');
  assert.equal(hash.digest('hex'), source.engineSHA256);
}
for (const [suite, title, count] of [
  ['run', 'Initialized collections', 36], ['first', 'Builds including arena creation', 10],
  ['hot', 'Cold reads, large maps and mixed access', 4],
]) {
  const results = ['before', 'after'].map(label => {
    const groups = new Map();
    for (const round of [1, 2, 3]) {
      const report = data(label + '/' + suite + round + '.json');
      assert.equal(report.round, round);
      assert.equal(report.warmups, 10);
      if (suite !== 'hot') {
        assert.equal(report.engineSHA256, data(label + '/run1.json').engineSHA256);
        assert.equal(report.wasmSHA256, source.wasmSHA256);
        assert.equal(report.benchmarkSHA256, source.benchmarkSHA256);
        assert.equal(report.includeArenaSetup, suite === 'first');
        assert.deepEqual(report.runtime, source.runtime);
      }
      for (const row of report.rows) {
        const name = row.name ?? row.group + '.' + row.operation;
        if (!groups.has(name)) groups.set(name, []);
        groups.get(name).push({ ...row, round });
      }
    }
    assert.equal(groups.size, count);
    return groups;
  });
  console.log('### ' + title + '\n' + header);
  for (const [name, rows] of results[1]) {
    print(name, timing(results[0].get(name), 'shared'), timing(rows, 'shared'), timing(rows, 'immutable'), timing(rows, 'native'));
  }
  console.log();
}

const records = data('map-set.json').records;
assert.equal(records.length, 120);
console.log('### Scalar writes on shuffled keys\n' + header);
for (const name of new Set(records.map(r => r.scenario))) {
  const rows = records.filter(r => r.scenario === name);
  for (const current of rows.filter(r => r.variant === 'shared')) {
    const base = rows.find(r => r.variant === 'baseline' && r.round === current.round);
    assert.equal(current.payloadSHA256, base.payloadSHA256);
    assert.deepEqual(current.allocatedBytes, base.allocatedBytes);
  }
  print(name, ...['baseline', 'shared', 'immutable', 'native'].map(v => timing(rows, v)));
}

console.log('\n## Portable build controls\n' + header);
const portable = data('cross.json').rows;
assert.equal(portable.length, 240);
for (const runtime of ['bun', 'node']) for (const name of new Set(portable.map(r => r.name))) {
  const rows = portable.filter(r => r.runtimeName === runtime && r.name === name);
  assert(rows.every(r => r.outputChecked && (r.kind !== 'shared' || r.independentReaderChecked)));
  print(runtime + ' ' + name, ...['before', 'shared', 'immutable', 'native'].map(v => timing(rows, v)));
}

console.log('\n## Consecutive scans\n\n| Runtime and operation | Version | First | Second | Third | Fourth |\n|---|---|---:|---:|---:|---:|');
for (const runtime of ['bun', 'node']) {
  const { rows, samples } = data('scan-' + runtime + '.json');
  for (const { name, times } of rows) for (const [i, passes] of times.entries()) {
    assert(passes.length === 4 && passes.every(a => a.length === samples));
    console.log('| ' + [runtime + ' ' + name, i ? 'Shared' : 'Before', ...passes.map(a => format(median(a)))].join(' | ') + ' |');
  }
}

console.log('\n## Paired sequence builds\n\n| Workload | Runtime | Before | Shared | Median paired ratio |\n|---|---|---:|---:|---:|');
for (const runtime of ['bun', 'node']) {
  const rounds = ['', '-2', '-3'].map(suffix => data('sequence-' + runtime + suffix + '.json'));
  for (const { name, method } of rounds[0].rows) {
    const [before, after] = [0, 1].map(side => rounds.flatMap(({ rows, samples }, round) => {
      // The second process loaded the candidate first.
      const times = rows.find(r => r.name === name).times[side ^ (round & 1)];
      assert.equal(times.length, samples);
      return times;
    }));
    const ratio = median(before.map((x, i) => x / after[i]));
    console.log('| ' + [name + '.' + method, runtime, format(median(before)), format(median(after)), ratio.toFixed(2) + '×'].join(' | ') + ' |');
  }
}
