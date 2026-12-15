import { memoryDescriptor, NATIVE_LITTLE_ENDIAN, typedArrayBuffer, typedArrayOffset, typedArrayTag } from './memory';
import { ReadCache } from './read-cache';
import { decodeUtf8, encodeUtf8ForWrite } from './utf8';
import { loadWasm } from './wasm-utils';
import { structureRegistry } from './codec';
import { parseNestedType } from './types';
import { freezeParsedJSON } from './freeze-json';
export { freezeJSON } from './freeze-json';

const module = new WebAssembly.Module(loadWasm('persistent-core.wasm') as BufferSource);
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
const arrayMap = Array.prototype.map;
const arraySpecies = Object.getOwnPropertyDescriptor(Array, Symbol.species)?.get;
let nextId = 0;
const MAX_DECODED_RECORDS = 2048;
const MAX_DECODED_BYTES = 2 * 1024 * 1024;
const PRESENT = Symbol("present; primitive value not decoded");
type Primitive = string | number | boolean | typeof PRESENT;
function primitiveCode(type: string): number {
  return type === 'number' ? 2 : type === 'string' ? 1 : type === 'boolean' ? 3 : 0;
}
function valueBytes(value?: Primitive): number {
  return value === undefined ? 0 : typeof value === 'string' ? value.length * 2 : 8;
}
interface DecodedRecord { value: unknown; jsonLength: number }
const realmId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
export const FORMAT_VERSION = 4;
export const HEAP_START = 65536;
const WRITE_STAGE = 16384;
const STAGE_BYTES = HEAP_START - WRITE_STAGE;
export const MAX_SIZE = 0x3fffffff;

const toWellFormed = (String.prototype as { toWellFormed?: (this: string) => string }).toWellFormed;
export function normalizeKey(key: string): string {
  if (typeof key !== 'string') throw new TypeError('Map keys must be strings');
  // Use TextEncoder's replacement semantics when deduplicating keys. The
  // Unicode-mode fallback matches lone surrogates and skips valid pairs.
  return toWellFormed ? toWellFormed.call(key) : key.replace(/[\ud800-\udfff]/gu, '\ufffd');
}

function nonAsciiBytes(text: string): Uint8Array | undefined {
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) > 127) return encoder.encode(text);
}

// Copy and hash the same UTF-8 bytes. ASCII strings need no temporary buffer.
function writeKey(dest: Uint8Array, start: number, key: string, encoded: Uint8Array | undefined): number {
  const length = encoded?.length ?? key.length;
  let hash = 2166136261;
  for (let i = 0; i < length; i++) {
    const c = encoded ? encoded[i] : key.charCodeAt(i);
    dest[start + i] = c;
    hash = Math.imul(hash ^ c, 16777619);
  }
  return hash >>> 0;
}

// An ASCII prefix is already in the writer stage. For short suffixes,
// three bytes per UTF-16 unit bounds even malformed input. A surrogate
// pair uses two units and only four bytes. Larger inputs use the host codec.
function stageUtf8(text: string, index: number, out: Uint8Array, start: number, limit: number): number {
  const remaining = text.length - index;
  if (remaining > 64 || index + 3 * remaining > limit) {
    const bytes = encodeUtf8ForWrite(encoder, text);
    if (bytes.length > limit) return -1;
    out.set(bytes, start);
    return bytes.length;
  }
  let p = start + index;
  for (; index < text.length; index++) {
    let cp = text.codePointAt(index)!;
    if (cp < 128) { out[p++] = cp; continue; }
    if (cp < 0x800) out[p++] = 0xc0 | (cp >>> 6);
    else {
      if (cp > 0xffff) {
        index++;
        out[p++] = 0xf0 | (cp >>> 18);
        out[p++] = 0x80 | ((cp >>> 12) & 63);
      } else {
        if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
        out[p++] = 0xe0 | (cp >>> 12);
      }
      out[p++] = 0x80 | ((cp >>> 6) & 63);
    }
    out[p++] = 0x80 | (cp & 63);
  }
  return p - start;
}

export function hashBytes(bytes: Uint8Array): number {
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 16777619);
  return h >>> 0;
}
export function popcount(x: number): number {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}
export function vectorDepth(size: number): number {
  let depth = 0, capacity = 32;
  while (size > capacity) { capacity *= 32; depth++; }
  return depth;
}
export function validIndex(index: number, size: number): boolean { return typeof index === 'number' && (index >>> 0) === index && index < size; }
export function validListRange(start: number, end: number, size: number): boolean {
  return Number.isInteger(start) && Number.isInteger(end) && start >= 0 && start <= end && end <= size;
}
function checkedNumber(value: unknown): number {
  if (typeof value !== 'number') throw new TypeError('Expected a number');
  return value;
}
export function checkedSize(size: number): number {
  if (typeof size !== 'number' || (size >>> 0) !== size || size > MAX_SIZE) throw new RangeError(`Size must be between 0 and ${MAX_SIZE}`);
  return size;
}
export function arenaOf(snapshot: object): Arena {
  return Snapshot.owner(snapshot as Snapshot);
}
/** In-order walk over immutable block addresses. The stack is local to each reader. */
export function* blockNodes(view: DataView, root: number, reverse: boolean): Generator<number> {
  const stack: number[] = [], first = reverse ? 4 : 0, second = reverse ? 0 : 4;
  let node = root;
  while (node || stack.length) {
    while (node) { stack.push(node); node = view.getUint32(node + first, true); }
    node = stack.pop()!;
    yield node;
    node = view.getUint32(node + second, true);
  }
}

export abstract class Snapshot {
  readonly #owner: Arena;
  protected constructor(arena: Arena) { this.#owner = arena; }
  static owner(snapshot: Snapshot): Arena { return snapshot.#owner; }
  protected get arena(): Arena { return this.#owner; }
}

/** Each collection module owns a lazy default. Replacing it updates the legacy
 * live bindings without changing the owner of any existing snapshot. */
export function createDefaultArena(publish: (memory: WebAssembly.Memory, buffer: SharedArrayBuffer) => void) {
  let current: Arena | undefined;
  function use(arena: Arena): Arena {
    current = arena;
    publish(arena.memory, arena.memory.buffer as unknown as SharedArrayBuffer);
    return arena;
  }
  function defaultArena(): Arena { return current ?? use(new Arena()); }
  return {
    defaultArena,
    reset(): void { use(new Arena()); },
    getUsedBytes(): number { return current ? current.used - HEAP_START : 0; },
    getAllocState() { return defaultArena().state(); },
    getBufferCopy(): Uint8Array { return defaultArena().copy(); },
    getBuffer(): SharedArrayBuffer { return defaultArena().memory.buffer as unknown as SharedArrayBuffer; },
    attachToMemory(memory: WebAssembly.Memory, state?: { heapEnd: number }): void {
      use(new Arena({ memory, used: state?.heapEnd, readOnly: true }));
    },
    attachToBufferCopy(copy: Uint8Array, state: { heapEnd: number }): void {
      use(new Arena({ copy, used: state.heapEnd, readOnly: true }));
    },
  };
}

export interface ArenaRegistry { readonly arenas: Map<string, Arena>; readonly members: Arena[]; shared: boolean }
// Registry metadata belongs to the shared lookup, not every Arena. Keeping one
// dependency field preserves the layout of the ordinary read-cache fields.
const arenaRegistries = new WeakMap<Map<string, Arena>, ArenaRegistry>();
export function createArenaRegistry(arenas: Map<string, Arena>): ArenaRegistry {
  const registry = { arenas, members: [] as Arena[], shared: true };
  arenaRegistries.set(arenas, registry);
  return registry;
}

// A renewed publication can carry a distinct JS wrapper for the producer's
// memory. IDs and addresses select candidates; only identical bytes qualify.
function sameRecordBytes(bytes: Uint8Array, oldBytes: Uint8Array, words: Uint32Array, oldWords: Uint32Array, start: number, length: number): boolean {
  const end = start + length;
  if (end > bytes.length || end > oldBytes.length) return false;
  // Both records start at the same address. Compare the unaligned edges as
  // bytes and use native 32-bit loads for the aligned middle.
  let p = start;
  while (p < end && (p & 3)) {
    if (bytes[p] !== oldBytes[p]) return false;
    p++;
  }
  for (; p + 4 <= end; p += 4) if (words[p >>> 2] !== oldWords[p >>> 2]) return false;
  for (; p < end; p++) if (bytes[p] !== oldBytes[p]) return false;
  return true;
}

/** A single-writer, append-only allocation lifetime. Published bytes never change.
 * Reset is implemented by replacing the Arena, not by reusing its addresses.
 * Attached arenas are read-only: their allocator and scratch cannot race a writer.
 */
export class Arena {
  readonly memory: WebAssembly.Memory;
  readonly wasm: any;
  readonly #nativeWasm: any;
  readonly id: string;
  readonly readOnly: boolean;
  private dependencyLookup = new Map<string, Arena>();
  // Worker payloads share one lookup. Preserve the distinct, self-excluding Map
  // exposed to internal callers without eagerly building an all-to-all graph.
  get dependencies(): Map<string, Arena> {
    const registry = arenaRegistries.get(this.dependencyLookup);
    if (registry) {
      // Observing a mutable map opens the otherwise closed attachment graph.
      // Preserve ordinary DFS precedence if callers subsequently extend it.
      registry.shared = false;
      const dependencies = new Map<string, Arena>();
      for (const [id, arena] of registry.arenas) if (arena !== this) dependencies.set(id, arena);
      this.dependencyLookup = dependencies;
    }
    return this.dependencyLookup;
  }
  /** Internal transport traversal must not materialize attachment maps. */
  get transportDependencies(): ReadonlyMap<string, Arena> { return this.dependencyLookup; }
  get sharedDependencyMembers(): readonly Arena[] | undefined {
    const registry = arenaRegistries.get(this.dependencyLookup);
    return registry?.shared ? registry.members : undefined;
  }
  get hasSharedDependencies(): boolean { return this.sharedDependencyMembers !== undefined; }
  writeHead = 0;
  writeSize = 0;
  writeCount = 0;
  private buffer: ArrayBufferLike;
  private bytes: Uint8Array;
  private view: DataView;
  // A dequeue only advances the logical front. Resolve the shared vector
  // path once per 32 values, leaving each queue handle and its forks compact.
  private frontRoot = 0;
  private frontDepth = 0;
  private frontBlock = -1;
  private frontLeaf = 0;
  queueValue(root: number, depth: number, index: number): number {
    if (this.wasm !== this.#nativeWasm) return this.wasm.vecGet(root, depth, index);
    const block = index >>> 5;
    if (root !== this.frontRoot || block !== this.frontBlock || depth !== this.frontDepth) {
      const leaf = this.wasm.vecLeaf(root, depth, index) >>> 0;
      if (leaf + 256 > this.view.byteLength) this.refresh();
      this.frontLeaf = leaf; this.frontBlock = block; this.frontRoot = root; this.frontDepth = depth;
    }
    return this.view.getFloat64(this.frontLeaf + (index & 31) * 8, true);
  }
  // A 16 KiB table caches immutable block ranges. Check the root and the
  // exact logical interval because insertions can shift or split blocks.
  private treeBlocks?: Uint32Array;
  private lastHead = 0;
  blockValue(root: number, index: number): number {
    const wasm = this.wasm;
    if (wasm !== this.#nativeWasm) return wasm.blockGet(root, index);
    const blocks = this.treeBlocks, slot = (((index >>> 5) ^ (root >>> 3)) & 1023) * 4;
    if (blocks && blocks[slot] === root) {
      const local = index - blocks[slot + 1];
      if ((local >>> 0) < blocks[slot + 2]) return this.view.getFloat64(blocks[slot + 3] + local * 8, true);
    }
    return this.loadBlock(root, index, slot);
  }
  private loadBlock(root: number, index: number, slot: number): number {
    if (!this.treeBlocks && root !== this.lastHead) {
      this.lastHead = root;
      return this.wasm.blockGet(root, index);
    }
    const view = this.dv;
    // The low word identifies the node, and the high word is the offset within it.
    const run = this.wasm.blockSpan(root, index);
    const node = run >>> 0, local = Math.floor(run / 0x100000000);
    const address = view.getUint32(node + 16, true);
    const blocks = this.treeBlocks ??= new Uint32Array(4096);
    blocks[slot] = root;
    blocks[slot + 1] = index - local;
    blocks[slot + 2] = view.getUint32(node + 20, true);
    blocks[slot + 3] = address;
    return view.getFloat64(address + local * 8, true);
  }
  private reads: ReadCache | undefined;
  // The second immutable batch can borrow the unused address-cache budget.
  private batch?: { root: number; code: number; values: Map<string, Primitive> };
  private prefixRoot = 0;
  private prefixBits = 8;
  private prefixChildren: Uint32Array | undefined;
  private prefixValid: Uint32Array | undefined;
  private lastReadAscii = true;
  private seenNumbers?: Uint32Array;
  // Match repeated primitive writes without creating a read cache for a writer.
  // The one retained key belongs to valueRoot and is bounded independently.
  private recentKey?: string;
  private recentValue: number | string | boolean = 0;
  // Drop a batch on its first edit unless a reader has started using it.
  private batchRoot = 0;
  private valueRoot = 0;
  private valueCode = 0;
  private valueMap: Map<string, Primitive> | undefined;
  private valueMapChars = 0;
  private valueMapBytes = 0;
  private cacheRead(key: string, value: Primitive, before?: Primitive): void {
    const map = this.valueMap!;
    if (before === undefined && (map.size >= 16384 || this.valueMapChars + key.length > 131072)) return;
    const bytes = this.valueMapBytes + valueBytes(value) - valueBytes(before);
    if (bytes <= 1048576) {
      map.set(key, value); this.valueMapBytes = bytes;
      if (before === undefined) this.valueMapChars += key.length;
    } else if (before !== undefined && before !== PRESENT) {
      map.delete(key); this.valueMapChars -= key.length; this.valueMapBytes -= valueBytes(before);
    }
  }
  private cachePrimitive(previous: number, next: number, key: string, value: Primitive, code: number): void {
    if (previous !== this.valueRoot || code !== this.valueCode || this.batchRoot) {
      this.batchRoot = 0;
      this.valueMap = undefined; this.valueMapChars = 0; this.valueMapBytes = 0;
    }
    this.valueRoot = next; this.valueCode = code;
    if (!this.valueMap) return;
    if ((code === 2 || code === 3) && this.valueMap.has(key)) this.valueMap.set(key, value);
    else {
      key = normalizeKey(key);
      this.cacheRead(key, value, this.valueMap.get(key));
    }
  }
  private readonly objects = new Map<number, DecodedRecord>();
  private previousReader: WeakRef<Arena> | undefined;
  private words: Uint32Array | undefined;
  private objectRoot = 0;
  private objectCode = 0;
  private objectKeys: Map<string, unknown> | undefined;
  private objectKeyChars = 0;
  private objectBytes = 0;
  private stringBytes = 0;
  private readonly strings = new Map<number, string>();
  // Arena-local interning shares immutable string bytes, not writable state.
  // Bound both the number of keys and their retained UTF-16/UTF-8 storage.
  private internedStrings: Map<string, number> | undefined;
  private internedStringBytes = 0;
  private readonly scalar = new Uint8Array(8);
  private readonly scalarView = new DataView(this.scalar.buffer);

  constructor(options: { memory?: WebAssembly.Memory; copy?: Uint8Array; used?: number; id?: string; readOnly?: boolean; registry?: ArenaRegistry; previous?: Arena } = {}) {
    this.memory = options.memory ?? new WebAssembly.Memory(memoryDescriptor(options.copy?.byteLength, options.readOnly));
    if (options.copy) new Uint8Array(this.memory.buffer).set(options.copy);
    this.wasm = this.#nativeWasm = new WebAssembly.Instance(module, { env: { memory: this.memory } }).exports;
    if (options.used !== undefined) this.wasm.setHeapEnd(options.used);
    this.readOnly = options.readOnly ?? false;
    if (this.readOnly && options.registry) this.dependencyLookup = options.registry.arenas;
    this.id = options.id ?? `${realmId}-${++nextId}`;
    if (this.readOnly && options.previous?.readOnly && options.previous.id === this.id && typeof WeakRef === 'function') {
      // Retaining a later snapshot must not pin every earlier reader and cache.
      this.previousReader = new WeakRef(options.previous);
    }
    this.buffer = this.memory.buffer;
    this.bytes = new Uint8Array(this.buffer);
    this.view = new DataView(this.buffer);
  }
  /** Internal: specialized readers must not bypass replaced WASM kernels. */
  static hasNativeWasm(arena: Arena): boolean {
    return #nativeWasm in arena && Object.getOwnPropertyDescriptor(arena, 'wasm')?.value === arena.#nativeWasm;
  }
  get buf(): Uint8Array { this.refresh(); return this.bytes; }
  get dv(): DataView { this.refresh(); return this.view; }
  private get wordView(): Uint32Array { return this.words ??= new Uint32Array(this.buffer); }
  refresh(): void {
    if (this.buffer !== this.memory.buffer) {
      this.words = undefined;
      this.buffer = this.memory.buffer;
      this.bytes = new Uint8Array(this.buffer);
      this.view = new DataView(this.buffer);
    }
  }
  get used(): number { return this.wasm.getHeapEnd() >>> 0; }
  assertWritable(): void { if (this.readOnly) throw new Error('Attached snapshots are read-only; update them in the owning writer'); }
  alloc(bytes: number): number { return this.reserve(bytes, 0, 0); }
  private reserve(bytes: number, prefix: number, length: number): number {
    this.assertWritable();
    if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > 0x7ffe0000) throw new RangeError('Allocation exceeds the arena limit');
    const ptr = (length ? this.wasm.tailReserve(prefix, length, bytes) : this.wasm.alloc(bytes)) >>> 0;
    this.refresh();
    return ptr;
  }
  copy(): Uint8Array { return this.buf.slice(0, this.used); }
  state(): { heapEnd: number; freeList: number; freeNodes: number; freeLeaves: number } {
    return Object.freeze({ heapEnd: this.used, freeList: 0, freeNodes: 0, freeLeaves: 0 });
  }
  prepare(type: string, value: any): Uint8Array {
    if (type === 'number') {
      if (typeof value !== 'number') throw new TypeError('Expected a number');
      this.scalarView.setFloat64(0, value, true); return this.scalar;
    }
    if (type === 'boolean') {
      if (typeof value !== 'boolean') throw new TypeError('Expected a boolean');
      this.scalar[0] = value ? 1 : 0; return this.scalar.subarray(0, 1);
    }
    return encoder.encode(this.text(type, value));
  }
  private text(type: string, value: any): string {
    if (type === 'string') {
      if (typeof value !== 'string') throw new TypeError('Expected a string');
      return value;
    }
    const nested = type === 'object' ? null : parseNestedType(type);
    let text: string | undefined;
    if (nested) {
      const dependency = arenaOf(value);
      if (dependency !== this) this.dependencies.set(dependency.id, dependency);
      text = JSON.stringify({ __t: nested.structureType, __i: nested.innerType, __a: dependency.id, __d: value.toWorkerData() });
    } else {
      if (type !== 'object') throw new TypeError(`Unknown value type: ${type}`);
      text = JSON.stringify(value);
    }
    if (text === undefined) throw new TypeError('Value is not JSON-serializable');
    return text;
  }
  encode(type: string, value: any): number {
    this.assertWritable();
    if (type === 'number') return checkedNumber(value);
    if (type === 'boolean') { if (typeof value !== 'boolean') throw new TypeError('Expected a boolean'); return value ? 1 : 0; }
    return this.encodeText(type, value);
  }
  private encodeText(type: string, value: any): number {
    if (type === 'string') {
      const cached = this.internedStrings?.get(value);
      if (cached !== undefined) return cached;
    }
    const bytes = encodeUtf8ForWrite(encoder, this.text(type, value));
    const p = this.alloc(4 + bytes.length);
    this.view.setUint32(p, bytes.length, true); this.bytes.set(bytes, p + 4);
    if (type === 'string' && (this.internedStrings?.size ?? 0) < 2048) {
      const retained = value.length * 2 + bytes.length;
      if (this.internedStringBytes + retained <= 262144) {
        (this.internedStrings ??= new Map()).set(value, p);
        this.internedStringBytes += retained;
      }
    }
    return p;
  }
  decode(type: string, raw: number): any {
    if (type === 'number') return raw;
    if (type === 'boolean') return raw !== 0;
    if (type === 'string') {
      const cached = this.strings.get(raw + 4);
      if (cached !== undefined) return cached;
    } else {
      // Cached JSON and nested snapshots are immutable. A hit needs neither
      // the record length nor a refreshed view after shared memory growth.
      const cached = this.objects.get(raw + 4);
      if (cached !== undefined) return cached.value;
    }
    return this.decodeAt(type, raw + 4, this.dv.getUint32(raw, true));
  }
  decodeAt(type: string, ptr: number, len: number): any {
    if (type === 'number') return this.dv.getFloat64(ptr, true);
    if (type === 'boolean') return this.buf[ptr] !== 0;
    if (type === 'string') return this.string(ptr, len);
    const cached = this.objects.get(ptr);
    if (cached !== undefined) return cached.value;
    if (ptr + len > this.bytes.length) this.refresh();
    if (type === 'object' && this.previousReader && this.objects.size < MAX_DECODED_RECORDS && this.objectBytes + len <= MAX_DECODED_BYTES) {
      const prior = this.previousReader.deref();
      const record = prior?.objects.get(ptr);
      if (prior && record?.jsonLength === len && (this.memory === prior.memory || sameRecordBytes(this.bytes, prior.bytes, this.wordView, prior.wordView, ptr, len))) {
        this.objects.set(ptr, record);
        this.objectBytes += len;
        return record.value;
      }
    }
    const text = decodeUtf8(decoder, this.bytes.subarray(ptr, ptr + len));
    const parsed = JSON.parse(text);
    const nested = type === 'object' ? null : parseNestedType(type);
    let result: any;
    if (nested) {
      const factory = structureRegistry[parsed.__t];
      if (!factory || parsed.__t !== nested.structureType) throw new TypeError('Invalid nested structure type');
      const source = parsed.__a === this.id ? this : this.dependencyLookup.get(parsed.__a);
      if (!source) throw new Error('Missing nested arena in worker data');
      result = factory.fromWorkerData({ ...parsed.__d, valueType: parsed.__d.valueType ?? parsed.__i }, source);
    } else result = freezeParsedJSON(parsed, text);
    if (this.objects.size < MAX_DECODED_RECORDS && this.objectBytes + len <= MAX_DECODED_BYTES) {
      this.objects.set(ptr, { value: result, jsonLength: type === 'object' ? len : -1 });
      this.objectBytes += len;
    }
    return result;
  }
  string(ptr: number, len: number): string {
    if (!len) return '';
    const cached = this.strings.get(ptr);
    if (cached !== undefined) return cached;
    // Published bytes remain readable in the old shared view after growth.
    if (ptr + len > this.bytes.length) this.refresh();
    let value = '';
    // Two overlapping words cover every byte in a 4–8 byte key without
    // crossing either end. Build short ASCII strings in a single allocation.
    if (len >= 4 && len <= 8 &&
        !((this.view.getUint32(ptr, true) | this.view.getUint32(ptr + len - 4, true)) & 0x80808080)) {
      const bytes = this.bytes, a = bytes[ptr], b = bytes[ptr + 1], c = bytes[ptr + 2], d = bytes[ptr + 3];
      switch (len) {
        case 4: value = String.fromCharCode(a, b, c, d); break;
        case 5: value = String.fromCharCode(a, b, c, d, bytes[ptr + 4]); break;
        case 6: value = String.fromCharCode(a, b, c, d, bytes[ptr + 4], bytes[ptr + 5]); break;
        case 7: value = String.fromCharCode(a, b, c, d, bytes[ptr + 4], bytes[ptr + 5], bytes[ptr + 6]); break;
        case 8: value = String.fromCharCode(a, b, c, d, bytes[ptr + 4], bytes[ptr + 5], bytes[ptr + 6], bytes[ptr + 7]); break;
      }
    } else if (len <= 32) {
      for (let i = 0; i < len; i++) {
        const c = this.bytes[ptr + i];
        if (c > 127) { value = decodeUtf8(decoder, this.bytes.subarray(ptr, ptr + len)); break; }
        value += String.fromCharCode(c);
      }
    } else value = decodeUtf8(decoder, this.bytes.subarray(ptr, ptr + len));
    // Empty byte ranges can share an address with a following allocation.
    if (len && this.strings.size < 2048 && this.stringBytes + len <= 2097152) { this.strings.set(ptr, value); this.stringBytes += len; }
    return value;
  }
  leaf(type: string, key: string, value: any, ordinal?: number, prepared?: Uint8Array): number {
    this.assertWritable();
    if (typeof key !== 'string') throw new TypeError('Map keys must be strings');
    const payload = prepared ?? this.prepare(type, value);
    const encoded = nonAsciiBytes(key), n = encoded?.length ?? key.length;
    const prefix = ordinal === undefined ? 0 : 4;
    const p = this.wasm.mapLeaf(n, payload.length + prefix) >>> 0;
    this.refresh();
    this.view.setUint32(p + 4, writeKey(this.bytes, p + 16, key, encoded), true);
    if (prefix) this.view.setUint32(p + 16 + n, ordinal!, true);
    this.bytes.set(payload, p + 16 + n + prefix);
    return p;
  }
  // The writer stage fits in the first page, so growth never invalidates it.
  private stage(text: string, length: number, offset = 0): number {
    const n = text.length, start = WRITE_STAGE + offset, out = this.bytes;
    if (n > length) return -1;
    for (let i = 0; i < n; i++) {
      const c = text.charCodeAt(i);
      if (c > 127) return stageUtf8(text, i, out, start, length);
      out[start + i] = c;
    }
    return n;
  }

  /** The kernel uses kind 0 for hash maps, 1 for ordered maps and 2 for radix trees. */
  setValue(type: string, root: number, key: string, value: any, size: number, kind: 0 | 1 | 2 = 0, head = 0, count = 0): number {
    this.assertWritable();
    if (Object.is(this.recentValue, value) && root === this.valueRoot && this.recentKey === key &&
        typeof key === 'string' && type === typeof value && (this.valueCode & 4) === (kind === 1 ? 4 : 0)) return root;
    if ((this.valueMap || this.reads) && this.matchesRead(root, key, type, value, kind === 1 ? 4 : 0, kind === 2)) return root;
    if (kind === 1) checkedSize(count + 1);
    if (type === 'number') return this.#writeNumber(root, key, value, size, kind, head, count);
    return this.#writeText(type, root, key, value, size, kind, head, count);
  }
  #writeNumber(root: number, key: string, value: number, size: number, kind: number, head: number, count: number): number {
    if (typeof key !== 'string' || typeof value !== 'number') throw new TypeError('Expected a string key and a number value');
    const n = this.stage(key, STAGE_BYTES - 8);
    if (n < 0) return this.oversize('number', root, key, value, kind, head, count, '');
    this.view.setFloat64(WRITE_STAGE - 8, value, true);
    const result = kind === 0 ? this.wasm.mapSetNumber(root, n, size)
      : kind === 1 ? this.wasm.writeOrderedNumber(root, n, head, count) : this.wasm.writeSortedNumber(root, n);
    return this.finishWrite(root, key, value, size, kind, result, 2);
  }
  #writeText(type: string, root: number, key: string, value: any, size: number, kind: number, head: number, count: number): number {
    if (type === 'string' && (typeof key !== 'string' || typeof value !== 'string')) throw new TypeError('Expected a string key and a string value');
    if (typeof key !== 'string') throw new TypeError('Map keys must be strings');
    const flag = type === 'boolean';
    if (flag && typeof value !== 'boolean') throw new TypeError('Expected a boolean');
    // Finish all user callbacks before borrowing either writer buffer.
    const text = flag ? '' : type === 'string' ? value : this.text(type, value);
    const n = this.stage(key, STAGE_BYTES);
    const length = n < 0 ? -1 : flag ? 1 : this.stage(text, STAGE_BYTES - n, n);
    if (length < 0 || n + length > STAGE_BYTES) return this.oversize(type, root, key, value, kind, head, count, text);
    if (flag) this.bytes[WRITE_STAGE + n] = +value;
    // Only ASCII has exactly as many UTF-8 bytes as UTF-16 units.
    const code = flag ? 3 : type === 'string' && length === text.length ? 1 : 0;
    const result = kind === 0 ? this.wasm.mapSetBytes(root, n, length, size)
      : kind === 1 ? this.wasm.writeOrderedBytes(root, n, length, head, count) : this.wasm.writeSortedBytes(root, n, length);
    return this.finishWrite(root, key, value, size, kind, result, code);
  }
  private finishWrite(root: number, key: string, value: any, size: number, kind: number, result: number, code: number): number {
    // Plain maps pack the insertion flag into the high bit of the result.
    const next = result & 0x7fffffff;
    this.writeSize = kind === 0 ? size + (result >>> 31) : this.view.getUint32(8, true);
    if (kind === 1) { this.writeHead = this.view.getUint32(4, true); this.writeCount = this.view.getUint32(12, true); }
    if (!code) return next;
    const tag = code + (kind === 1 ? 4 : 0);
    if (this.valueMap) {
      this.recentKey = undefined;
      this.cachePrimitive(root, next, key, value, tag);
    } else {
      this.valueRoot = next; this.valueCode = tag;
      if (key.length <= 256 && (typeof value !== 'string' || value.length <= 256)) { this.recentValue = value; this.recentKey = key; }
      else this.recentKey = undefined;
    }
    return next;
  }
  private oversize(type: string, root: number, key: string, value: any, kind: number, head: number, count: number, text: string): number {
    const bytes = type === 'number' || type === 'boolean' ? this.prepare(type, value) : encoder.encode(text);
    const previous = kind === 1 ? this.find(root, key) : 0;
    const ordinal = previous ? this.dv.getUint32(previous + 16 + this.dv.getUint32(previous + 8, true), true) : count;
    const leaf = this.leaf(type, key, value, kind === 1 ? ordinal : undefined, bytes);
    const next = (kind === 2 ? this.wasm.radixInsert(root, leaf) : this.wasm.mapInsert(root, leaf)) >>> 0;
    this.writeHead = kind === 1 && !previous ? this.wasm.orderCons(head, leaf) >>> 0 : head;
    this.writeCount = kind === 1 && !previous ? count + 1 : count;
    this.writeSize = kind === 2 ? this.wasm.radixSize(next) : this.wasm.mapSize(next);
    return next;
  }
  leafKey(p: number, dv: DataView = this.dv): string { return this.string(p + 16, dv.getUint32(p + 8, true)); }
  leafValue(type: string, p: number, prefix = 0, dv: DataView = this.dv): any {
    const ptr = p + 16 + dv.getUint32(p + 8, true) + prefix;
    if (type === 'number') return dv.getFloat64(ptr, true);
    if (type === 'boolean') return dv.getUint8(ptr) !== 0;
    return this.decodeAt(type, ptr, dv.getUint32(p + 12, true) - prefix);
  }
  private matchesRead(root: number, key: string, type: string, value: any, prefix: number, sorted: boolean): boolean {
    const code = primitiveCode(type) + prefix;
    if (code === prefix) return false;
    if (root === this.valueRoot && code === this.valueCode && this.valueMap) {
      const before = this.valueMap.get(key);
      if (before !== undefined && Object.is(before, value)) return true;
    }
    if (!this.reads) return false;
    const slot = this.reads.slot(key);
    if (slot === undefined || this.reads.root(slot) !== root) return false;
    const leaf = this.reads.leaf(slot);
    return leaf !== 0 && Object.is(this.value(root, key, type, prefix, sorted), value);
  }
  value(root: number, key: string, type: string, prefix = 0, sorted = false): any {
    if (this.absentRoot === root && this.absentKey === key && typeof key === 'string') return undefined;
    const code = primitiveCode(type) + prefix;
    if (code !== prefix && root === this.valueRoot && code === this.valueCode) {
      if (this.batchRoot === root) this.batchRoot = 0;
      const hit = this.valueMap?.get(key);
      if (hit !== undefined && hit !== PRESENT) return hit;
      if (this.recentKey === key && typeof key === 'string') return this.recentValue;
      if (typeof key === 'string' && key.length <= 131072)
        return this.readPrimitive(root, key, type, prefix, code, hit === PRESENT, sorted);
    }
    const batch = this.batch;
    if (batch && batch.root === root && batch.code === code && typeof key === 'string')
      return batch.values.get(key) ?? batch.values.get(normalizeKey(key));
    if (this.reads && root !== this.valueRoot && code !== prefix) {
      const slot = this.reads.slot(key);
      if (slot !== undefined && this.reads.root(slot) === root && this.reads.code(slot) === code)
        return this.reads.value(slot);
    }
    return this.read(root, key, type, prefix, sorted, code);
  }
  private read(root: number, key: string, type: string, prefix: number, sorted: boolean, code: number): any {
    if (typeof key !== 'string') throw new TypeError('Map keys must be strings');
    if (!root) return undefined;
    if (code === prefix) {
      if (!sorted && (root === this.objectRoot || !this.objectRoot)) {
        if (!this.objectRoot) { this.objectRoot = root; this.objectCode = code; }
        if (code === this.objectCode) {
          const hit = this.objectKeys?.get(key);
          if (hit !== undefined) return hit;
          return this.readObject(root, key, type, prefix, code);
        }
      }
      const leaf = this.find(root, key, sorted);
      return leaf ? this.leafValue(type, leaf, prefix) : undefined;
    }
    if ((!this.valueRoot || this.valueRoot === root && !this.valueCode) && key.length <= 131072) {
      this.valueRoot = root; this.valueCode = code;
      return this.readPrimitive(root, key, type, prefix, code, !!this.valueMap?.has(key), sorted);
    }
    return this.lookup(root, key, sorted, type, prefix, code);
  }
  private readObject(root: number, key: string, type: string, prefix: number, code: number): any {
    const map = this.objectKeys ??= new Map();
    const leaf = this.findUncached(root, key);
    if (!leaf) return undefined;
    const ascii = this.lastReadAscii, view = this.view;
    const ptr = leaf + 16 + view.getUint32(leaf + 8, true) + prefix;
    const value = this.leafValue(type, leaf, prefix, view);
    // The address cache owns decoded values and its existing memory limits.
    // A key only adds a reference to an accepted value, never another retained
    // object graph. Its separate root leaves the primitive read cache intact.
    if (value !== undefined && this.objects.get(ptr)?.value === value) {
      const cacheKey = ascii ? key : normalizeKey(key);
      if (this.objectRoot === root && this.objectCode === code && this.objectKeys === map) {
        // A nested factory may reenter this arena while decoding. Account for
        // the current entry instead of relying on its state before the call.
        const present = map.has(cacheKey);
        if (present || map.size < 2048 && this.objectKeyChars + cacheKey.length <= 131072) {
          map.set(cacheKey, value);
          if (!present) this.objectKeyChars += cacheKey.length;
        }
      }
    }
    return value;
  }
  private readPrimitive(root: number, key: string, type: string, prefix: number, code: number, present: boolean, sorted: boolean): any {
    const map = this.valueMap ??= new Map();
    const leaf = this.findUncached(root, key, sorted);
    if (!leaf) return undefined;
    const ascii = this.lastReadAscii, view = this.view, ptr = leaf + 16 + view.getUint32(leaf + 8, true) + prefix;
    const value = type === 'number' ? view.getFloat64(ptr, true) : type === 'boolean' ? this.bytes[ptr] !== 0
      : decodeUtf8(decoder, this.bytes.subarray(ptr, ptr + view.getUint32(leaf + 12, true) - prefix));
    // A worker scanning a numeric map once would otherwise allocate one JS
    // Map entry per key. Keep small hot sets eager. A bit only admits an
    // already verified value to the cache, so collisions cannot change reads.
    if (this.readOnly && type === 'number' && !sorted && !present && map.size >= 256 && map.size < 16384) {
      const seen = this.seenNumbers ??= new Uint32Array(2048);
      const hash = view.getUint32(leaf + 4, true), index = (hash >>> 5) & 2047, bit = 1 << (hash & 31);
      if (!(seen[index] & bit)) { seen[index] |= bit; return value; }
    }
    if (map === this.valueMap && this.valueRoot === root && (present || map.size < 16384)) {
      if (ascii) this.cacheRead(key, value, present ? PRESENT : undefined);
      else this.cachePrimitive(root, root, key, value, code);
    }
    return value;
  }

  *radixLeaves(root: number): Generator<number> {
    // Published pointers stay within this view after shared-memory growth.
    let dv!: DataView;
    if (root && (dv = this.dv).getUint32(root, true) === 0xffffffff) {
      const pending: number[] = [], n = dv.getUint32(root + 12, true);
      for (let i = 0; i < n; i++) pending.push(dv.getUint32(root + 16 + i * 4, true));
      pending.sort((a, b) => this.wasm.compareLeaves(a, b));
      let i = 0;
      for (const leaf of this.radixLeaves(dv.getUint32(root + 4, true))) {
        while (i < n && this.wasm.compareLeaves(pending[i], leaf) < 0) yield pending[i++];
        if (i < n && this.wasm.compareLeaves(pending[i], leaf) === 0) yield pending[i++]; else yield leaf;
      }
      while (i < n) yield pending[i++]; return;
    }
    const stack = root ? [root] : [];
    while (stack.length) {
      const p = stack.pop()!;
      if (!dv.getUint32(p, true)) yield p;
      else for (let i = popcount(dv.getUint32(p + 4, true)) - 1; i >= 0; i--) stack.push(dv.getUint32(p + 16 + i * 4, true));
    }
  }
  radixFind(root: number, key: string): number { return this.find(root, key, true); }
  contains(root: number, key: string, sorted = false): boolean {
    if (typeof key !== 'string') throw new TypeError('Map keys must be strings');
    if (this.absentRoot === root && this.absentKey === key) return false;
    if (root && root === this.valueRoot) {
      if (this.batchRoot === root) this.batchRoot = 0;
      if (this.valueMap?.has(key)) return true;
      // A just-published primitive leaf proves membership without opening
      // a general read index for an immediate set/get/has chain.
      if (this.recentKey === key) return true;
    } else if (!this.valueRoot && root) {
      this.valueRoot = root;
    } else {
      if (this.batch?.root === root) return this.batch.values.has(key) || this.batch.values.has(normalizeKey(key));
      return this.find(root, key, sorted) !== 0;
    }
    return this.readPresence(root, key, sorted);
  }
  private readPresence(root: number, key: string, sorted: boolean): boolean {
    this.valueMap ??= new Map();
    const leaf = this.findUncached(root, key, sorted);
    if (leaf && this.valueMap.size < 16384) {
      if (this.lastReadAscii) this.cacheRead(key, PRESENT);
      else this.cachePrimitive(root, root, key, PRESENT, this.valueCode);
    }
    return leaf !== 0;
  }
  find(root: number, key: string, sorted = false): number {
    if (typeof key !== 'string') throw new TypeError('Map keys must be strings');
    if (!root || this.absentRoot === root && this.absentKey === key) return 0;
    return this.lookup(root, key, sorted);
  }
  // A single key lookup yields both the leaf address and its optional decoded
  // primitive. A changed root may still point to the same immutable leaf.
  private lookup(root: number, key: string, sorted: boolean, type?: string, prefix = 0, code = 0): any {
    if (!this.reads) { this.batch = undefined; this.reads = new ReadCache(); }
    const reads = this.reads;
    let slot = reads.slot(key), leaf: number;
    if (slot === undefined) {
      leaf = this.findUncached(root, key, sorted);
      slot = reads.remember(key, root, leaf);
    } else {
      if (reads.root(slot) !== root) {
        const p = reads.keyLeaf(slot), view = this.dv, length = view.getUint32(p + 8, true);
        const found = sorted ? this.wasm.radixFind(root, p + 16, length)
          : this.wasm.mapFind(root, p + 16, length, view.getUint32(p + 4, true));
        reads.update(slot, root, found >>> 0);
      }
      if (code && reads.code(slot) === code) return reads.value(slot);
      leaf = reads.leaf(slot);
    }
    if (!code) return leaf;
    const result = leaf ? this.leafValue(type!, leaf, prefix) : undefined;
    // A custom decoder can reenter with the same key on another branch.
    if (slot !== undefined && reads.leaf(slot) === leaf) reads.cacheValue(slot, code, result);
    return result;
  }
  // Repeated misses on one immutable root must not fill the address cache.
  private absentRoot = 0;
  private absentKey?: string;
  private findUncached(root: number, key: string, sorted = false): number {
    const leaf = this.probe(root, key, sorted);
    if (!leaf && key.length <= 256) { this.absentRoot = root; this.absentKey = key; }
    return leaf;
  }
  private probe(root: number, key: string, sorted: boolean): number {
    let hash = 2166136261, encoded: Uint8Array | undefined;
    if (sorted) encoded = nonAsciiBytes(key);
    else for (let i = 0; i < key.length; i++) {
      const code = key.charCodeAt(i);
      if (code > 127) { encoded = encoder.encode(key); hash = hashBytes(encoded); break; }
      hash = Math.imul(hash ^ code, 16777619);
    }
    this.lastReadAscii = !encoded;
    const length = encoded?.length ?? key.length, view = this.prefixRoot === root ? this.view : this.dv;
    // The generic journal path is retained for low-level imported descriptors.
    if (root && view.getUint32(root, true) === 0xffffffff) {
      const hit = this.scanKeys(root, view.getUint32(root + 12, true), key, encoded, length);
      if (hit) return hit;
      root = view.getUint32(root + 4, true);
    }
    if (sorted) {
      while (root && view.getUint32(root, true)) {
        const position = view.getUint32(root, true) - 3, i = position >>> 1;
        const digit = i < length ? (((encoded ? encoded[i] : key.charCodeAt(i)) >>> ((position & 1) ? 0 : 4)) & 15) + 1 : 0;
        const bitmap = view.getUint32(root + 4, true), bit = 1 << digit;
        if (!(bitmap & bit)) return 0;
        root = view.getUint32(root + 16 + popcount(bitmap & (bit - 1)) * 4, true);
      }
    } else root = this.candidate(root, hash);
    if (!root) return 0;
    if (view.getUint32(root, true) !== 2) return this.matchesKey(root, key, encoded, length) ? root : 0;
    return this.scanKeys(root, view.getUint32(root + 8, true), key, encoded, length);
  }
  private matchesKey(leaf: number, key: string, encoded: Uint8Array | undefined, length: number): boolean {
    if (this.view.getUint32(leaf + 8, true) !== length) return false;
    for (let i = 0; i < length; i++) if (this.bytes[leaf + 16 + i] !== (encoded ? encoded[i] : key.charCodeAt(i))) return false;
    return true;
  }
  private scanKeys(root: number, count: number, key: string, encoded: Uint8Array | undefined, length: number): number {
    for (let i = 0; i < count; i++) {
      const p = this.view.getUint32(root + 16 + i * 4, true);
      if (this.matchesKey(p, key, encoded, length)) return p;
    }
    return 0;
  }
  private candidate(root: number, hash: number): number {
    if (!root) return 0;
    // Sparse object and view queries in a fresh reader rarely reuse a
    // prefix enough to amortize a directory. Primitive scans and writers
    // still benefit from it. Both paths verify the complete candidate key.
    if (this.readOnly && this.valueRoot !== root && this.wasm === this.#nativeWasm)
      return this.wasm.mapHashCandidate(root, hash >>> 0) >>> 0;
    // The exact-root check invalidates the directory before any reuse.
    if (this.prefixRoot !== root) {
      const bits = this.wasm.mapSize(root) > 16384 ? 12 : 8;
      if (!this.prefixChildren || bits !== this.prefixBits) {
        this.prefixChildren = new Uint32Array(1 << bits); this.prefixValid = new Uint32Array((1 << bits) >>> 5);
      } else this.prefixValid!.fill(0);
      this.prefixBits = bits; this.prefixRoot = root;
    }
    const prefix = hash & ((1 << this.prefixBits) - 1), word = prefix >>> 5, bit = 1 << (prefix & 31);
    if (!(this.prefixValid[word] & bit)) {
      // A one-off prefix needs only the direct lookup. Materialize its
      // reusable directory entry after another key actually needs it.
      // Allocated addresses are below 0x7fff0000, so this is not a pointer.
      this.prefixChildren[prefix] = 0xffffffff;
      this.prefixValid[word] |= bit;
      return this.wasm.mapHashCandidate(root, hash >>> 0) >>> 0;
    }
    if (this.prefixChildren[prefix] === 0xffffffff) {
      this.prefixChildren[prefix] = this.wasm.mapHashPrefix(root, hash >>> 0, this.prefixBits) >>> 0;
    }
    // After the first two or three levels, most lookups have only a couple
    // of edges left. Walk those in the same view used to compare the key.
    let node = this.prefixChildren[prefix], shift = this.prefixBits;
    if (this.wasm !== this.#nativeWasm) return this.wasm.mapHashCandidateFrom(node, hash >>> 0, shift) >>> 0;
    const view = this.view;
    while (node) {
      const tag = view.getInt32(node, true);
      if (tag === 0 || tag === 2) return view.getInt32(node + 4, true) === (hash | 0) ? node : 0;
      node = childAt(view, node, tag, (hash >>> shift) & 15);
      shift += 4;
    }
    return 0;
  }

  delete(root: number, key: string): number {
    this.assertWritable();
    if (typeof key !== 'string') throw new TypeError('Map keys must be strings');
    if (!root) return root;
    const length = this.stage(key, STAGE_BYTES);
    if (length >= 0) return this.wasm.mapDeleteBytes(root, length) >>> 0;
    const leaf = this.find(root, key);
    return leaf ? this.wasm.mapDeleteLeaf(root, leaf) >>> 0 : root;
  }

  *leaves(root: number): Generator<number> {
    if (!root) return;
    // Published nodes fit this view even if the arena grows between yields.
    const dv = this.dv;
    if (dv.getUint32(root, true) === 0xffffffff) {
      const n = dv.getUint32(root + 12, true), base = dv.getUint32(root + 4, true);
      for (let i = 0; i < n; i++) yield dv.getUint32(root + 16 + i * 4, true);
      for (const leaf of this.leaves(base)) {
        if (!this.wasm.journalFind(root, leaf + 16, dv.getUint32(leaf + 8, true), dv.getUint32(leaf + 4, true))) yield leaf;
      }
      return;
    }
    const stack = [root];
    while (stack.length) {
      const p = stack.pop()!, tag = dv.getUint32(p, true);
      if (tag === 0) { yield p; continue; }
      pushMapChildren(this, dv, stack, p, tag);
    }
  }
  bulk(type: string, root: number, entries: readonly (readonly [string, any])[]): number {
    this.assertWritable();
    if (!entries.length) return root;
    const latest = new Map<string, any>();
    for (const [key, value] of entries) latest.set(normalizeKey(key), value);
    if (type === 'string' || type === 'number' || type === 'boolean') {
      // One allocation holds the leaf addresses and records. Keep the existing
      // four-byte alignment for strings and eight-byte alignment for scalars.
      const fixed = type === 'number' ? 8 : type === 'boolean' ? 1 : 0;
      const header = Math.ceil(latest.size / 2) * 8;
      let keys: Map<string, Uint8Array> | undefined, values: Map<string, Uint8Array> | undefined;
      const mask = fixed ? 7 : 3;
      let total = header, chars = 0, charge = 0;
      for (const [key, value] of latest) {
        if (!fixed && typeof value !== 'string') throw new TypeError('Expected a string');
        const k = nonAsciiBytes(key), v = fixed ? undefined : nonAsciiBytes(value);
        if (k) (keys ??= new Map()).set(key, k);
        if (v) (values ??= new Map()).set(key, v);
        chars += key.length;
        charge += fixed ? 8 : value.length * 2;
        const length = 16 + (k?.length ?? key.length) + (fixed || (v?.length ?? value.length));
        total += length + (-length & mask);
      }
      const input = this.alloc(total), dv = this.dv, bytes = this.bytes;
      let p = input + header, slot = input;
      for (const [key, value] of latest) {
        if (typeof value !== type) throw new TypeError('Expected a ' + type);
        const k = keys?.get(key), v = values?.get(key);
        const n = k?.length ?? key.length, length = fixed || (v?.length ?? value.length), start = p + 16 + n;
        const hash = writeKey(bytes, p + 16, key, k);
        dv.setUint32(p, 0, true); dv.setUint32(p + 4, hash >>> 0, true);
        dv.setUint32(p + 8, n, true); dv.setUint32(p + 12, length, true);
        if (type === 'number') dv.setFloat64(start, value, true);
        else if (type === 'boolean') bytes[start] = value ? 1 : 0;
        else if (v) bytes.set(v, start);
        else for (let i = 0; i < length; i++) bytes[start + i] = value.charCodeAt(i);
        dv.setUint32(slot, p, true); slot += 4;
        p = start + length;
        p += -p & mask;
      }
      const next = this.wasm.mapBatch(root, input, latest.size) >>> 0;
      // The private, normalized map already has the exact contents of an
      // initial primitive batch. Retain it only within the read cache budget.
      if (!root && next && (!this.valueRoot || !this.reads) && latest.size <= 16384 && chars <= 131072 && charge <= 1048576) {
        if (values) for (const key of values.keys()) latest.set(key, normalizeKey(latest.get(key)));
        if (this.valueRoot) this.batch = { root: next, code: primitiveCode(type), values: latest };
        else {
          this.batchRoot = this.valueRoot = next; this.valueCode = primitiveCode(type);
          this.valueMap = latest; this.valueMapChars = chars; this.valueMapBytes = charge;
        }
      }
      return next;
    }
    const leaves: number[] = latest.size >= 64 ? this.packedLeaves(type, latest) : [];
    if (latest.size < 64) for (const [key, value] of latest) leaves.push(this.leaf(type, key, value));
    return this.indexLeaves(leaves, false, root);
  }

  // With no source root this is a rebuild. A batch with an explicit root
  // still has to materialize a pending journal if the input iterator was empty.
  indexLeaves(leaves: number[], sorted = false, root?: number): number {
    this.assertWritable();
    const count = leaves.length;
    if (!count && root === undefined) return 0;
    // Serialization is finished. Reuse the writer stage for up to 12,288 addresses.
    const input = count && count <= STAGE_BYTES / 4 ? WRITE_STAGE : this.alloc(count * 4), view = this.dv;
    if (NATIVE_LITTLE_ENDIAN) new Uint32Array(view.buffer, input, count).set(leaves);
    else for (let i = 0; i < count; i++) view.setUint32(input + i * 4, leaves[i], true);
    return (sorted ? this.wasm.radixBuild(input, count) : this.wasm.mapBatch(root ?? 0, input, count)) >>> 0;
  }

  private packedLeaves(type: string, latest: ReadonlyMap<string, any>): number[] {
    const leaves: number[] = [];
    // Keep one bounded byte stage, not all serialized values. Each invocation
    // owns its stage so a toJSON/getter can recursively build another map.
    const stage = new Uint8Array(Math.min(1048576, Math.max(65536, latest.size * 256))), view = new DataView(stage.buffer);
    let length = 0, first = 0;
    const flush = () => {
      if (!length) return;
      // mapLeaf preserves the existing four-byte record alignment.
      const base = this.wasm.mapLeaf(0, length - 16) >>> 0;
      this.refresh(); this.bytes.set(stage.subarray(0, length), base);
      for (let i = first; i < leaves.length; i++) leaves[i] += base;
      first = leaves.length; length = 0;
    };
    latest.forEach((value, key) => {
      const text = this.text(type, value);
      let valueBytes = encodeUtf8ForWrite(encoder, text);
      const keyBytes = nonAsciiBytes(key), keyLength = keyBytes?.length ?? key.length;
      const recordLength = Math.ceil((16 + keyLength + valueBytes.length) / 4) * 4;
      if (recordLength > stage.length) {
        flush();
        leaves.push(this.leaf(type, key, value, undefined, encodeUtf8ForWrite(encoder, text)));
        first = leaves.length; return;
      }
      if (length + recordLength > stage.length) {
        flush();
        // Allocation hooks may reenter and reuse the UTF-8 encoding buffer.
        valueBytes = encodeUtf8ForWrite(encoder, text);
      }
      const hash = writeKey(stage, length + 16, key, keyBytes);
      view.setUint32(length, 0, true); view.setUint32(length + 4, hash >>> 0, true);
      view.setUint32(length + 8, keyLength, true); view.setUint32(length + 12, valueBytes.length, true);
      stage.set(valueBytes, length + 16 + keyLength);
      leaves.push(length); length += recordLength;
    });
    flush();
    return leaves;
  }

  // Allocate arena space only after running input getters and encoders. Respect
  // per-array map overrides and subclasses that supply a custom result type.
  private encodeFlags(values: readonly boolean[], count: number): Float64Array | undefined {
    try {
      if (Object.hasOwn(values, 'map') || Object.hasOwn(values, 'constructor') ||
          Object.getPrototypeOf(values) !== Array.prototype || values.map !== arrayMap ||
          values.constructor !== Array || !arraySpecies ||
          Object.getOwnPropertyDescriptor(Array, Symbol.species)?.get !== arraySpecies) return;
    } catch { return; } // A proxy may disallow inspection. Use its map method.
    const flags = new Float64Array(count);
    let valid = 0;
    for (let i = 0; i < count; i++) {
      if (!(i in values)) continue;
      const item = values[i], value = this.encode('boolean', item);
      if (typeof value === 'number') { flags[i] = value; valid++; }
    }
    if (valid !== count) throw new TypeError('Expected a number');
    return flags;
  }

  encodeRange(type: string, values: readonly any[] | Float32Array | Float64Array, count: number, prefix: number, length: number): number {
    this.assertWritable();
    const flags = type === 'boolean' && count >= 1024 && NATIVE_LITTLE_ENDIAN && Array.isArray(values)
      ? this.encodeFlags(values, count) : undefined;
    const raw = flags ?? (type === 'number' ? values : values.map(value => this.encode(type, value)));
    // Serialization may reenter the writer. Reserve after it finishes and
    // before reading numeric getters, then refresh the view in case of growth.
    const input = this.reserve((length + count) * 8, prefix, length), destination = input + length * 8;
    // For short inputs the scalar loop costs less than setting up typed views.
    if (count >= 512 && NATIVE_LITTLE_ENDIAN && (type === 'number' || flags) && ArrayBuffer.isView(raw)) {
      const kind = typedArrayTag.call(raw);
      if (kind === 'Float64Array' || kind === 'Float32Array') {
        const buffer = typedArrayBuffer.call(raw), offset = typedArrayOffset.call(raw);
        // Fix the copied range at the submitted length even if a shared input grows.
        if (kind === 'Float64Array') this.bytes.set(new Uint8Array(buffer, offset, count * 8), destination);
        else new Float64Array(this.buffer, destination, count).set(new Float32Array(buffer, offset, count));
        return input;
      }
    }
    if (NATIVE_LITTLE_ENDIAN && count >= 256) {
      const output = new Float64Array(this.buffer, destination, count);
      for (let i = 0; i < count; i++) output[i] = checkedNumber(raw[i]);
    } else {
      const view = this.view;
      for (let i = 0; i < count; i++) view.setFloat64(destination + i * 8, checkedNumber(raw[i]), true);
    }
    return input;
  }
  *blocks(root: number, reverse = false): Generator<number> {
    if (!root) return;
    // Published blocks already fit this view. Shared-memory growth cannot
    // detach it, including while a callback or another iterator is running.
    const dv = this.dv;
    for (const node of blockNodes(dv, root, reverse)) {
      const data = dv.getUint32(node + 16, true), length = dv.getUint32(node + 20, true);
      if (reverse) for (let i = length - 1; i >= 0; i--) yield dv.getFloat64(data + i * 8, true);
      else for (let i = 0; i < length; i++) yield dv.getFloat64(data + i * 8, true);
    }
  }
}

/** Internal identities for optional readers that specialize primitive decoding. */
export const primitiveReadProtocol = Object.freeze({
  decode: Arena.prototype.decode, view: Object.getOwnPropertyDescriptor(Arena.prototype, 'dv')!.get,
  bytes: Object.getOwnPropertyDescriptor(Arena.prototype, 'buf')!.get, hasNativeWasm: Arena.hasNativeWasm,
  leaves: Arena.prototype.leaves, radixLeaves: Arena.prototype.radixLeaves,
  leafKey: Arena.prototype.leafKey, leafValue: Arena.prototype.leafValue,
  string: Arena.prototype.string, decodeAt: Arena.prototype.decodeAt,
  refresh: Arena.prototype.refresh, owner: Object.getOwnPropertyDescriptor(Snapshot.prototype, 'arena')!.get,
});

// Inspect descriptors without invoking a custom reader, even on a late import.
export function hasNativeReads(arena: Arena, access: 'decode' | 'buf'): boolean {
  const proto = Arena.prototype;
  return Object.getPrototypeOf(arena) === proto
    && !Object.hasOwn(arena, access) && !Object.hasOwn(arena, 'dv') && !Object.hasOwn(arena, 'refresh')
    && Object.getOwnPropertyDescriptor(proto, 'dv')?.get === primitiveReadProtocol.view
    && Object.getOwnPropertyDescriptor(proto, 'refresh')?.value === primitiveReadProtocol.refresh
    && (access === 'decode'
      ? Object.getOwnPropertyDescriptor(proto, 'decode')?.value === primitiveReadProtocol.decode
      : Object.getOwnPropertyDescriptor(proto, 'buf')?.get === primitiveReadProtocol.bytes);
}

// Same packed branch format as branch_child in rust/src/maps.rs. An
// overlay stores up to eight changed digits, newest in the low nibble.
// The lowest zero nibble of the XOR identifies the newest match. No match
// within the actual chain means the child still belongs to its anchor.
function childAt(view: DataView, node: number, tag: number, digit: number): number {
  if (tag < 0) {
    const x = view.getInt32(node + 4, true) ^ Math.imul(digit, 0x11111111);
    const mask = (x - 0x11111111) & ~x & 0x88888888;
    // A zero mask has no matching lane. Only the first match can win.
    let steps = mask ? (31 - Math.clz32(mask & -mask)) >>> 2 : 8;
    if (steps < ((tag >>> 21) & 15)) {
      while (steps-- > 0) node -= (view.getUint32(node, true) & 16383) * 4;
      const distance = (view.getUint32(node, true) >>> 14) & 127;
      return distance ? node - distance * 4 : 0;
    }
    node -= view.getUint16(node + 8, true) * 4;
  }
  const bitmap = view.getUint32(node + 4, true), bit = 1 << digit;
  return bitmap & bit ? view.getUint32(node + 8 + popcount(bitmap & (bit - 1)) * 4, true) : 0;
}

/** Push children in reverse order so iterators and callbacks visit the same leaves. */
export function pushMapChildren(a: Arena, dv: DataView, stack: number[], p: number, tag: number): void {
  if (tag & 0x80000000) {
    const bits = dv.getUint32(p + 8, true) >>> 16;
    for (let digit = 15; digit >= 0; digit--) if (bits & (1 << digit)) stack.push(a.wasm.mapChild(p, digit) >>> 0);
    return;
  }
  const dense = (tag & 3) === 1;
  const count = dense ? popcount(dv.getUint32(p + 4, true)) : dv.getUint32(p + 8, true);
  for (let i = count - 1; i >= 0; i--) stack.push(dv.getUint32(p + (dense ? 8 : 16) + i * 4, true));
}
