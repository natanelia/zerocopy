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

export async function sampleProcessTree({rootPid = process.pid, processTable, readPss}) {
  const tree = collectProcessTree(rootPid, parseProcessTable(processTable));
  if (!tree.complete) return {...tree, missing: 1, pssKiB: null};
  const values = await Promise.all(tree.pids.map(async pid => {
    try {
      const value = await readPss(pid);
      return Number.isFinite(value) && value >= 0 ? value : null;
    } catch {
      return null;
    }
  }));
  const missing = values.filter(value => value === null).length;
  return {
    ...tree,
    missing,
    pssKiB: missing === 0 ? values.reduce((sum, value) => sum + value, 0) : null,
  };
}

function readPssKiB(pid) {
  return readFile('/proc/' + pid + '/smaps_rollup', 'utf8').then(content => {
    const match = /^Pss:\s+(\d+) kB$/m.exec(content);
    if (!match) throw new Error('PSS unavailable for pid ' + pid);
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
        processes: result.pids.length,
        missing: result.missing,
        pssKiB: result.pssKiB,
        missingRoot: result.missingRoot,
      });
    } catch (error) {
      samples.push({elapsedMs, wallStartMs, wallEndMs: Date.now(), processes: 0, missing: null, pssKiB: null, error: String(error)});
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
    return {
      intervalMs: interval,
      rootPid: process.pid,
      includesRoot: complete.length > 0,
      completeSamples: complete.length,
      incompleteSamples: samples.length - complete.length,
      peakSampledProcessTreePssKiB: complete.length ? Math.max(...complete.map(sample => sample.pssKiB)) : null,
      samples,
    };
  };
}
