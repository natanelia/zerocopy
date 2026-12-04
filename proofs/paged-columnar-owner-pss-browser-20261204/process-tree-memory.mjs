import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile} from 'node:fs/promises';

const exec = promisify(execFile);

export function parseProcessTable(output) {
  const processes = new Map();
  for (const line of output.split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/.exec(line);
    if (!match) continue;
    const pid = Number(match[1]);
    const ppid = Number(match[2]);
    const command = match[3];
    if (Number.isSafeInteger(pid) && pid > 0 && Number.isSafeInteger(ppid) && ppid >= 0 && command !== 'ps') {
      processes.set(pid, {pid, ppid});
    }
  }
  return processes;
}

export function collectProcessTree(rootPid, processes) {
  if (!processes.has(rootPid)) return {pids: [], complete: false, missingRoot: true};
  const children = new Map();
  for (const {pid, ppid} of processes.values()) {
    const list = children.get(ppid) ?? [];
    list.push(pid);
    children.set(ppid, list);
  }
  const pids = [];
  const seen = new Set([rootPid]);
  const stack = [rootPid];
  while (stack.length) {
    const parent = stack.pop();
    for (const child of children.get(parent) ?? []) {
      if (seen.has(child)) continue;
      seen.add(child);
      pids.push(child);
      stack.push(child);
    }
  }
  return {pids: [rootPid, ...pids], complete: true, missingRoot: false};
}

function failureCategory(error) {
  if (error?.code === 'ENOENT' || error?.code === 'ESRCH') return 'process-exited-or-missing';
  if (error?.code === 'EACCES' || error?.code === 'EPERM') return 'inaccessible';
  if (error?.code === 'ERR_INVALID_ARG_TYPE') return 'invalid-read';
  if (error?.code === 'PSS_PARSE_ERROR') return 'pss-parse-error';
  return 'read-error';
}

function failureCode(error) {
  return typeof error?.code === 'string' && /^[A-Z0-9_]{1,32}$/.test(error.code)
    ? error.code
    : null;
}

export async function sampleProcessTree({rootPid = process.pid, processTable, readPss}) {
  const tree = collectProcessTree(rootPid, parseProcessTable(processTable));
  if (!tree.complete) {
    return {...tree, missing: 1, failures: [{pid: rootPid, category: 'owner-not-in-process-table', code: null}], pssKiB: null};
  }
  const values = await Promise.all(tree.pids.map(async pid => {
    try {
      const value = await readPss(pid);
      return Number.isFinite(value) && value >= 0
        ? {pid, value}
        : {pid, category: 'invalid-pss-value', code: null};
    } catch (error) {
      return {pid, category: failureCategory(error), code: failureCode(error)};
    }
  }));
  const failures = values.filter(value => value.category).map(({pid, category, code}) => ({pid, category, code}));
  return {
    ...tree,
    missing: failures.length,
    failures,
    pssKiB: failures.length === 0 ? values.reduce((sum, value) => sum + value.value, 0) : null,
  };
}

function readPssKiB(pid) {
  return readFile('/proc/' + pid + '/smaps_rollup', 'utf8').then(content => {
    const match = /^Pss:\s+(\d+) kB$/m.exec(content);
    if (!match) {
      const error = new Error('PSS field unavailable');
      error.code = 'PSS_PARSE_ERROR';
      throw error;
    }
    return Number(match[1]);
  });
}

export function startTreeSampler(interval = 100) {
  if (!Number.isSafeInteger(interval) || interval < 10) throw new RangeError('interval must be an integer >= 10ms');
  const start = performance.now();
  const samples = [];
  let stopped = false;
  let timer;
  let pending;

  async function sample() {
    const elapsedMs = performance.now() - start;
    const wallStartMs = Date.now();
    const sampleStart = performance.now();
    try {
      const {stdout} = await exec('ps', ['-eo', 'pid=,ppid=,comm=']);
      const result = await sampleProcessTree({
        rootPid: process.pid,
        processTable: stdout,
        readPss: readPssKiB,
      });
      samples.push({
        elapsedMs,
        wallStartMs,
        wallEndMs: Date.now(),
        durationMs: performance.now() - sampleStart,
        processes: result.pids.length,
        missing: result.missing,
        failures: result.failures,
        pssKiB: result.pssKiB,
        missingRoot: result.missingRoot,
        rootObserved: !result.missingRoot,
      });
    } catch (error) {
      samples.push({
        elapsedMs,
        wallStartMs,
        wallEndMs: Date.now(),
        durationMs: performance.now() - sampleStart,
        processes: 0,
        missing: null,
        failures: [{category: 'process-table-error', code: failureCode(error)}],
        pssKiB: null,
        error: String(error),
      });
    }
  }

  function tick() {
    pending = sample().finally(() => {
      if (!stopped) timer = setTimeout(tick, interval);
    });
  }
  tick();

  return async () => {
    stopped = true;
    clearTimeout(timer);
    await pending;
    const complete = samples.filter(sample => sample.pssKiB !== null);
    const incompleteByReason = {};
    const durations = samples.map(sample => sample.durationMs).sort((a, b) => a - b);
    const middle = Math.floor(durations.length / 2);
    const medianDuration = durations.length === 0 ? null : durations.length % 2
      ? durations[middle]
      : (durations[middle - 1] + durations[middle]) / 2;
    for (const sample of samples) {
      for (const failure of sample.failures ?? []) {
        incompleteByReason[failure.category] = (incompleteByReason[failure.category] ?? 0) + 1;
      }
    }
    return {
      intervalMs: interval,
      rootPid: process.pid,
      includesRoot: samples.some(sample => sample.rootObserved),
      sampleCount: samples.length,
      completeSamples: complete.length,
      incompleteSamples: samples.length - complete.length,
      completeness: samples.length ? complete.length / samples.length : 0,
      incompleteByReason,
      sampleDurationMs: {
        median: medianDuration,
        max: samples.length ? Math.max(...samples.map(sample => sample.durationMs)) : null,
      },
      peakSampledProcessTreePssKiB: complete.length ? Math.max(...complete.map(sample => sample.pssKiB)) : null,
      samples,
    };
  };
}
