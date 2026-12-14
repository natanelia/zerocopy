import {
  typedArrayTag,
  typedArrayLength
} from "./chunk-w4ztyrg2.js";

// columnar.ts
var types = {
  float64: Float64Array,
  float32: Float32Array,
  int32: Int32Array,
  uint32: Uint32Array,
  uint16: Uint16Array,
  uint8: Uint8Array,
  boolean: Uint8Array
};
var PAGE = 65536;
var LIMIT = 2147418112;
var SLOTS = 64;
var FORMAT = "zerocopy/columnar-v1";
var align = (n, width = 4) => Math.ceil(n / width) * width;
var valid = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
function shape(schema, rows, blockRows) {
  if (!valid(rows, 0, 1073741823) || !valid(blockRows, 32, PAGE))
    throw new RangeError("Invalid table dimensions");
  if (!schema || typeof schema !== "object" || Array.isArray(schema))
    throw new TypeError("Invalid column schema");
  const entries = Object.entries(schema);
  if (!valid(entries.length, 1, 64) || Object.getOwnPropertySymbols(schema).length)
    throw new TypeError("Invalid column schema");
  const blocks = Math.ceil(rows / blockRows);
  let end = 8;
  const fields = entries.map(([name, type], i) => {
    if (!name || typeof type !== "string" || !Object.hasOwn(types, type))
      throw new TypeError("Invalid column " + name);
    const ArrayType = types[type], width = ArrayType.BYTES_PER_ELEMENT, start = align(end, width);
    end = start + rows * width;
    let view;
    return { name, type, ArrayType, width, start, slot: i * blocks, shift: Math.log2(width), view };
  });
  const slots = blocks * fields.length, pages = Math.ceil(slots / SLOTS);
  const root = align(end) + slots * 4, used = root + pages * 4;
  if (used > LIMIT)
    throw new RangeError("Column arena exhausted");
  const names = new Map(fields.map((f) => [f.name, f]));
  const field = (name) => {
    const column = names.get(name);
    if (!column)
      throw new TypeError("Unknown column " + name);
    return column;
  };
  return { schema: Object.freeze(Object.fromEntries(entries)), fields, field, rows, blockRows, blocks, slots, pages, root, used };
}
function scalar(type, value) {
  if (type === "boolean") {
    if (typeof value !== "boolean")
      throw new TypeError("Expected boolean");
    return +value;
  }
  if (typeof value !== "number")
    throw new TypeError("Expected number");
  if (type === "float64")
    return value;
  if (type === "float32")
    return Math.fround(value);
  const max = type === "int32" ? 2147483647 : type === "uint32" ? 4294967295 : type === "uint16" ? 65535 : 255;
  if (!valid(value, type === "int32" ? -2147483648 : 0, max))
    throw new RangeError("Integer outside column range");
  return value || 0;
}

class Store {
  layout;
  memory;
  maximum;
  shared;
  used;
  words;
  scans;
  scan(sum, conditions) {
    const { rows, blocks, slots } = this.layout;
    if (rows < 512 || conditions.length > 16 || slots * 4 + blocks * 20 > PAGE)
      return;
    const scans = this.scans ??= new Array;
    queries:
      for (const scan of scans) {
        if (scan.sum !== sum || scan.conditions.length !== conditions.length)
          continue;
        for (let i = 0;i < conditions.length; i++) {
          const a = scan.conditions[i], b = conditions[i];
          if (a.f !== b.f || a.min !== b.min || a.max !== b.max)
            continue queries;
        }
        return scan;
      }
    const exact = sum.width <= 2 || (sum.type === "int32" || sum.type === "uint32") && rows <= 2097152;
    const old = scans.length === 8 ? scans.shift() : undefined;
    const scan = {
      sum,
      conditions,
      pages: undefined,
      count: 0,
      total: 0,
      counts: old?.counts ?? new Uint32Array(blocks),
      totals: old?.totals ?? new Float64Array(blocks),
      inputs: exact ? undefined : old?.inputs ?? new Float64Array(blocks)
    };
    scans.push(scan);
    return scan;
  }
  constructor(layout, memory, maximum = 0) {
    this.layout = layout;
    this.memory = memory;
    this.maximum = maximum;
    this.shared = typeof SharedArrayBuffer !== "undefined" && memory.buffer instanceof SharedArrayBuffer;
    this.used = layout.used;
    this.refresh();
  }
  refresh() {
    const buffer = this.memory.buffer;
    this.words = new Uint32Array(buffer);
    for (const f of this.layout.fields)
      f.view = new f.ArrayType(buffer);
  }
  reserve(end) {
    if (end > this.maximum)
      throw new RangeError("Column arena exhausted");
    const capacity = this.words.byteLength;
    if (end > capacity) {
      const target = Math.min(this.maximum, Math.max(align(end, PAGE), capacity + Math.min(capacity, 4 * PAGE)));
      const current = this.memory.buffer.byteLength;
      if (current < target)
        this.memory.grow((target - current) / PAGE);
      this.refresh();
    }
  }
}

class ColumnTable {
  #store;
  #root;
  #shift;
  #pages;
  size;
  usedBytes;
  schema;
  blockRows;
  constructor(store, root, used, pages) {
    if (!(store instanceof Store))
      throw new TypeError("Use ColumnTable.fromRows, fromColumns or attach");
    this.#store = store;
    this.#root = root;
    this.#pages = pages;
    this.usedBytes = used;
    this.size = store.layout.rows;
    this.schema = store.layout.schema;
    this.blockRows = store.layout.blockRows;
    this.#shift = this.blockRows & this.blockRows - 1 ? 0 : 31 - Math.clz32(this.blockRows);
    Object.freeze(this);
  }
  static fromRows(schema, rows, options) {
    return ColumnTable.#create(schema, rows, undefined, options);
  }
  static fromColumns(schema, columns, options) {
    return ColumnTable.#create(schema, undefined, columns, options);
  }
  static #create(schema, rows, input, { blockRows = 256, maximumBytes = 256 * 1024 * 1024 } = {}) {
    const columns = rows ? undefined : Object.fromEntries(Object.entries(input));
    const count = rows ? rows.length : Object.values(columns)[0]?.length;
    const layout = shape(schema, count, blockRows);
    const { root, used, slots, pages, blocks, fields } = layout;
    if (!valid(maximumBytes, PAGE, LIMIT) || maximumBytes % PAGE || used > maximumBytes)
      throw new RangeError("Invalid or insufficient maximumBytes");
    if (columns && (Object.keys(columns).length !== fields.length || fields.some((f) => !Object.hasOwn(columns, f.name) || columns[f.name].length !== count)))
      throw new RangeError("Columns must match the schema and length");
    const memory = new WebAssembly.Memory({ initial: Math.ceil(used / PAGE), maximum: maximumBytes / PAGE, shared: true });
    const store = new Store(layout, memory, maximumBytes), words = store.words, first = root / 4 - slots;
    for (const { name, type, ArrayType, width, slot, start, view: out } of fields) {
      const column = columns?.[name], offset = start / width;
      const native = column && typedArrayTag.call(column) === ArrayType.name;
      if (native && type !== "boolean") {
        if (typedArrayLength.call(column) !== count)
          throw new RangeError("Invalid column length");
        out.subarray(offset, offset + count).set(column);
      } else {
        const flags = type === "boolean" && native;
        for (let r = 0;r < count; r++) {
          const v = column ? column[r] : rows[r][name];
          out[offset + r] = flags && (v === 0 || v === 1) ? v : scalar(type, v);
        }
      }
      for (let b = 0;b < blocks; b++)
        words[first + slot + b] = start + b * blockRows * width;
    }
    const directory = Array.from({ length: pages }, (_, k) => {
      const word = first + k * SLOTS;
      words[root / 4 + k] = word * 4;
      return words.subarray(word, Math.min(word + SLOTS, root / 4));
    });
    return new ColumnTable(store, root, used, directory);
  }
  get allocatedBytes() {
    return this.#store.maximum ? this.#store.used : this.usedBytes;
  }
  get capacityBytes() {
    return this.#store.memory.buffer.byteLength;
  }
  #block(index) {
    return this.#shift ? index >>> this.#shift : Math.floor(index / this.blockRows);
  }
  #offset(f, block) {
    const slot = f.slot + block;
    return this.#pages[slot >>> 6][slot & 63] >>> f.shift;
  }
  #read(f, block, pos) {
    const raw = f.view[this.#offset(f, block) + pos];
    return f.type === "boolean" ? raw !== 0 : raw;
  }
  get(index, name) {
    if (!valid(index, 0, this.size - 1))
      return;
    const block = this.#block(index);
    return this.#read(this.#store.layout.field(name), block, index - block * this.blockRows);
  }
  row(index) {
    if (!valid(index, 0, this.size - 1))
      return;
    const block = this.#block(index), pos = index - block * this.blockRows;
    const result = { ...this.schema };
    const fields = this.#store.layout.fields;
    for (let i = 0;i < fields.length; i++)
      result[fields[i].name] = this.#read(fields[i], block, pos);
    return Object.freeze(result);
  }
  editMany(edits) {
    const store = this.#store, { field, pages } = store.layout;
    if (!store.maximum)
      throw new TypeError("Read-only column table");
    const changes = new Map;
    let f = store.layout.fields[0];
    for (const [index, patch] of edits) {
      if (!valid(index, 0, this.size - 1))
        throw new RangeError("Invalid row index");
      if (!patch || typeof patch !== "object" || Object.getOwnPropertySymbols(patch).length)
        throw new TypeError("Invalid row patch");
      const block = this.#block(index), pos = index - block * this.blockRows;
      for (const name in patch) {
        if (!Object.hasOwn(patch, name))
          continue;
        if (f.name !== name)
          f = field(name);
        const slot = f.slot + block, value = scalar(f.type, patch[name]);
        const start = this.#offset(f, block), source = f.view, old = source[start + pos];
        let change = changes.get(slot);
        if (!change) {
          if (Object.is(value, old))
            continue;
          const length = Math.min(this.blockRows, this.size - block * this.blockRows);
          change = { f, data: source.slice(start, start + length), differences: 0, address: 0 };
          changes.set(slot, change);
        }
        if (Object.is(change.data[pos], old))
          change.differences++;
        if (Object.is(value, old))
          change.differences--;
        change.data[pos] = value;
      }
    }
    let end = store.used;
    const dirty = new Set;
    for (const [slot, change] of changes) {
      if (!change.differences) {
        changes.delete(slot);
        continue;
      }
      change.address = align(end, change.f.width);
      end = change.address + change.data.byteLength;
      dirty.add(slot >>> 6);
    }
    if (!changes.size)
      return this;
    let cursor = align(end);
    let root = cursor;
    for (const k of dirty)
      root += this.#pages[k].byteLength;
    const used = root + pages * 4;
    store.reserve(used);
    const { words } = store, directory = this.#pages.slice();
    const top = words.subarray(root / 4, used / 4);
    top.set(words.subarray(this.#root / 4, this.#root / 4 + pages));
    for (const k of dirty) {
      const old = directory[k], page = words.subarray(cursor / 4, cursor / 4 + old.length);
      page.set(old);
      directory[k] = page;
      top[k] = cursor;
      cursor += old.byteLength;
    }
    for (const [slot, { f, address, data }] of changes) {
      f.view.set(data, address / f.width);
      directory[slot >>> 6][slot & 63] = address;
    }
    const result = new ColumnTable(store, root, used, directory);
    store.used = used;
    return result;
  }
  #unchanged(pages, sum, conditions, block) {
    for (let i = -1;i < conditions.length; i++) {
      const slot = block + (i < 0 ? sum : conditions[i].f).slot;
      if (this.#pages[slot >>> 6][slot & 63] !== pages[slot >>> 6][slot & 63])
        return false;
    }
    return true;
  }
  aggregate(filters, sumColumn) {
    const { layout } = this.#store, sum = layout.field(sumColumn), values = sum.view;
    if (!Array.isArray(filters))
      throw new TypeError("Expected an array of column filters");
    const conditions = [];
    for (let i = 0, n = filters.length;i < n; i++) {
      const filter = filters[i], f = layout.field(filter.column);
      if ("eq" in filter) {
        const v = scalar(f.type, filter.eq);
        conditions.push({ f, min: v, max: v });
      } else {
        const { min, max } = filter;
        if (f.type === "boolean" || typeof min !== "number" || typeof max !== "number" || !(min <= max))
          throw new TypeError("Invalid column range");
        conditions.push({ f, min, max });
      }
    }
    const scan = this.#store.scan(sum, conditions);
    const previousPages = scan?.pages;
    if (scan) {
      if (previousPages === this.#pages)
        return { count: scan.count, total: scan.total };
      scan.pages = undefined;
    }
    const matches = conditions.length > 1 ? new Uint16Array(Math.min(this.size, this.blockRows)) : undefined;
    let count = 0, total = 0;
    for (let b = 0;b < layout.blocks; b++) {
      const before = total, previous = count;
      if (scan && previousPages && (!scan.inputs || Object.is(scan.inputs[b], total)) && this.#unchanged(previousPages, sum, conditions, b)) {
        total = scan.inputs ? scan.totals[b] : total + scan.totals[b];
        count += scan.counts[b];
        continue;
      }
      const start = this.#offset(sum, b);
      let n = Math.min(this.blockRows, this.size - b * this.blockRows);
      if (conditions.length === 1) {
        const single = this.#single(b, start, values, conditions[0], n, total);
        total = single.total;
        count += single.count;
      } else {
        if (matches) {
          n = this.#matches(b, n, conditions, matches);
          for (let j = 0;j < n; j++)
            total += values[start + matches[j]];
        } else
          for (let j = 0;j < n; j++)
            total += values[start + j];
        count += n;
      }
      if (scan) {
        scan.counts[b] = count - previous;
        if (scan.inputs)
          scan.inputs[b] = before;
        scan.totals[b] = scan.inputs ? total : total - before;
      }
    }
    if (scan) {
      scan.pages = this.#pages;
      scan.count = count;
      scan.total = total;
    }
    return { count, total };
  }
  #single(b, start, values, condition, n, total) {
    let count = 0;
    const { f, min, max } = condition, column = f.view, offset = this.#offset(f, b);
    for (let i = 0;i < n; i++) {
      const v = column[offset + i];
      if (v >= min && v <= max) {
        total += values[start + i];
        count++;
      }
    }
    return { count, total };
  }
  #matches(b, n, conditions, matches) {
    for (let k = 0;k < conditions.length && n; k++) {
      const { f, min, max } = conditions[k], column = f.view, offset = this.#offset(f, b);
      let found = 0;
      for (let j = 0;j < n; j++) {
        const i = k === 0 ? j : matches[j], v = column[offset + i];
        matches[found] = i;
        found += +(v >= min) & +(v <= max);
      }
      n = found;
    }
    return n;
  }
  descriptor({ copy = !this.#store.shared } = {}) {
    const { memory, shared } = this.#store;
    if (!copy && !shared)
      throw new TypeError("Copy required for private memory");
    const transport = copy ? { copy: new Uint8Array(memory.buffer, 0, this.usedBytes).slice() } : { memory };
    return { format: FORMAT, schema: this.schema, rows: this.size, blockRows: this.blockRows, root: this.#root, used: this.usedBytes, ...transport };
  }
  static attach(descriptor) {
    const { format, schema, rows, blockRows, memory, copy, root, used } = descriptor;
    if (format !== FORMAT || memory === undefined === (copy === undefined))
      throw new TypeError("Invalid column descriptor");
    const layout = shape(schema, rows, blockRows);
    if (!valid(used, layout.used, LIMIT))
      throw new RangeError("Invalid column prefix");
    if (copy !== undefined) {
      if (typedArrayTag.call(copy) !== "Uint8Array" || typedArrayLength.call(copy) !== used)
        throw new RangeError("Invalid column copy");
      const pages = Math.ceil(used / PAGE);
      const local = new WebAssembly.Memory({ initial: pages, maximum: pages });
      new Uint8Array(local.buffer, 0, used).set(copy);
      return ColumnTable.#attach(new Store(layout, local), root, used);
    }
    if (!(memory instanceof WebAssembly.Memory) || typeof SharedArrayBuffer === "undefined" || !(memory.buffer instanceof SharedArrayBuffer))
      throw new TypeError("Invalid shared column memory");
    return ColumnTable.#attach(new Store(layout, memory), root, used);
  }
  static #attach(store, root, used) {
    const { pages, slots, fields, blocks, blockRows, rows } = store.layout;
    if (!valid(used, store.layout.used, LIMIT) || !valid(root, 8, used) || root % 4 || root + pages * 4 !== used)
      throw new RangeError("Invalid column root");
    if (used > store.words.byteLength)
      store.refresh();
    const { words } = store;
    if (used > words.byteLength)
      throw new RangeError("Invalid column prefix");
    const directory = [];
    for (let k = 0;k < pages; k++) {
      const address = words[root / 4 + k], length = Math.min(SLOTS, slots - k * SLOTS);
      if (address < 8 || address % 4 || address + length * 4 > root)
        throw new RangeError("Invalid directory page");
      const page = words.slice(address / 4, address / 4 + length);
      for (let i = 0;i < length; i++) {
        const slot = k * SLOTS + i, { width } = fields[Math.floor(slot / blocks)];
        const count = Math.min(blockRows, rows - slot % blocks * blockRows);
        if (page[i] < 8 || page[i] % width || page[i] + count * width > address)
          throw new RangeError("Invalid column block");
      }
      directory.push(page);
    }
    return new ColumnTable(store, root, used, directory);
  }
  attachRevision(root, used) {
    const store = this.#store;
    if (store.maximum || !store.shared)
      throw new TypeError("Shared reader required");
    return ColumnTable.#attach(store, root, used);
  }
}
function openPublisher(table) {
  const full = Object.freeze(table.descriptor({ copy: false })), session = globalThis.crypto.randomUUID();
  return Object.freeze({
    initial: () => ({ session, full }),
    publish(next) {
      const { memory, schema, root, used } = next.descriptor({ copy: false });
      if (memory !== full.memory || schema !== full.schema)
        throw new TypeError("New column handshake required");
      return { session, root, used };
    }
  });
}
function openReader(initial) {
  const { session, full } = initial;
  if (typeof session !== "string" || !session || !full?.memory)
    throw new TypeError("Full column handshake required");
  let current = ColumnTable.attach(full);
  return Object.freeze({
    get snapshot() {
      return current;
    },
    accept(message) {
      if (!Object.hasOwn(message, "session") || message.session !== session || Reflect.ownKeys(message).length !== 3 || !Object.hasOwn(message, "root") || !Object.hasOwn(message, "used"))
        throw new TypeError("Invalid column publication");
      return current = current.attachRevision(message.root, message.used);
    }
  });
}
export {
  ColumnTable,
  openPublisher,
  openReader
};
