import {
  NATIVE_LITTLE_ENDIAN,
  typedArrayTag,
  typedArrayBuffer,
  typedArrayOffset,
  typedArrayLength
} from "./chunk-w4ztyrg2.js";
import {
  structureRegistry,
  vectorDepth,
  validIndex,
  validListRange,
  checkedSize,
  Snapshot,
  Arena,
  JsonView2
} from "./chunk-6gyw3psq.js";

// text-search.ts
function compileStringSearch(arena, term, options = {}) {
  if (typeof term !== "string")
    throw new TypeError("Search text must be a string");
  if (options === null || typeof options !== "object")
    throw new TypeError("Expected text search options");
  const sensitive = options.caseSensitive ?? true;
  if (typeof sensitive !== "boolean")
    throw new TypeError("caseSensitive must be a boolean");
  const query = sensitive ? term : term.toLowerCase();
  if (!query.length)
    return () => true;
  const fallback = sensitive ? (raw) => arena.decode("string", raw).includes(query) : (raw) => arena.decode("string", raw).toLowerCase().includes(query);
  for (let i = 0;i < query.length; i++) {
    const code = query.charCodeAt(i);
    if (!sensitive && code > 127)
      return fallback;
    if (code >= 55296 && code <= 56319) {
      const next = query.charCodeAt(++i);
      if (!(next >= 56320 && next <= 57343))
        return fallback;
    } else if (code >= 56320 && code <= 57343)
      return fallback;
  }
  const needle = new TextEncoder().encode(query);
  const { buf: bytes, dv: view } = arena;
  const length = needle.length;
  if (length <= 16) {
    const packed = new Uint32Array(4), masks = new Uint32Array(4);
    for (let i = 0;i < length; i++) {
      const code = needle[i], shift = (i & 3) * 8;
      packed[i >>> 2] |= code << shift;
      if (!sensitive && code >= 97 && code <= 122)
        masks[i >>> 2] |= 32 << shift;
    }
    const [q0, q1, q2, q3] = packed, [m0, m1, m2, m3] = masks;
    const scan = arena.wasm.textContains16;
    const test = (raw) => {
      const result = scan(raw, length, q0, q1, q2, q3, m0, m1, m2, m3, !sensitive);
      return result < 0 ? fallback(raw) : result !== 0;
    };
    const scanBlock = arena.wasm.textContainsBlock16;
    return Object.assign(test, {
      block16: (address, count) => scanBlock(address, count, length, q0, q1, q2, q3, m0, m1, m2, m3, !sensitive),
      fallback
    });
  }
  if (length <= 32) {
    const shifts = new Uint8Array(256);
    shifts.fill(length);
    const mask = new Uint8Array(length);
    for (let i = 0;i < length; i++) {
      const code = needle[i];
      if (!sensitive && code >= 97 && code <= 122)
        mask[i] = 32;
      if (i < length - 1) {
        shifts[code] = length - 1 - i;
        if (mask[i])
          shifts[code - 32] = length - 1 - i;
      }
    }
    const words = length >>> 2, matchWords = new Int32Array(words), maskWords = new Int32Array(words);
    for (let i = 0;i < words; i++) {
      const j = i * 4;
      matchWords[i] = needle[j] | needle[j + 1] << 8 | needle[j + 2] << 16 | needle[j + 3] << 24;
      maskWords[i] = mask[j] | mask[j + 1] << 8 | mask[j + 2] << 16 | mask[j + 3] << 24;
    }
    const last = length - 1, lastByte = needle[last], lastMask = mask[last];
    return (raw) => {
      const start = raw + 4, end = start + view.getUint32(raw, true);
      for (let p = start + last;p < end; ) {
        const code = bytes[p];
        if ((code | lastMask) === lastByte) {
          const first = p - last;
          let w = 0;
          while (w < words && (view.getUint32(first + w * 4, true) | maskWords[w]) === matchWords[w])
            w++;
          if (w === words) {
            let j = words * 4;
            while (j < last && (bytes[first + j] | mask[j]) === needle[j])
              j++;
            if (j >= last)
              return true;
          }
        }
        p += shifts[code];
      }
      if (!sensitive) {
        let p = start;
        for (;p + 16 <= end; p += 16) {
          if ((view.getUint32(p) | view.getUint32(p + 4) | view.getUint32(p + 8) | view.getUint32(p + 12)) & 2155905152)
            return fallback(raw);
        }
        for (;p < end; p++)
          if (bytes[p] > 127)
            return fallback(raw);
      }
      return false;
    };
  }
  const prefix = new Uint32Array(length);
  for (let i = 1, j = 0;i < length; i++) {
    while (j && needle[i] !== needle[j])
      j = prefix[j - 1];
    if (needle[i] === needle[j])
      j++;
    prefix[i] = j;
  }
  if (sensitive)
    return (raw) => {
      let start = raw + 4;
      const byteLength = view.getUint32(raw, true), end = start + byteLength;
      if (byteLength < length)
        return false;
      if (bytes[start] !== needle[0]) {
        const first = bytes.subarray(start, end).indexOf(needle[0]);
        if (first < 0)
          return false;
        start += first;
      }
      let j = 0;
      for (let p = start;p < end; p++) {
        const code = bytes[p];
        while (j && code !== needle[j])
          j = prefix[j - 1];
        if (code === needle[j] && ++j === length)
          return true;
      }
      return false;
    };
  return (raw) => {
    const start = raw + 4, end = start + view.getUint32(raw, true);
    let j = 0;
    for (let p = start;p < end; p++) {
      let code = bytes[p];
      if (code > 127)
        return fallback(raw);
      if (code >= 65 && code <= 90)
        code += 32;
      while (j && code !== needle[j])
        j = prefix[j - 1];
      if (code === needle[j] && ++j === length)
        return true;
    }
    return false;
  };
}

// shared-list.ts
var arrayBufferByteLength = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "byteLength").get;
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
function resetSharedList2() {
  current = new Arena;
  publishCurrent();
}
class SharedList2 extends Snapshot {
  root;
  type;
  size;
  depth;
  tail;
  #readBlock = -1;
  #readAddress = 0;
  #readView;
  constructor(type, root = 0, depth = 0, size = 0, source = defaultArena(), tail = 0) {
    super(source);
    this.type = type;
    this.root = root;
    this.depth = depth;
    this.size = checkedSize(size);
    this.tail = tail;
    Object.freeze(this);
  }
  dispose() {}
  push(value) {
    const a = this.arena, raw = a.encode(this.type, value), size = checkedSize(this.size + 1);
    const length = this.size ? (this.size - 1 & 31) + 1 : 0;
    if (length < 32)
      return new SharedList2(this.type, this.root, this.depth, size, a, a.wasm.tailAppend(this.tail, length, raw) >>> 0);
    const depth = vectorDepth(this.size);
    const root = a.wasm.vecLink(this.root, this.depth, depth, this.size - 32, this.tail, 32) >>> 0;
    return new SharedList2(this.type, root, depth, size, a, a.wasm.tailAppend(0, 0, raw) >>> 0);
  }
  pushMany(values) {
    const count = checkedSize(values.length);
    if (!count)
      return this;
    const a = this.arena;
    a.assertWritable();
    const size = checkedSize(this.size + count);
    const oldLength = this.size ? (this.size - 1 & 31) + 1 : 0;
    const input = a.encodeRange(this.type, values, count, this.tail, oldLength);
    const length = (size - 1 & 31) + 1, treeSize = size - length;
    const depth = vectorDepth(treeSize), start = this.size - oldLength;
    const root = treeSize === start ? this.root : a.wasm.vecLink(this.root, this.depth, depth, start, input, treeSize - start) >>> 0;
    return new SharedList2(this.type, root, depth, size, a, input + (treeSize - start) * 8);
  }
  get(index) {
    if (!validIndex(index, this.size))
      return;
    const block = index >>> 5;
    if (block !== this.#readBlock) {
      const a = this.arena;
      this.#readAddress = block === this.size - 1 >>> 5 ? this.tail : a.wasm.vecLeaf(this.root, this.depth, index) >>> 0;
      this.#readView ??= a.dv;
      this.#readBlock = block;
    }
    const raw = this.#readView.getFloat64(this.#readAddress + (index & 31) * 8, true);
    return this.type === "number" ? raw : this.arena.decode(this.type, raw);
  }
  getView(index) {
    if (this.type !== "object")
      throw new TypeError("JSON views require an object list");
    if (!validIndex(index, this.size))
      return;
    const block = index >>> 5, a = this.arena;
    if (block !== this.#readBlock) {
      this.#readAddress = block === this.size - 1 >>> 5 ? this.tail : a.wasm.vecLeaf(this.root, this.depth, index) >>> 0;
      this.#readView ??= a.dv;
      this.#readBlock = block;
    }
    const view = this.#readView, pointer = view.getFloat64(this.#readAddress + (index & 31) * 8, true);
    return new JsonView2(a, pointer + 4, view.getUint32(pointer, true));
  }
  compileTextSearch(term, options) {
    if (this.type !== "string")
      throw new TypeError("Text search requires a string list");
    const a = this.arena, match = compileStringSearch(a, term, options), view = a.dv;
    const { size, root, depth, tail } = this;
    if (match.block16) {
      const { block16: scanBlock, fallback } = match;
      let block = -1, address = 0, flags = 0;
      return (index) => {
        if (!validIndex(index, size))
          return false;
        const nextBlock = index >>> 4;
        if (nextBlock !== block) {
          const first = nextBlock * 16;
          const leaf = first >>> 5 === size - 1 >>> 5 ? tail : a.wasm.vecLeaf(root, depth, first) >>> 0;
          address = leaf + (first & 31) * 8;
          flags = scanBlock(address, Math.min(16, size - first));
          block = nextBlock;
        }
        const bit = 1 << (index & 15);
        return (flags & bit) !== 0 || (flags >>> 16 & bit) !== 0 && fallback(view.getFloat64(address + (index & 15) * 8, true));
      };
    }
    let block = -1, address = 0;
    return (index) => {
      if (!validIndex(index, size))
        return false;
      const nextBlock = index >>> 5;
      if (nextBlock !== block) {
        address = nextBlock === size - 1 >>> 5 ? tail : a.wasm.vecLeaf(root, depth, index) >>> 0;
        block = nextBlock;
      }
      return match(view.getFloat64(address + (index & 31) * 8, true));
    };
  }
  set(index, value) {
    if (!validIndex(index, this.size))
      return this;
    const a = this.arena, raw = a.encode(this.type, value), start = this.size - 1 & ~31;
    if (index >= start)
      return new SharedList2(this.type, this.root, this.depth, this.size, a, a.wasm.tailSet(this.tail, this.size - start, index - start, raw) >>> 0);
    return new SharedList2(this.type, a.wasm.vecSet(this.root, this.depth, index, raw) >>> 0, this.depth, this.size, a, this.tail);
  }
  setMany(entries) {
    if (!entries.length)
      return this;
    const edits = new Map;
    for (const entry of entries) {
      const index = entry[0];
      if (validIndex(index, this.size))
        edits.set(index, entry[1]);
    }
    if (!edits.size)
      return this;
    const a = this.arena;
    a.assertWritable();
    const indexes = new Uint32Array(edits.size);
    let position = 0;
    edits.forEach((value, index) => {
      indexes[position++] = index;
      edits.set(index, a.encode(this.type, value));
    });
    indexes.sort();
    const input = indexes.length <= 4096 ? 16384 : a.alloc(indexes.length * 12), view = a.dv;
    const tailStart = this.size - 1 & ~31;
    let treeCount = 0;
    for (let i = 0;i < indexes.length; i++) {
      const index = indexes[i];
      const raw = edits.get(index);
      view.setUint32(input + i * 12, index, true);
      view.setFloat64(input + i * 12 + 4, raw, true);
      if (index < tailStart)
        treeCount++;
    }
    const root = a.wasm.vecSetMany(this.root, this.depth, input, treeCount) >>> 0;
    const tail = a.wasm.tailSetMany(this.tail, this.size - tailStart, input + treeCount * 12, indexes.length - treeCount) >>> 0;
    return new SharedList2(this.type, root, this.depth, this.size, a, tail);
  }
  pop() {
    if (!this.size)
      return this;
    const a = this.arena, size = this.size - 1;
    if (!size)
      return new SharedList2(this.type, 0, 0, 0, a);
    if (this.size - 1 & 31)
      return new SharedList2(this.type, this.root, this.depth, size, a, this.tail);
    const tail = a.wasm.vecLeaf(this.root, this.depth, size - 32) >>> 0;
    const depth = vectorDepth(size - 32);
    let root = this.root, oldDepth = this.depth;
    if (size === 32)
      root = 0;
    else
      while (oldDepth-- > depth)
        root = a.dv.getUint32(root, true);
    return new SharedList2(this.type, root, depth, size, a, tail);
  }
  *values() {
    if (!this.size)
      return;
    const a = this.arena, view = a.dv, start = this.size - 1 & ~31;
    const isNumber = this.type === "number", isBoolean = this.type === "boolean";
    for (let first = 0;first < this.size; first += 32) {
      const leaf = first === start ? this.tail : a.wasm.vecLeaf(this.root, this.depth, first) >>> 0;
      const length = Math.min(32, this.size - first);
      if (isNumber) {
        for (let j = 0;j < length; j++)
          yield view.getFloat64(leaf + j * 8, true);
      } else if (isBoolean) {
        for (let j = 0;j < length; j++)
          yield view.getFloat64(leaf + j * 8, true) !== 0;
      } else {
        for (let j = 0;j < length; j++)
          yield a.decode(this.type, view.getFloat64(leaf + j * 8, true));
      }
    }
  }
  forEach(fn) {
    const a = this.arena, start = this.size ? this.size - 1 & ~31 : 0;
    for (let first = 0;first < this.size; first += 32) {
      const leaf = first === start ? this.tail : a.wasm.vecLeaf(this.root, this.depth, first) >>> 0;
      const stop = Math.min(this.size, first + 32), view = a.dv;
      for (let i = first;i < stop; i++)
        fn(a.decode(this.type, view.getFloat64(leaf + (i - first) * 8, true)), i);
    }
  }
  toArray() {
    const a = this.arena, result = new Array(this.size);
    if (!this.size)
      return result;
    const view = a.dv;
    const start = this.size ? this.size - 1 & ~31 : 0;
    const isNumber = this.type === "number", isBoolean = this.type === "boolean";
    for (let first = 0;first < this.size; first += 32) {
      const leaf = first === start ? this.tail : a.wasm.vecLeaf(this.root, this.depth, first) >>> 0;
      const stop = Math.min(this.size, first + 32);
      if (isNumber) {
        for (let i = first;i < stop; i++)
          result[i] = view.getFloat64(leaf + (i - first) * 8, true);
      } else if (isBoolean) {
        for (let i = first;i < stop; i++)
          result[i] = view.getFloat64(leaf + (i - first) * 8, true) !== 0;
      } else {
        for (let i = first;i < stop; i++)
          result[i] = a.decode(this.type, view.getFloat64(leaf + (i - first) * 8, true));
      }
    }
    return result;
  }
  toFloat64Array() {
    if (this.type !== "number")
      throw new TypeError("Float64Array output requires a numeric list");
    const result = new Float64Array(this.size);
    this.#copyFloat64Range(result, 0, this.size, 0);
    return result;
  }
  copyToFloat64Array(target, { start = 0, end = this.size, offset = 0 } = {}) {
    if (this.type !== "number")
      throw new TypeError("Float64Array output requires a numeric list");
    if (typedArrayTag.call(target) !== "Float64Array")
      throw new TypeError("Expected a Float64Array target");
    try {
      arrayBufferByteLength.call(typedArrayBuffer.call(target));
    } catch {
      throw new TypeError("Target must be backed by an ArrayBuffer");
    }
    if (!validListRange(start, end, this.size))
      throw new RangeError("Source range is outside the list");
    if (!Number.isInteger(offset) || offset < 0 || offset > typedArrayLength.call(target) - (end - start)) {
      throw new RangeError("Source range does not fit in the target");
    }
    this.#copyFloat64Range(target, start, end, offset);
  }
  #copyFloat64Range(target, start, end, offset) {
    if (start === end)
      return;
    const { size, root, depth, tail } = this;
    const a = this.arena, view = a.dv;
    const tailStart = size - 1 & ~31;
    if (end - start <= 64 || !NATIVE_LITTLE_ENDIAN) {
      for (let index = start;index < end; ) {
        const first = index & ~31, stop = Math.min(end, first + 32);
        const leaf = first >= tailStart ? tail : a.wasm.vecLeaf(root, depth, index) >>> 0;
        for (;index < stop; index++)
          target[offset++] = view.getFloat64(leaf + (index - first) * 8, true);
      }
      return;
    }
    const source = view.buffer;
    const output = new Uint8Array(typedArrayBuffer.call(target), typedArrayOffset.call(target) + offset * 8, (end - start) * 8);
    const firstBlock = start & ~31;
    let parent = depth && firstBlock < tailStart && firstBlock & 1023 ? a.wasm.vecLeaf(root, depth - 1, firstBlock >>> 5) >>> 0 : 0;
    let leafOffset = (start & 31) * 8;
    let spanStart = -1, spanEnd = -1, written = 0;
    for (let first = firstBlock;first < end; first += 32) {
      let leaf = tail;
      if (first < tailStart) {
        leaf = root;
        if (depth) {
          if ((first & 1023) === 0)
            parent = a.wasm.vecLeaf(root, depth - 1, first >>> 5) >>> 0;
          leaf = view.getUint32(parent + (first >>> 5 & 31) * 4, true);
        }
      }
      if (leaf !== spanEnd) {
        const length = spanEnd - spanStart;
        if (length) {
          output.set(new Uint8Array(source, spanStart, length), written);
          written += length;
        }
        spanStart = leaf + leafOffset;
        leafOffset = 0;
      }
      spanEnd = leaf + Math.min(32, end - first) * 8;
    }
    output.set(new Uint8Array(source, spanStart, spanEnd - spanStart), written);
  }
  toWorkerData() {
    return Object.freeze({ root: this.root, depth: this.depth, size: this.size, type: this.type, tail: this.tail });
  }
  static fromWorkerData(d, source = defaultArena()) {
    return new SharedList2(d.type, d.root, d.depth, d.size, source, d.tail);
  }
}
var listCompactionProtocol = Object.freeze({
  prototype: SharedList2.prototype,
  descriptor: SharedList2.prototype.toWorkerData
});
structureRegistry.SharedList = { fromWorkerData: (d, a) => SharedList2.fromWorkerData(d, a) };

export { resetSharedList2, SharedList2, listCompactionProtocol };
