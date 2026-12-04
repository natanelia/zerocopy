import test from 'node:test';
import assert from 'node:assert/strict';
import {collectProcessTree, parseProcessTable, sampleProcessTree, startTreeSampler} from './process-tree-memory.mjs';

const table = [
  '100 1 node',
  '110 100 chrome',
  '111 110 renderer',
  '112 100 ps',
  '120 1 unrelated',
].join('\n');

test('includes the owner and every descendant, but excludes the ps sampler', async () => {
  const processes = parseProcessTable(table);
  const tree = collectProcessTree(100, processes);
  assert.deepEqual(tree, {pids: [100, 110, 111], complete: true, missingRoot: false});
  const read = new Map([[100, 10], [110, 20], [111, 30]]);
  const result = await sampleProcessTree({
    rootPid: 100,
    processTable: table,
    readPss: async pid => {
      if (!read.has(pid)) throw new Error('unexpected pid ' + pid);
      return read.get(pid);
    },
  });
  assert.deepEqual(result.pids, [100, 110, 111]);
  assert.equal(result.pssKiB, 60);
  assert.equal(result.missing, 0);
});

test('classifies exited and inaccessible processes without imputing zero', async () => {
  const result = await sampleProcessTree({
    rootPid: 100,
    processTable: table,
    readPss: async pid => {
      if (pid === 110 || pid === 111) {
        const error = new Error('process exited');
        error.code = pid === 110 ? 'ESRCH' : 'ENOENT';
        throw error;
      }
      if (pid === 100) {
        const error = new Error('permission denied');
        error.code = 'EACCES';
        throw error;
      }
      return 10;
    },
  });
  assert.equal(result.missing, 3);
  assert.equal(result.pssKiB, null);
  assert.deepEqual(result.failures, [
    {pid: 100, category: 'inaccessible', code: 'EACCES'},
    {pid: 110, category: 'process-exited-or-missing', code: 'ESRCH'},
    {pid: 111, category: 'process-exited-or-missing', code: 'ENOENT'},
  ]);
});

test('missing owner makes the sample incomplete instead of measuring descendants only', async () => {
  const result = await sampleProcessTree({
    rootPid: 999,
    processTable: table,
    readPss: async () => 1,
  });
  assert.equal(result.missingRoot, true);
  assert.equal(result.pssKiB, null);
  assert.deepEqual(result.failures, [{pid: 999, category: 'owner-not-in-process-table', code: null}]);
});

test('handles cycles and duplicate parent references without double counting', () => {
  const processes = new Map([
    [1, {pid: 1, ppid: 3}],
    [2, {pid: 2, ppid: 1}],
    [3, {pid: 3, ppid: 2}],
  ]);
  const tree = collectProcessTree(1, processes);
  assert.deepEqual(tree.pids, [1, 2, 3]);
});

test('Linux sampler records bounded failure categories and sample duration', async t => {
  if (process.platform !== 'linux') {
    t.skip('the proof sampler intentionally targets Linux /proc');
    return;
  }
  const stop = startTreeSampler(20);
  await new Promise(resolve => setTimeout(resolve, 80));
  const report = await stop();
  assert.equal(report.rootPid, process.pid);
  assert.equal(report.includesRoot, true);
  assert.ok(report.sampleCount > 0);
  assert.equal(report.completeSamples + report.incompleteSamples, report.sampleCount);
  assert.ok(report.completeness > 0);
  assert.ok(Number.isFinite(report.sampleDurationMs.max));
  assert.ok(report.samples.every(sample => sample.pssKiB !== null || sample.failures.length > 0));
});
