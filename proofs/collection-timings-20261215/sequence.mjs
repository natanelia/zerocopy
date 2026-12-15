// Paired same-process control for the most variable initialized build rows.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const roots = process.argv.slice(2);
assert.equal(roots.length, 2);
const libs = await Promise.all(roots.map(root => import(pathToFileURL(resolve(root, 'dist/shared.js')))));
const n = 10000, warmups = 20, samples = 45, rows = [];
const expected = Array.from({ length: n }, (_, i) => i);
for (const [name, reset, method] of [
  ['SharedList', 'resetSharedList', 'push'],
  ['SharedStack', 'resetStack', 'push'],
  ['SharedQueue', 'resetQueue', 'enqueue'],
  ['SharedLinkedList', 'resetLinkedList', 'append'],
  ['SharedDoublyLinkedList', 'resetDoublyLinkedList', 'append'],
]) {
  const times = [[], []];
  for (let r = -warmups; r < samples; r++) for (let j = 0; j < 2; j++) {
    const index = (r + j) & 1, lib = libs[index];
    lib[reset]();
    const empty = new lib[name]('number');
    let x = empty;
    const start = performance.now();
    for (let i = 0; i < n; i++) x = x[method](i);
    const elapsed = performance.now() - start;
    if (r >= 0) times[index].push(elapsed);
    assert.equal(empty.size, 0);
    assert.equal(x.size, n);
    if (name === 'SharedStack' || name === 'SharedQueue') {
      const stack = name === 'SharedStack';
      for (let i = 0; i < n; i++) {
        assert.equal(x.peek(), stack ? n - 1 - i : i);
        x = stack ? x.pop() : x.dequeue();
      }
      assert.equal(x.size, 0);
    } else assert.deepEqual(x.toArray(), expected);
  }
  rows.push({ name, method, times });
}
console.log(JSON.stringify({ runtime: process.versions.bun ?? process.version, n, warmups, samples, rows }));
