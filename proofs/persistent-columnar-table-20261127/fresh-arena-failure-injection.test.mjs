import assert from 'node:assert/strict';
import test from 'node:test';
import { Arena } from '../../dist/shared.js';
import { compileSchema } from './schema-runtime.mjs';

test('failed dense generation never publishes partial columns or damages the previous root', () => {
  const allocated = [];
  let generation = 0;
  const table = compileSchema(
    { id: 'number', value: 'number' },
    id => String(id),
    {
      createArenas() {
        generation++;
        const pages = generation === 1 ? 64 : 16;
        const pair = {
          index: new Arena({ memory: new WebAssembly.Memory({ initial: pages, maximum: pages, shared: true }) }),
          list: new Arena({ memory: new WebAssembly.Memory({ initial: pages, maximum: pages, shared: true }) })
        };
        allocated.push(pair);
        return pair;
      }
    }
  );

  const previous = table.buildDenseColumns(1, {
    id: { values: Float64Array.of(7) },
    value: { values: Float64Array.of(42) }
  });
  assert.deepEqual(table.get(previous, 7), { id: 7, value: 42 });

  const n = 100_000;
  const source = {
    id: { values: Float64Array.from({ length: n }, (_, i) => i) },
    value: { values: Float64Array.from({ length: n }, (_, i) => i * 2) }
  };
  let publishCalls = 0;
  const session = { set() { publishCalls++; } };
  const publish = () => {
    const candidate = table.buildDenseColumns(n, source);
    session.set(candidate);
    return candidate;
  };

  assert.throws(publish, error => error instanceof Error, 'bounded arena exhaustion must throw');
  assert.equal(publishCalls, 0, 'a partially built generation must never reach publication');
  assert.equal(generation, 2);
  assert(allocated[1].list.used > 65_536, 'failure must occur after the bounded list arena has allocated');
  assert.deepEqual(table.get(previous, 7), { id: 7, value: 42 }, 'previously published root remains readable');
});
