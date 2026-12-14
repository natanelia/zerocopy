import {
  structureRegistry,
  Snapshot,
  Arena,
  primitiveReadProtocol,
  pushMapChildren,
  JsonView2
} from "./chunk-7fvhc17n.js";

// shared-map.ts
var current;
var sharedMemory;
var sharedBuffer;
function publishCurrent() {
  sharedMemory = current.memory;
  sharedBuffer = current.memory.buffer;
}
function defaultArena() {
  if (!current) {
    current = new Arena;
    publishCurrent();
  }
  return current;
}
function resetMap2() {
  current = new Arena;
  publishCurrent();
}
function getBuffer() {
  return defaultArena().memory.buffer;
}
class SharedMap2 extends Snapshot {
  static async init() {}
  static getSharedBuffer() {
    return getBuffer();
  }
  root;
  valueType;
  size;
  constructor(type, root = 0, _size = undefined, source = defaultArena()) {
    super(source);
    this.valueType = type;
    this.root = root;
    this.size = _size ?? source.wasm.mapSize(root);
    Object.freeze(this);
  }
  dispose() {}
  set(key, value) {
    const a = this.arena;
    a.assertWritable();
    if (a.sameValue(this.root, key, this.valueType, value))
      return this;
    const root = this.valueType === "number" ? a.setNumber(this.root, key, value, this.size) : this.valueType === "string" ? a.setString(this.root, key, value, this.size) : a.write(this.valueType, this.root, key, value);
    return new SharedMap2(this.valueType, root, a.writeSize, a);
  }
  get(key) {
    return this.arena.value(this.root, key, this.valueType);
  }
  getView(key) {
    if (this.valueType !== "object")
      throw new TypeError("JSON views require an object map");
    const a = this.arena, leaf = a.find(this.root, key);
    if (!leaf)
      return;
    const view = a.dv, start = leaf + 16 + view.getUint32(leaf + 8, true);
    return new JsonView2(a, start, view.getUint32(leaf + 12, true));
  }
  has(key) {
    return this.arena.contains(this.root, key);
  }
  delete(key) {
    const a = this.arena, root = a.delete(this.root, key);
    return root === this.root ? this : new SharedMap2(this.valueType, root, this.size - 1, a);
  }
  setMany(entries) {
    if (!entries.length)
      return this;
    const a = this.arena, root = a.bulk(this.valueType, this.root, entries);
    return new SharedMap2(this.valueType, root, undefined, a);
  }
  getMany(keys) {
    return keys.map((k) => this.get(k));
  }
  deleteMany(keys) {
    const a = this.arena;
    a.assertWritable();
    let root = this.root;
    for (const key of keys)
      root = a.delete(root, key);
    return root === this.root ? this : new SharedMap2(this.valueType, root, undefined, a);
  }
  *entries() {
    if (!this.root)
      return;
    const a = this.arena, view = a.dv;
    for (const leaf of a.leaves(this.root))
      yield [a.leafKey(leaf, view), a.leafValue(this.valueType, leaf, 0, view)];
  }
  *keys() {
    if (!this.root)
      return;
    const a = this.arena, view = a.dv;
    for (const leaf of a.leaves(this.root))
      yield a.leafKey(leaf, view);
  }
  *valuesView() {
    if (this.valueType !== "object")
      throw new TypeError("JSON views require an object map");
    if (!this.root)
      return;
    const a = this.arena, view = a.dv;
    for (const leaf of a.leaves(this.root)) {
      const start = leaf + 16 + view.getUint32(leaf + 8, true);
      yield new JsonView2(a, start, view.getUint32(leaf + 12, true));
    }
  }
  *values() {
    if (!this.root)
      return;
    const a = this.arena, view = a.dv;
    for (const leaf of a.leaves(this.root))
      yield a.leafValue(this.valueType, leaf, 0, view);
  }
  forEach(fn) {
    if (!this.root)
      return;
    const a = this.arena, view = a.dv;
    const leaves = a.leaves;
    if (leaves !== primitiveReadProtocol.leaves || view.getUint32(this.root, true) === 4294967295) {
      for (const leaf of Reflect.apply(leaves, a, [this.root]))
        fn(a.leafValue(this.valueType, leaf, 0, view), a.leafKey(leaf, view));
      return;
    }
    const stack = [this.root];
    while (stack.length) {
      const leaf = stack.pop(), tag = view.getUint32(leaf, true);
      if (tag)
        pushMapChildren(a, view, stack, leaf, tag);
      else
        fn(a.leafValue(this.valueType, leaf, 0, view), a.leafKey(leaf, view));
    }
  }
  toEntriesArray() {
    const result = new Array(this.size);
    let count = 0;
    this.forEach((value, key) => {
      result[count++] = [key, value];
    });
    if (count !== result.length)
      result.length = count;
    return result;
  }
  toWorkerData() {
    return Object.freeze({ root: this.root, valueType: this.valueType, size: this.size });
  }
  static fromWorkerData(root, valueType, size, source = defaultArena()) {
    return new SharedMap2(valueType, root, size, source);
  }
}
var mapCompactionProtocol = Object.freeze({ descriptor: SharedMap2.prototype.toWorkerData });
structureRegistry.SharedMap = { fromWorkerData: (d, a) => SharedMap2.fromWorkerData(d.root, d.valueType, d.size, a) };

export { resetMap2, SharedMap2, mapCompactionProtocol };
