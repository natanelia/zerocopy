import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const [outputPath = 'paged-rollover-results.json', readerArg = '4', revisionArg = '500', editArg = '100'] = process.argv.slice(2);
const readerCount = Number(readerArg);
const revisionCount = Number(revisionArg);
const editsPerRevision = Number(editArg);
const pairs = 6;
const trialPath = resolve('proofs/paged-generation-rollover-20261203/trial.mjs');
const sourcePaths = [
  'proofs/persistent-columnar-table-20261127/table-paged-runs.mjs',
  'proofs/paged-generation-rollover-20261203/rollover-worker.mjs',
  'proofs/paged-generation-rollover-20261203/trial.mjs',
  'proofs/paged-generation-rollover-20261203/bench.mjs',
];

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}
function percentile(values, q) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)] : null;
}
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
function stats(values) {
  const finite = values.filter(Number.isFinite);
  return {
    count: finite.length,
    median: median(finite),
    p95NearestRank: percentile(finite, 0.95),
    min: finite.length ? Math.min(...finite) : null,
    max: finite.length ? Math.max(...finite) : null,
  };
}

const fixtureBytes = readFileSync('road-input/roads-100000.json');
const fixtureSha256 = createHash('sha256').update(fixtureBytes).digest('hex');
const report = {
  version: 1,
  base: '84ad23a76ee197f45cbc7316017f28b5bbe93d6c',
  pagedTableProofBase: 'f49c76696f7ee43e53b31968df2028d0fe5022c3',
  runtime: {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
  },
  fixture: {
    name: '2025 TIGER/Line Los Angeles County road centerlines',
    rows: 100000,
    sha256: fixtureSha256,
  },
  workload: {
    readers: readerCount,
    revisions: revisionCount,
    editsPerRevision,
    fields: ['left', 'right', 'kind', 'active'],
    retention: 'owner and workers keep only the current root; an owner-held initial root is checked then released before the final memory sample',
    publication: 'one root/used publication per revision, acknowledged by every reader before the next revision',
    compaction: 'full rebuild from the already parsed JS row records into a fresh WebAssembly.Memory; no JSON encode/decode',
    memory: 'PSS/RSS from /proc/self/smaps_rollup in the trial process; Node worker threads are in the same process',
  },
  sourceSha256: Object.fromEntries(sourcePaths.map(path => [path, sha256(path)])),
  pairs,
  trials: [],
};

function runTrial(arm, round, warmup) {
  const child = spawnSync(process.execPath, [
    '--expose-gc',
    trialPath,
    arm,
    String(readerCount),
    String(revisionCount),
    String(editsPerRevision),
  ], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (child.error) throw child.error;
  if (child.status !== 0) {
    throw new Error('trial failed: ' + arm + ' round ' + round + '\n' + (child.stderr || child.stdout));
  }
  const result = JSON.parse(child.stdout.trim());
  report.trials.push({ round, arm, warmup, result });
  writeFileSync(outputPath, JSON.stringify(report, null, 2));
}

for (const arm of ['control', 'rollover']) runTrial(arm, -1, true);
for (let round = 0; round < pairs; round++) {
  const order = round % 2 === 0 ? ['control', 'rollover'] : ['rollover', 'control'];
  for (const arm of order) runTrial(arm, round, false);
}

const measured = report.trials.filter(trial => !trial.warmup);
const control = measured.filter(trial => trial.arm === 'control');
const rollover = measured.filter(trial => trial.arm === 'rollover');
assert.equal(control.length, pairs);
assert.equal(rollover.length, pairs);

const metricKeys = [
  'churnMs',
  'ownerMutationP95Ms',
  'groupWallP95Ms',
  'readerRoundTripP95Ms',
  'finalUsefulQueryMs',
  'finalArenaAllocatedBytes',
  'finalArenaCapacityBytes',
  'finalRootReachableBytes',
  'finalUnreachableUsedPrefixBytes',
  'finalPssKiB',
  'peakSampledPssKiB',
  'finalRssKiB',
  'peakSampledRssKiB',
];
function metric(result, key) {
  if (key === 'finalArenaAllocatedBytes') return result.arena.final.allocatedBytes;
  if (key === 'finalArenaCapacityBytes') return result.arena.final.capacityBytes;
  if (key === 'finalRootReachableBytes') return result.arena.final.rootReachableBytes;
  if (key === 'finalUnreachableUsedPrefixBytes') return result.arena.final.unreachableUsedPrefixBytes;
  if (key === 'finalPssKiB') return result.memory.final.pssKiB;
  if (key === 'finalRssKiB') return result.memory.final.rssKiB;
  if (key === 'peakSampledPssKiB') return result.memory.peakSampledPssKiB;
  if (key === 'peakSampledRssKiB') return result.memory.peakSampledRssKiB;
  return result.timings[key];
}
const paired = [];
for (let round = 0; round < pairs; round++) {
  const c = control.find(trial => trial.round === round).result;
  const r = rollover.find(trial => trial.round === round).result;
  const ratios = {};
  for (const key of metricKeys) {
    const before = metric(c, key);
    const after = metric(r, key);
    ratios[key] = Number.isFinite(before) && before > 0 && Number.isFinite(after) ? after / before : null;
  }
  paired.push({ round, rolloverOverControl: ratios });
}
const pairedSummary = {};
for (const key of metricKeys) {
  const ratios = paired.map(pair => pair.rolloverOverControl[key]).filter(Number.isFinite);
  pairedSummary[key] = {
    ...stats(ratios),
    wins: ratios.filter(value => value < 1).length,
  };
}

function summarizeArm(trials) {
  const summary = {};
  for (const key of metricKeys) summary[key] = stats(trials.map(trial => metric(trial.result, key)));
  summary.compactionMs = stats(trials.map(trial => trial.result.timings.compactionMs));
  summary.generationHandoffMs = stats(trials.map(trial => trial.result.timings.generationHandoffMs));
  summary.afterChurnArenaCapacityBytes = stats(trials.map(trial => trial.result.arena.afterChurn.capacityBytes));
  summary.afterChurnArenaAllocatedBytes = stats(trials.map(trial => trial.result.arena.afterChurn.allocatedBytes));
  summary.overlapPssKiB = stats(trials.map(trial => trial.result.memory.oldNewOverlap && trial.result.memory.oldNewOverlap.pssKiB));
  summary.afterOldGenerationReleasePssKiB = stats(trials.map(trial => trial.result.memory.afterOldGenerationRelease && trial.result.memory.afterOldGenerationRelease.pssKiB));
  return summary;
}

report.summary = {
  control: summarizeArm(control),
  rollover: summarizeArm(rollover),
  pairedRolloverOverControl: pairedSummary,
  paired,
};
writeFileSync(outputPath, JSON.stringify(report, null, 2));
process.stdout.write(JSON.stringify({
  readerCount,
  pairs,
  summary: report.summary,
  output: outputPath,
}) + '\n');
