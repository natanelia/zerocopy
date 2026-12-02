import test from 'node:test';
import assert from 'node:assert/strict';
import {compileSnapshotBoundary} from './schema-snapshot-boundary.mjs';

const shadowDefinition = {
  id: 'string',
  toString: 'string',
  hasOwnProperty: 'boolean',
  valueOf: 'number',
  xy: 'number[]?',
};
const shadowBefore = {
  id: 'r',
  toString: 'original',
  hasOwnProperty: true,
  valueOf: 1,
  xy: [0, 2],
};
const shadowAfter = {
  id: 'r',
  toString: 'updated',
  hasOwnProperty: false,
  valueOf: 0,
  xy: [0, 3, 4],
};

test('direct row capture preserves field order and ordinary materialized objects', () => {
  for (const directCapture of [false, true]) {
    const table = compileSnapshotBoundary(shadowDefinition, {
      packedFlags: true,
      denseBuild: true,
      capturedValidation: true,
      directCapture,
    });
    const old = table.build([shadowBefore]);
    const next = table.edit(old, {
      remove: [],
      upsert: [['r', shadowAfter]],
    });
    const value = table.get(next, 'r');

    assert.deepEqual(value, shadowAfter);
    assert.deepEqual(Object.keys(value), Object.keys(shadowDefinition));
    assert.equal(Object.getPrototypeOf(value), Object.prototype);
    assert.equal(value.toString, 'updated');
    assert.equal(value.hasOwnProperty, false);
    assert.equal(value.valueOf, 0);
    assert.deepEqual(table.get(old, 'r'), shadowBefore);
  }
});

test('direct row capture keeps descriptor, array ownership and failure semantics', () => {
  const definition = {
    id: 'string',
    name: 'string?',
    xy: 'number[]?',
    active: 'boolean',
    n: 'number',
  };
  const original = {id: '道路', name: '🛣️', xy: [0, 2], active: true, n: 1};

  for (const directCapture of [false, true]) {
    const table = compileSnapshotBoundary(definition, {
      packedFlags: true,
      denseBuild: true,
      capturedValidation: true,
      directCapture,
    });
    const old = table.build([original]);
    const badAccessor = Object.defineProperty({...original}, 'n', {
      enumerable: true,
      get() { throw Error('getter invoked'); },
    });
    const badArray = Object.defineProperty([1, 2], 0, {
      get() { throw Error('getter invoked'); },
    });
    const invalid = [
      {...original, n: NaN},
      {...original, active: 1},
      {...original, name: '\uD800'},
      {...original, xy: new Array(2)},
      {...original, xy: badArray},
      {...original, xy: new Float64Array([1, 2])},
      badAccessor,
      {...original, extra: true},
    ];

    for (const row of invalid) {
      assert.throws(() => table.edit(old, {
        remove: [],
        upsert: [[original.id, row]],
      }), TypeError);
    }
    assert.deepEqual(table.get(old, original.id), original);

    const source = [-0, 3, 4];
    Object.defineProperty(source, Symbol.iterator, {
      value() { throw Error('iterator invoked'); },
    });
    const next = table.edit(old, {
      remove: [],
      upsert: [[original.id, {...original, xy: source}]],
    });
    source[1] = 900;
    assert.deepEqual(table.get(next, original.id), {...original, xy: [0, 3, 4]});
    assert.deepEqual(table.get(old, original.id), original);

    let mutated = false;
    const target = {...original, n: 2};
    const reentrant = new Proxy(target, {
      getOwnPropertyDescriptor(object, key) {
        if (key === 'id' && !mutated) {
          mutated = true;
          Object.defineProperty(object, 'n', {
            value: 7,
            writable: true,
            enumerable: true,
            configurable: true,
          });
        }
        return Reflect.getOwnPropertyDescriptor(object, key);
      },
    });
    const reentrantNext = table.edit(old, {
      remove: [],
      upsert: [[original.id, reentrant]],
    });
    assert.equal(table.get(reentrantNext, original.id).n, 7);
  }
});
