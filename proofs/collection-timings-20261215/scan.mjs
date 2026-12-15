// Contrast a fresh reader with subsequent scans. Consume keys AND values.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const roots = process.argv.slice(2);
assert.equal(roots.length, 2, 'Pass the two built checkouts, baseline first');
const n = 10000, warmups = 8, samples = 21;
const libs = await Promise.all(roots.map(root => import(pathToFileURL(resolve(root, 'dist/shared.js')))));
const bundles = roots.map(root => {
  const dist = resolve(root, 'dist'), hash = createHash('sha256');
  for (const name of readdirSync(dist).filter(file => file.endsWith('.js')).sort()) {
    hash.update(name + '\0').update(readFileSync(resolve(dist, name))).update('\0');
  }
  return hash.digest('hex');
});
const input = Array.from({ length: n }, (_, i) => ['k' + String(n - i).padStart(5, '0'), 'v' + i]);
const rows = [];
for (const name of ['SharedOrderedMap', 'SharedSortedMap']) {
  const ordered = name === 'SharedOrderedMap';
  const snapshots = libs.map(lib => {
    let map = new lib[name]('string');
    for (const [key, value] of input) map = map.set(key, value);
    return lib.getWorkerData({ map }, { copy: false });
  });
  const expected = ordered ? input.flat() : input.map(([k]) => k).sort();
  const times = Array.from({ length: 2 }, () => Array.from({ length: 4 }, () => []));
  for (let r = -warmups; r < samples; r++) for (let j = 0; j < 2; j++) {
    const index = (r + j) & 1;
    const { map } = await libs[index].initWorker(snapshots[index]);
    for (const pass of times[index]) {
      const result = [];
      const start = performance.now();
      if (ordered) map.forEach((v, k) => result.push(k, v));
      else for (const key of map.keys()) result.push(key);
      const duration = performance.now() - start;
      assert.deepEqual(result, expected);
      if (r >= 0) pass.push(duration);
    }
  }
  rows.push({ name, times });
}
console.log(JSON.stringify({ runtime: process.versions.bun ?? process.version, bundles, n, warmups, samples, rows }));
