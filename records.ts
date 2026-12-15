/** Fixed-layout records in immutable, independently publishable hash tables. */
export type RecordScalar = 'string' | 'boolean' | 'uint32' | 'int32' | 'float64';
export type RecordField = RecordScalar | RecordSchema | readonly [RecordField] | readonly ['nullable', RecordField];
export interface RecordSchema { readonly [key: string]: RecordField; }
export type RecordValue<F extends RecordField> =
  RecordField extends F ? unknown : F extends 'string' ? string : F extends 'boolean' ? boolean : F extends RecordScalar ? number :
  F extends readonly ['nullable', infer C extends RecordField] ? RecordValue<C> | null :
  F extends readonly [infer C extends RecordField] ? readonly RecordValue<C>[] :
  F extends RecordSchema ? { readonly [K in keyof F]: RecordValue<F[K]> } : never;
export type RecordSelection<F extends RecordField> =
  RecordField extends F ? unknown : F extends RecordSchema ? RecordView<F> :
  F extends readonly ['nullable', infer C extends RecordField] ? RecordSelection<C> | null :
  F extends readonly [infer C extends RecordField] ? RecordArrayView<C> : RecordValue<F>;
export interface RecordView<S extends RecordSchema> {
  get<K extends keyof S & string>(key: K): RecordSelection<S[K]>;
  equals<K extends keyof S & string>(key: K, expected: RecordValue<S[K]> & (string | number | boolean | null)): boolean;
  toObject(): RecordValue<S>;
}
export interface RecordArrayView<F extends RecordField> {
  readonly length: number;
  at(index: number): RecordSelection<F> | undefined;
  toArray(): readonly RecordValue<F>[];
}
export interface RecordDescriptor<S extends RecordSchema> {
  readonly format: 'zerocopy/records-v1';
  readonly schema: S;
  readonly copy: boolean;
  readonly layers: readonly (SharedArrayBuffer | ArrayBuffer)[];
}

type Field = {
  kind: RecordScalar | 'record' | 'array' | 'nullable';
  name: string;
  offset: number;
  width: number;
  fields?: Field[];
  lookup?: Map<string, Field>;
  item?: Field;
};
const FORMAT = 'zerocopy/records-v1', MAGIC = 0x3152435a, HEADER = 6;
const LIMIT = 0x1fffffff, DELETED = 0x80000000, MAX_LAYERS = 32;
const INTERNED = 0x80000000;
const CACHE_WORDS = 512 * 1024;
const enumerable = Object.prototype.propertyIsEnumerable;
const invalid = () => new TypeError('Invalid RecordMap snapshot');
function plain(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function compile(schema: RecordSchema) {
  let count = 0;
  function walk(spec: RecordField, name: string, offset: number, depth: number): Field {
    if (++count > 2048 || depth > 32) throw new RangeError('Record schema is too large or recursive');
    if (typeof spec === 'string') {
      if (!['string', 'boolean', 'uint32', 'int32', 'float64'].includes(spec)) throw new TypeError('Invalid field type: ' + spec);
      return { kind: spec, name, offset, width: spec === 'float64' ? 2 : 1 };
    }
    if (Array.isArray(spec)) {
      const nullable = spec.length === 2 && spec[0] === 'nullable';
      if (!nullable && spec.length !== 1) throw new TypeError('Expected [item] or ["nullable", item]');
      const item = walk(spec[nullable ? 1 : 0], name, 0, depth + 1);
      return { kind: nullable ? 'nullable' : 'array', name, offset, width: nullable ? 1 + item.width : 1, item };
    }
    if (!plain(spec) || Object.getOwnPropertySymbols(spec).length) throw new TypeError('Invalid record schema');
    const fields: Field[] = [], lookup = new Map<string, Field>();
    let width = 0;
    for (const key of Object.keys(spec)) {
      const child = walk(spec[key] as RecordField, key, width, depth + 1);
      fields.push(child); lookup.set(key, child); width += child.width;
    }
    if (!width) throw new TypeError('Empty record schema');
    return { kind: 'record', name, offset, width, fields, lookup };
  }
  // Reconstruct from the compiled fields. Never keep the input or call its getters twice.
  function describe(field: Field): RecordField {
    if (field.kind === 'record') return Object.freeze(Object.fromEntries(field.fields!.map(f => [f.name, describe(f)])));
    if (field.kind === 'array') return Object.freeze([describe(field.item!)] as const);
    if (field.kind === 'nullable') return Object.freeze(['nullable', describe(field.item!)] as const);
    return field.kind;
  }
  const root = walk(schema, '', 0, 0);
  if (root.kind !== 'record') throw new TypeError('Expected a record schema');
  const shape = describe(root) as RecordSchema, signature = JSON.stringify(shape);
  return { root, shape, signature, start: HEADER + 1 + Math.ceil(signature.length / 2), stride: root.width + 1 };
}
type Layout = ReturnType<typeof compile>;
function checkKey(key: string) {
  if (typeof key !== 'string') throw new TypeError('RecordMap keys must be strings');
}
function hash(key: string) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return h >>> 0;
}
function capacity(count: number) {
  return 2 ** Math.ceil(Math.log2(2 * count));
}
const remove = Symbol('delete');
type Changes = Map<string, unknown>;

// All offsets are in 32-bit words. A row has a key pointer and fixed-size
// inline fields. Strings and variable arrays live after the last row.
class Writer {
  words: Uint32Array;
  text: Uint16Array;
  view: DataView;
  used: number;
  readonly strings = new Map<string, number>();
  constructor(fixed: number, count: number) {
    if (fixed > LIMIT) throw new RangeError('RecordMap layer too large');
    this.used = fixed;
    this.words = new Uint32Array(Math.min(LIMIT, fixed + 24 * count));
    this.text = new Uint16Array(this.words.buffer);
    this.view = new DataView(this.words.buffer);
  }
  reserve(n: number) {
    const start = this.used;
    this.used += n;
    if (this.used > this.words.length) {
      if (this.used > LIMIT) throw new RangeError('RecordMap layer too large');
      const next = new Uint32Array(Math.max(this.used, Math.min(LIMIT, this.words.length * 2)));
      next.set(this.words);
      this.words = next;
      this.text = new Uint16Array(next.buffer);
      this.view = new DataView(next.buffer);
    }
    return start;
  }
  string(value: string, at = this.reserve(1 + Math.ceil(value.length / 2))) {
    this.words[at] = value.length;
    const start = 2 * (at + 1);
    for (let i = 0; i < value.length; i++) this.text[start + i] = value.charCodeAt(i);
    return at;
  }
  put(field: Field, p: number, value: any): void {
    switch (field.kind) {
      case 'record': {
        if (!plain(value)) break;
        const keys = Object.keys(value), fields = field.fields!;
        if (keys.length !== fields.length || Object.getOwnPropertySymbols(value).length) break;
        for (let i = 0; i < fields.length; i++) {
          const child = fields[i];
          if (keys[i] !== child.name && !enumerable.call(value, child.name)) throw new TypeError('Missing field ' + child.name);
          this.put(child, p + child.offset, value[child.name]);
        }
        return;
      }
      case 'array': {
        if (!Array.isArray(value)) break;
        const item = field.item!, n = value.length;
        // Sparse inputs must fail before reserving space for all missing items.
        if (Object.keys(value).length !== n || Object.getOwnPropertySymbols(value).length) break;
        const base = this.reserve(1 + n * item.width);
        this.words[p] = base; this.words[base] = n;
        for (let i = 0; i < n; i++) {
          if (!Object.hasOwn(value, i)) throw new TypeError('Sparse record array');
          this.put(item, base + 1 + i * item.width, value[i]);
        }
        return;
      }
      case 'nullable':
        if (value !== null) { this.words[p] = 1; this.put(field.item!, p + 1, value); }
        return;
      case 'string': {
        if (typeof value !== 'string') break;
        // Only repeated strings benefit from a reader cache. Tag the length
        // on the second occurrence, so the first reader can also reuse it.
        const small = value.length <= 128;
        const known = small ? this.strings.get(value) : undefined;
        if (known !== undefined) {
          this.words[known] |= INTERNED;
          this.words[p] = known;
        } else {
          const address = this.string(value);
          if (small && this.strings.size < 1024) this.strings.set(value, address);
          this.words[p] = address;
        }
        return;
      }
      case 'boolean':
        if (typeof value !== 'boolean') break;
        this.words[p] = +value; return;
      case 'float64':
        if (typeof value !== 'number') break;
        this.view.setFloat64(p * 4, value, true); return;
      case 'int32': case 'uint32':
        if (typeof value !== 'number') break;
        if (value !== (field.kind === 'int32' ? value | 0 : value >>> 0)) throw new RangeError('Out of range: ' + field.name);
        this.words[p] = value; return;
    }
    throw new TypeError('Invalid ' + field.kind + ' at ' + (field.name || 'record root'));
  }
}

function encode(layout: Layout, changes: Changes, size: number) {
  const count = changes.size, cap = capacity(count), mask = cap - 1;
  let p = layout.start + cap;
  const writer = new Writer(p + count * layout.stride, count);
  writer.string(layout.signature, HEADER);
  for (const [key, value] of changes) {
    let i = hash(key) & mask;
    while (writer.words[layout.start + i]) i = (i + 1) & mask;
    writer.words[layout.start + i] = p;
    const keyPtr = writer.string(key);
    writer.words[p] = value === remove ? keyPtr | DELETED : keyPtr;
    if (value !== remove) writer.put(layout.root, p + 1, value);
    p += layout.stride;
  }
  writer.words.set([MAGIC, writer.used, count, size, cap, layout.stride]);
  const buffer = typeof SharedArrayBuffer === 'function' ? new SharedArrayBuffer(writer.used * 4) : new ArrayBuffer(writer.used * 4);
  new Uint32Array(buffer).set(writer.words.subarray(0, writer.used));
  return new Layer(layout, buffer);
}

class Layer {
  readonly words: Uint32Array;
  readonly text: Uint16Array;
  readonly view: DataView;
  readonly mask: number;
  readonly count: number;
  readonly size: number;
  readonly rows: number;
  readonly tail: number;
  readonly decoded = new Map<string, unknown>();
  cacheRemaining = CACHE_WORDS;
  readonly strings = new Map<number, string>();
  constructor(readonly layout: Layout, readonly buffer: ArrayBufferLike) {
    if (buffer.byteLength % 4 || buffer.byteLength < layout.start * 4 || buffer.byteLength > LIMIT * 4) throw invalid();
    const w = this.words = new Uint32Array(buffer);
    this.text = new Uint16Array(buffer);
    this.view = new DataView(buffer);
    this.count = w[2]; this.size = w[3]; this.mask = w[4] - 1;
    this.rows = layout.start + w[4];
    this.tail = this.rows + this.count * layout.stride;
    if (w[0] !== MAGIC || w[1] !== w.length || !this.count || w[4] !== capacity(this.count) ||
      w[5] !== layout.stride || this.tail > w.length || !this.matches(HEADER, layout.signature)) throw invalid();
  }
  matches(ptr: number, key: string): boolean {
    if ((this.words[ptr] & ~INTERNED) !== key.length || ptr >= this.words.length) return false;
    const start = 2 * (ptr + 1);
    for (let i = 0; i < key.length; i++) if (this.text[start + i] !== key.charCodeAt(i)) return false;
    return true;
  }
  find(key: string, h: number) {
    const mask = this.mask;
    let i = h & mask;
    for (let probes = 0; probes <= this.count; probes++) {
      const p = this.words[this.layout.start + i];
      if (!p) return 0;
      if (p < this.rows || p >= this.tail || (p - this.rows) % this.layout.stride) throw invalid();
      const ptr = this.words[p] & ~DELETED;
      if (ptr < this.tail || ptr >= this.words.length) throw invalid();
      if (this.matches(ptr, key)) return p;
      i = (i + 1) & mask;
    }
    throw invalid();
  }
  string(p: number): string {
    const raw = this.words[p], n = raw & ~INTERNED;
    if (p < this.tail || p + 1 + Math.ceil(n / 2) > this.words.length || raw === undefined) throw invalid();
    const known = raw & INTERNED ? this.strings.get(p) : undefined;
    if (known !== undefined) return known;
    const end = (p + 1) * 2 + n;
    let result = '';
    for (let i = end - n; i < end; i += 8192) result += String.fromCharCode.apply(null, this.text.subarray(i, Math.min(end, i + 8192)) as any);
    if ((raw & INTERNED) && n <= 128 && this.strings.size < 1024) this.strings.set(p, result);
    return result;
  }
  array(field: Field, p: number) {
    const base = this.words[p];
    if (base < this.tail || base >= this.words.length || base + 1 + this.words[base] * field.item!.width > this.words.length) throw invalid();
    return base;
  }
  read(field: Field, p: number, view: boolean): any {
    const raw = this.words[p];
    switch (field.kind) {
      case 'string': return this.string(raw);
      case 'uint32': return raw;
      case 'int32': return raw | 0;
      case 'float64': return this.view.getFloat64(p * 4, true);
      case 'boolean': return raw !== 0;
      case 'nullable': return raw ? this.read(field.item!, p + 1, view) : null;
      case 'array': {
        const base = this.array(field, p), item = field.item!, n = this.words[base];
        if (view) return new ListView(this, item, base, n);
        const values = new Array(n);
        for (let i = 0; i < n; i++) values[i] = this.read(item, base + 1 + i * item.width, false);
        return Object.freeze(values);
      }
      case 'record': {
        if (view) return new View(this, field, p);
        const value: Record<string, unknown> = {};
        for (const child of field.fields!) {
          const part = this.read(child, p + child.offset, false);
          if (child.name === '__proto__') Object.defineProperty(value, child.name, { value: part, enumerable: true });
          else value[child.name] = part;
        }
        return Object.freeze(value);
      }
    }
  }
}

class View {
  readonly #layer: Layer;
  readonly #field: Field;
  readonly #p: number;
  constructor(layer: Layer, field: Field, p: number) {
    this.#layer = layer; this.#field = field; this.#p = p;
  }
  get(key: string) {
    const f = this.#field.lookup!.get(key);
    if (f) return this.#layer.read(f, this.#p + f.offset, true);
  }
  equals(key: string, expected: unknown) {
    let f = this.#field.lookup!.get(key);
    if (!f) return false;
    let p = this.#p + f.offset;
    while (f.kind === 'nullable') {
      if (!this.#layer.words[p++]) return expected === null;
      f = f.item!;
    }
    if (f.kind === 'string') return typeof expected === 'string' && this.#layer.matches(this.#layer.words[p], expected);
    return f.kind !== 'array' && f.kind !== 'record' && this.#layer.read(f, p, false) === expected;
  }
  toObject() { return this.#layer.read(this.#field, this.#p, false); }
}
class ListView {
  readonly #layer: Layer;
  readonly #item: Field;
  readonly #base: number;
  constructor(layer: Layer, item: Field, base: number, readonly length: number) {
    this.#layer = layer; this.#item = item; this.#base = base;
    Object.freeze(this);
  }
  at(i: number) {
    if (Number.isInteger(i) && i >= 0 && i < this.length) return this.#layer.read(this.#item, this.#base + 1 + i * this.#item.width, true);
  }
  toArray() {
    return Object.freeze(Array.from({ length: this.length }, (_, i) => this.#layer.read(this.#item, this.#base + 1 + i * this.#item.width, false)));
  }
}

/**
 * Immutable string-keyed map of schema-checked records. Shared descriptors
 * grant access to the buffers and are intended only for trusted workers.
 * Iteration order is unspecified. No internal snapshot depends on another
 * JavaScript map remaining alive.
 */
export class RecordMap<S extends RecordSchema> implements Iterable<[string, RecordValue<S>]> {
  readonly #layout: Layout;
  readonly #layers: readonly Layer[]; // newest first
  readonly size: number;
  readonly readOnly: boolean;
  readonly schema: S;

  private constructor(layout: Layout, layers: Layer[], readOnly = false) {
    this.#layout = layout; this.#layers = layers;
    this.schema = layout.shape as S;
    this.size = layers[0]?.size ?? 0;
    this.readOnly = readOnly;
    Object.freeze(this);
  }
  static from<const S extends RecordSchema>(schema: S, entries: Iterable<readonly [string, NoInfer<RecordValue<S>>]> = []): RecordMap<S> {
    return new RecordMap<S>(compile(schema), []).setMany(entries);
  }
  static fromWorkerData<S extends RecordSchema>(data: RecordDescriptor<S>): RecordMap<S> {
    if (!data || data.format !== FORMAT || typeof data.copy !== 'boolean' ||
      !Array.isArray(data.layers) || data.layers.length > MAX_LAYERS) throw invalid();
    const layout = compile(data.schema), layers: Layer[] = [];
    let size = 0;
    for (let i = data.layers.length - 1; i >= 0; i--) {
      const buffer = data.layers[i];
      if (data.copy ? !(buffer instanceof ArrayBuffer) :
        typeof SharedArrayBuffer !== 'function' || !(buffer instanceof SharedArrayBuffer)) throw invalid();
      const layer = new Layer(layout, data.copy ? buffer.slice(0) : buffer);
      if (Math.abs(layer.size - size) > layer.count || (!layers.length && layer.size !== layer.count)) throw invalid();
      size = layer.size;
      layers.push(layer);
    }
    return new RecordMap<S>(layout, layers.reverse(), true);
  }
  toWorkerData({ copy = false }: { copy?: boolean; } = {}): RecordDescriptor<S> {
    if (typeof copy !== 'boolean') throw new TypeError('Expected a boolean copy option');
    const layers = this.#layers.map(({ buffer }) => {
      if (copy) return new Uint8Array(buffer).slice().buffer;
      if (typeof SharedArrayBuffer !== 'function' || !(buffer instanceof SharedArrayBuffer)) {
        throw new Error('Shared memory unavailable. Request a copy explicitly.');
      }
      return buffer;
    });
    return { format: FORMAT, schema: this.schema, layers, copy };
  }
  has(key: string): boolean {
    checkKey(key);
    const h = hash(key);
    for (const layer of this.#layers) {
      const p = layer.find(key, h);
      if (p) return !(layer.words[p] & DELETED);
    }
    return false;
  }
  get(key: string): RecordValue<S> | undefined {
    checkKey(key);
    let h: number | undefined;
    for (const layer of this.#layers) {
      const hit = layer.decoded.get(key);
      if (hit !== undefined) return hit as RecordValue<S>;
      const p = layer.find(key, h ??= hash(key));
      if (!p) continue;
      if (layer.words[p] & DELETED) return undefined;
      const value = layer.read(this.#layout.root, p + 1, false);
      // Each key starts its row's variable data. Limit retention by both
      // entry count and encoded footprint, even for very large arrays.
      if (layer.decoded.size < 2048 && layer.cacheRemaining > 0) {
        const next = p + this.#layout.stride;
        const end = next === layer.tail ? layer.words.length : layer.words[next] & ~DELETED;
        const cost = this.#layout.stride + end - layer.words[p];
        if (cost > 0 && cost <= layer.cacheRemaining) {
          layer.decoded.set(key, value);
          layer.cacheRemaining -= cost;
        }
      }
      return value;
    }
  }
  getView(key: string): RecordView<S> | undefined {
    checkKey(key);
    const h = hash(key);
    for (const layer of this.#layers) {
      const p = layer.find(key, h);
      if (p) return layer.words[p] & DELETED ? undefined : new View(layer, this.#layout.root, p + 1);
    }
  }
  #writable() {
    if (this.readOnly) throw new Error('Attached RecordMap snapshots are read-only');
  }
  set(key: string, value: RecordValue<S>): RecordMap<S> {
    return this.setMany([[key, value]]);
  }
  setMany(entries: Iterable<readonly [string, RecordValue<S>]>): RecordMap<S> {
    this.#writable();
    const changes: Changes = new Map();
    for (const [key, value] of entries) { checkKey(key); changes.set(key, value); }
    let size = this.size;
    if (!size) size = changes.size;
    else for (const key of changes.keys()) if (!this.has(key)) size++;
    return this.#write(changes, size);
  }
  delete(key: string): RecordMap<S> { return this.deleteMany([key]); }
  deleteMany(keys: Iterable<string>): RecordMap<S> {
    this.#writable();
    const changes: Changes = new Map();
    for (const key of keys) if (this.has(key)) changes.set(key, remove);
    return this.#write(changes, this.size - changes.size);
  }
  #write(changes: Changes, size: number): RecordMap<S> {
    if (!changes.size) return this;
    if (!size) return new RecordMap<S>(this.#layout, []);
    // Merge similarly sized runs, newest value first. Keep tombstones until
    // every older layer has participated, otherwise a deleted key could return.
    let n = 0;
    for (const layer of this.#layers) {
      if (this.#layers.length < MAX_LAYERS && layer.count > 2 * changes.size) break;
      n++;
      for (let p = layer.rows; p < layer.tail; p += this.#layout.stride) {
        const address = layer.words[p], key = layer.string(address & ~DELETED);
        if (!changes.has(key)) changes.set(key, address & DELETED ? remove : layer.read(this.#layout.root, p + 1, false));
      }
    }
    if (n === this.#layers.length && changes.size > size) {
      for (const [key, value] of changes) if (value === remove) changes.delete(key);
    }
    return new RecordMap<S>(this.#layout, [encode(this.#layout, changes, size), ...this.#layers.slice(n)]);
  }
  compact(): RecordMap<S> {
    this.#writable();
    if (this.#layers.length < 2) return this;
    return new RecordMap<S>(this.#layout, [encode(this.#layout, new Map(this), this.size)]);
  }
  *keys(): IterableIterator<string> {
    const seen = new Set<string>();
    for (const layer of this.#layers) {
      for (let p = layer.rows; p < layer.tail; p += this.#layout.stride) {
        const address = layer.words[p], key = layer.string(address & ~DELETED);
        if (seen.has(key)) continue;
        seen.add(key);
        if (!(address & DELETED)) yield key;
      }
    }
  }
  *entries(): IterableIterator<[string, RecordValue<S>]> {
    for (const key of this.keys()) yield [key, this.get(key)!];
  }
  *values(): IterableIterator<RecordValue<S>> {
    for (const key of this.keys()) yield this.get(key)!;
  }
  [Symbol.iterator]() { return this.entries(); }
}
