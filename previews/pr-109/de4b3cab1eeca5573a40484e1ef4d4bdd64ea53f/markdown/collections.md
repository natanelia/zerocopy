# Collection API

[Documentation](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/) · [Worker sharing](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/transport/) · [Memory](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/memory/)

Import collections from `zerocopy`. Import optional adapters from `zerocopy/redux` or `zerocopy/tanstack`.

For records with a declared shape, see [RecordMap in the source build](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/records/). It has its own worker transport and typed field views.

## Updates and values

Updates return a collection rather than editing the receiver. Keep the result of `set`, `add`, `push`, `pop`, `enqueue`, `dequeue`, and removal methods. `pop()` and `dequeue()` return the remaining collection, not the removed value. Read that value first when needed: use `peek()` for stacks and queues, or `get(list.size - 1)` for a list.

Handles are frozen. Earlier versions remain readable. An update can reuse a handle, but equal content does not guarantee the same handle. Do not use wrapper identity as a general value-equality test.

Map keys are strings. Set values are strings or numbers. Other collections take a value-type string:

| Type | Stored value |
| --- | --- |
| `'string'` | UTF-8 text |
| `'number'` | JavaScript number |
| `'boolean'` | Boolean |
| `'object'` | JSON data; `get()` decodes deeply frozen values, while supported `getView()` reads stay on the stored bytes |
| `json<T>()` | The object codec with TypeScript-checked fields and deeply read-only reads |
| `'SharedMap<number>'`, for example | A nested shared collection snapshot |

The `'object'` codec is not an arbitrary-object serializer. Functions, prototypes, cycles, and object identity are not preserved as general JavaScript values. Inserting JSON data involves serialization; materializing it involves decoding. `toArray()` and entry tuples are detached containers, not shared JavaScript arrays.

## Choose a collection

Choose a task below to find methods and examples. The [update and value rules](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/collections/#updates-and-values) apply to every collection.

| Task | Collection |
| --- | --- |
| Look up values by string key | [SharedMap](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/collections/#maps) |
| Keep insertion order | [SharedOrderedMap](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/collections/#maps) or [SharedOrderedSet](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/collections/#sets) |
| Iterate in sorted order | [SharedSortedMap](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/collections/#maps) or [SharedSortedSet](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/collections/#sets) |
| Track string or number membership | [SharedSet](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/collections/#sets) |
| Read or update values by index | [SharedList](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/collections/#lists-stacks-and-queues) |
| Use last-in, first-out order | [SharedStack](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/collections/#lists-stacks-and-queues) |
| Use first-in, first-out order | [SharedQueue](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/collections/#lists-stacks-and-queues) |
| Prepend, append, or insert after an index | [SharedLinkedList](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/collections/#linked-list-interfaces) or [SharedDoublyLinkedList](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/collections/#linked-list-interfaces) |
| Remove values by numeric priority | [SharedPriorityQueue](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/collections/#priority-queues) |

## Typed JSON objects

Use `json<T>()` to retain an application's object shape through collection reads, writes, callbacks, and immutable updates. Interfaces do not need an index signature. Nested arrays, tuples, optional fields, and discriminated unions retain their types.

```ts
import { SharedMap, SharedList, json, list, getWorkerData, initWorker } from 'zerocopy';

interface Product {
  id: string;
  name: string;
  stock: number;
  category: 'electronics' | 'home';
  description?: string;
  variants: Array<{ color: string; sizes: string[] }>;
}

const ProductValue = json<Product>();
const product: Product = {
  id: 'headphones', name: 'Wireless headphones', stock: 12,
  category: 'electronics', variants: [{ color: 'black', sizes: ['standard'] }],
};
const before = new SharedMap(ProductValue).set(product.id, product);
const after = before.set(product.id, { ...product, stock: 0 });
const featured = new SharedList(ProductValue).push(product);
const categories = new SharedMap(list(ProductValue)).set('electronics', featured);
const data = getWorkerData({ products: after, categories });
const restored = await initWorker(data);

before.get(product.id)?.stock; // number | undefined; value is 12
restored.products.get(product.id)?.stock; // number | undefined; value is 0
restored.categories.get('electronics')?.get(0)?.category; // 'electronics' | 'home' | undefined
```

Reads return `DeepReadonly<Product> | undefined`. TypeScript rejects missing required fields, incorrect field types, and assignments to returned fields or nested arrays. Mutable input objects are accepted and are not frozen. The stored snapshot is independent of later input changes. As with other TypeScript object types, an already assigned value can have extra fields; this is not an exact-object schema.

`json<T>()` returns the existing `'object'` descriptor. Its brand exists only in TypeScript. Typed and untyped object collections use the same native `JSON.stringify`, UTF-8 encoding, JSON decoding, deep freezing, and read cache. There is no additional validation pass or custom serializer on typed writes. Worker data and Redux persistence use the existing object type name.

Supply JSON-compatible plain objects or arrays. Use strings, finite numbers, booleans, nested `null`, and other plain objects or arrays as fields. Omit optional properties instead of storing `undefined`. Do not rely on prototypes, methods, accessors, `toJSON`, or object identity surviving storage. Validate unknown input against an application schema before insertion. The helper does not perform runtime schema or JSON-compatibility validation; for example, TypeScript's `number` also permits `NaN` and infinity.

Native JSON rules apply to unchecked data, just as they do with `'object'`: `undefined` object fields are omitted; non-finite numbers and array holes become `null`; negative zero becomes zero. Getters and `toJSON` can run. Cycles and bigint values throw under normal JSON behavior, and depth limits depend on the JavaScript engine. The type contract does not promise a lossless round trip for these inputs. See the [JSON.stringify specification](https://tc39.es/ecma262/multipage/structured-data.html#sec-json.stringify) for the serialization rules.

JSON objects cannot contain working shared collection handles. Store shared collections as nested collection values instead. Compose descriptors with `list(ProductValue)`, `map(list(ProductValue))`, or the other helpers. Do not build these strings with interpolation: that loses the TypeScript brand.

The value-bearing helpers are `map`, `list`, `stack`, `queue`, `linkedList`, `doublyLinkedList`, `orderedMap`, `sortedMap`, and `priorityQueue`. The `set`, `orderedSet`, and `sortedSet` helpers take only `'string'` or `'number'`. They do not add object-valued sets. Existing strings such as `'SharedList<number>'` now also resolve to typed collections rather than `any`.

The generic type is retained in `WorkerData<T>`, `initWorker()`, `compact()`, and `compactMany()`. A worker message received as `unknown` still needs the application's matching transport type and validation at the message boundary. Type annotations do not validate a different process's input. The legacy `initWorker<T>(untypedData)` form remains available; its explicit type argument is a caller assertion, not a check of the payload.

This feature keeps JSON byte storage. Writes serialize the value; a `get()` cache miss decodes a local, deeply frozen object. For selected fields, use the separate view API below. Existing Redux import checks remain in place; they are separate from ordinary collection writes.

## Read selected JSON fields

> **Package support** The [source build](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/builds/) adds `getView()`. With npm 0.2.1, read the full object with `get()` and access its fields locally.

`SharedMap.getView(key)` and `SharedList.getView(index)` return a `JsonView` for an `'object'` or `json<T>()` value. A missing key or index returns `undefined`. Other value codecs reject this method. Existing `get()` behavior is unchanged.

```ts
import { SharedMap, SharedList, JsonView } from 'zerocopy';

const products = new SharedMap('object').set('headphones', {
  name: 'Wireless headphones', stock: 12,
  details: { color: 'black' }, tags: ['audio', 'portable'],
});
const product = products.getView('headphones')!;

product.get('stock');                 // 12
product.equals('name', 'Wireless headphones'); // true
product.has('missing');               // false

const details = product.get('details');
if (details instanceof JsonView) details.get('color'); // 'black'

const rows = new SharedList('object').push([10, 20]);
rows.getView(0)?.at(1);               // 20

const editable = product.toObject(); // Fresh, detached, mutable JS object
editable.stock = 0;
product.get('stock');                // Still 12
```

| View operation | Result |
| --- | --- |
| `get(field)` | An own object field as a scalar or nested `JsonView`; `undefined` if absent or the view is not an object |
| `has(field)` | Whether an own object field exists, without materializing its value |
| `equals(field, scalar)` | Scalar equality; string comparisons inspect the stored bytes without creating a decoded value string |
| `at(index)` | An array element as a scalar or nested `JsonView`; `undefined` for an invalid index or a non-array |
| `value()` | A root scalar, or the same view for an object or array |
| `type` | `'object'`, `'array'`, `'string'`, `'number'`, `'boolean'`, or `'null'` |
| `byteLength` | The selected value's UTF-8 byte length, computed lazily for nested values |
| `toObject({ freeze?: boolean })` | A fresh detached JS value; deep freezing is opt-in with `{ freeze: true }` |
| `toJSON()` | Materializes a detached value; `JSON.stringify(view)` invokes this method |

Views retain their immutable record and remain valid after collection updates and memory growth. They do not expose writable bytes or create a decoded object cache. View wrappers are small JavaScript objects; returning a selected string decodes that string, and decimal, exponent, or large integer tokens use JavaScript number conversion for the same rounding as normal JSON reads. Unselected values are not converted into JavaScript objects or frozen.

An object view remembers the byte position of the last field it found and reuses it for the same name up to 256 UTF-16 code units. After a backward lookup from more than 1,024 bytes into the object, it can also remember offsets for up to 64 successful field names of at most 64 UTF-16 code units each. These offsets stay local to the view. Each array view tracks its last position and can build sparse checkpoints for repeated seeks. Repeated reads of many fields can therefore favor an ordinary cached `get()`. Choose views when you need selected fields or predicates and want to avoid materializing the full record. `json<T>()` keeps its typed `get()` contract; a view exposes JSON value kinds.

## Maps

| Class | Constructor | Iteration order |
| --- | --- | --- |
| `SharedMap<T>` | `new SharedMap(type)` | Unspecified |
| `SharedOrderedMap<T>` | `new SharedOrderedMap(type)` | Insertion order |
| `SharedSortedMap<T>` | `new SharedSortedMap(type, comparator?)` | Sorted keys |

All three provide `set(key, value)`, `get(key)`, `has(key)`, `delete(key)`, `entries()`, `keys()`, `values()`, `forEach(fn)`, and `size`. Map callbacks receive `(value, key)`.

`SharedMap.toEntriesArray()` returns a fresh mutable array of `[key, value]` pairs in the same order as `entries()`. Modifying a pair or the array leaves the snapshot unchanged. Use `entries()` for lazy iteration.

`SharedMap` also provides `setMany(entries)`, `getMany(keys)`, and `deleteMany(keys)` for batch work. Missing keys return `undefined` from `get`.

```ts
import { SharedOrderedMap } from 'zerocopy';

const labels = new SharedOrderedMap('string')
  .set('c', 'C')
  .set('a', 'A')
  .set('b', 'B');

[...labels.keys()]; // ['c', 'a', 'b']
```

### Custom ordering

A comparator receives string keys and returns a negative number, zero, or a positive number. It must be pure and consistent. Custom ordering sorts entries locally during iteration. It is not a custom shared-memory tree ordering, and comparator functions cannot be sent to workers.

```ts
import { SharedSortedMap } from 'zerocopy';

const reverse = new SharedSortedMap('string', (a, b) => b.localeCompare(a))
  .set('a', 'A')
  .set('c', 'C')
  .set('b', 'B');

[...reverse.keys()]; // ['c', 'b', 'a']
```

## Sets

| Class | Constructor | Iteration order |
| --- | --- | --- |
| `SharedSet<T>` | `new SharedSet<string>()` | Unspecified |
| `SharedOrderedSet<T>` | `new SharedOrderedSet<string>()` | Insertion order |
| `SharedSortedSet<T>` | `new SharedSortedSet<string>(comparator?)` | Sorted values |

Set type parameters are value types such as `string` or `number`, not the value-type strings used by maps. Sets provide `add(value)`, `has(value)`, `delete(value)`, `values()`, `forEach(fn)`, and `size`. `SharedSet` also provides `addMany(values)`.

```ts
import { SharedSet, SharedOrderedSet, SharedSortedSet } from 'zerocopy';

const tags = new SharedSet<string>().add('admin').add('active');
const insertionOrder = new SharedOrderedSet<string>().add('z').add('a').add('m');
const sorted = new SharedSortedSet<string>().add('z').add('a').add('m');

tags.has('admin');           // true
[...insertionOrder.values()]; // ['z', 'a', 'm']
[...sorted.values()];         // ['a', 'm', 'z']
```

## Lists, stacks, and queues

> **Package support** For lists, `setMany()`, typed-array imports, `toFloat64Array()` and `copyToFloat64Array()` require the [source build](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/builds/). On npm 0.2.1 use `set()` for each list edit and pass an ordinary array to `pushMany()`.

| Class | Update methods | Read methods and properties |
| --- | --- | --- |
| `SharedList<T>` | `push(value)`, `pushMany(values)`, `pop()`, `set(index, value)`, `setMany(entries)` | `get(index)`, `values()`, `forEach(fn)`, `toArray()`, `size` |
| `SharedStack<T>` | `push(value)`, `pop()` | `peek()`, `size`, `isEmpty` |
| `SharedQueue<T>` | `enqueue(value)`, `dequeue()` | `peek()`, `size`, `isEmpty` |

Construct these with a value type, for example `new SharedList('number')`. List indexes start at zero. Stack and queue `peek()` return `undefined` when empty.

```ts
import { SharedList, SharedStack, SharedQueue } from 'zerocopy';

const list = new SharedList('number').push(1).push(2).push(3);
const stack = new SharedStack('number').push(1).push(2);
const queue = new SharedQueue('string').enqueue('first').enqueue('second');
const remaining = queue.dequeue();

list.get(0);      // 1
stack.peek();     // 2
queue.peek();     // 'first'
remaining.peek(); // 'second'
```

Numeric lists accept `Float64Array` and `Float32Array` inputs in `pushMany()`.
They copy the input into the arena as 64-bit values. Use `toFloat64Array()` to
copy any numeric snapshot, including a read-only worker attachment, into a
contiguous `Float64Array` with its own transferable `ArrayBuffer`.

Use `copyToFloat64Array(target, { start, end, offset })` to copy a numeric
snapshot into an existing `Float64Array`. Source indexes cover `[start, end)`
and `offset` is the destination element index. They default to `0`, `size`,
and `0`, respectively. The target must use an ordinary `ArrayBuffer`. The
method throws `RangeError` for an invalid range or insufficient space and
preserves destination values outside the copied span.

`SharedList.setMany(entries)` applies several indexed edits to produce one
new snapshot. It copies each affected tree node once, keeps the list's size,
and preserves the original snapshot. It ignores out-of-range and non-integer
indexes, as `set` does. An empty batch or one with no valid indexes returns the
original list. A valid edit on an attached read-only list throws.

```ts
import { SharedList } from 'zerocopy';

const original = new SharedList('number').pushMany([10, 20, 30]);
const edited = original.setMany([[0, 11], [2, 31], [0, 12]]);

edited.toArray();   // [12, 20, 31]
original.toArray(); // [10, 20, 30]
```

For duplicate indexes, the last value wins. Only the final value for each valid
index is validated and serialized, in the order those indexes first appeared.
For example, in the batch above index `0` is encoded before index `2`, and the
overwritten value `11` is never encoded. This matters when JSON `toJSON` methods
have side effects. Use individual `set` calls when you need each intermediate
snapshot or each overwritten value's serialization. If serialization or
allocation fails, existing snapshots remain unchanged; no result is published.

This is an opt-in batch API. The [recorded performance study](https://github.com/natanelia/zerocopy/blob/main/proofs/list-set-many-20261108/README.md#formal-results)
found strong gains for clustered edits and repeated indexes. Preparing a batch
also costs time: four scattered edits were slower than scalar `set` calls in
Bun, and some larger scattered batches were slower too. Measure your edit
pattern and runtime before replacing existing scalar loops.

## Linked-list interfaces

These classes use indexed block sequences internally. Their names describe the public operations, not physical next/previous links or constant-time bounds for every end operation.

Both constructors take a value type. Both provide `prepend(value)`, `append(value)`, `removeFirst()`, `get(index)`, `getFirst()`, `getLast()`, `insertAfter(index, value)`, `forEach(fn)`, `toArray()`, `size`, and `isEmpty`.

`SharedLinkedList` also provides `removeAfter(index)`.

`SharedDoublyLinkedList` also provides `removeLast()`, `insertBefore(index, value)`, `remove(index)`, `forEachReverse(fn)`, `toArrayReverse()`, `size`, and `isEmpty`.

```ts
import { SharedLinkedList, SharedDoublyLinkedList } from 'zerocopy';

const numbers = new SharedLinkedList('number').append(1).prepend(0).append(2);
const letters = new SharedDoublyLinkedList('string')
  .append('b').prepend('a').append('c');

numbers.toArray();         // [0, 1, 2]
letters.toArrayReverse();  // ['c', 'b', 'a']
```

## Priority queues

`new SharedPriorityQueue(type, options?)` creates a minimum-priority queue by default. Use `{ maxHeap: true }` to remove maximum priorities first.

Methods are `enqueue(value, priority)`, `dequeue()`, `peek()`, and `peekPriority()`. Properties are `size` and `isEmpty`. `peek()` reads the value, while `peekPriority()` reads its numeric priority. Do not assume insertion-order stability for equal priorities.

```ts
import { SharedPriorityQueue } from 'zerocopy';

const pending = new SharedPriorityQueue('string')
  .enqueue('low', 3)
  .enqueue('high', 1)
  .enqueue('medium', 2);
const largest = new SharedPriorityQueue('number', { maxHeap: true })
  .enqueue(10, 1)
  .enqueue(30, 3);

pending.peek();         // 'high'
pending.peekPriority(); // 1
largest.peek();         // 30
```

## Nested collections

Value-bearing collections accept a type string of the form `'StructureName<innerType>'`. Sets themselves still contain only string or number values.

```ts
import { SharedMap, SharedSet, SharedList, SharedStack, SharedQueue } from 'zerocopy';

const tags = new SharedSet<string>().add('admin').add('active');
const users = new SharedMap<'SharedSet<string>'>('SharedSet<string>')
  .set('user-1', tags);

const record = new SharedMap('number').set('x', 10).set('y', 20);
const records = new SharedList<'SharedMap<number>'>('SharedMap<number>')
  .push(record);

const nested = new SharedMap<'SharedMap<SharedList<string>>'>(
  'SharedMap<SharedList<string>>',
);
const stack = new SharedStack<'SharedSet<number>'>('SharedSet<number>');
const queue = new SharedQueue<'SharedMap<string>'>('SharedMap<string>');

users.get('user-1')!.has('admin'); // true
records.get(0)!.get('x');         // 10
```

A parent stores the nested snapshot, not a live reference to a variable. Updating `tags` later does not change `users`. Set the new nested snapshot into a new parent version to publish it.

`getWorkerData()` includes the dependent arenas needed by nested collections. Do not send a bare root pointer. See [Worker sharing](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/transport/).

## Compaction and low-level methods

`compact(snapshot)` returns the same collection type in a fresh writable arena. `compactMany({ map, list })` compacts a group together and returns a frozen record of new snapshots. Both copy live storage; neither changes the source snapshots.

Use `getWorkerData()` and `initWorker()` for transport. Per-class `toWorkerData()` and `fromWorkerData()` describe a snapshot but do not, by themselves, establish its memory or ownership. Reset functions select new default arenas for future collections; they do not erase existing snapshots. See [Architecture and memory](https://natanelia.github.io/zerocopy/previews/pr-109/de4b3cab1eeca5573a40484e1ef4d4bdd64ea53f/docs/memory/).
