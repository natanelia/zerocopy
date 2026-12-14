import { createSharedSession, connectSharedSession, type SharedEndpoint, type SharedShape, type SharedSource, type SharedReader } from './worker';
import { errorOf, handshake, listen } from './worker-protocol';

export interface TaskContext<S> {
  readonly state: S;
  readonly signal: AbortSignal;
  /** Synchronous cancellation check for long-running handlers. */
  readonly isCancelled?: () => boolean;
}
export type Task<I = void, O = unknown, S = unknown> = (context: TaskContext<S>, input: I) => O | Promise<O>;
export type TaskSet<S = unknown> = Record<string, Task<any, any, S>>;
type Input<F> = F extends (c: any, ...args: infer A) => any ? A extends [infer I, ...any[]] ? I : void : never;
type StateFor<T extends TaskSet<any>> = Parameters<T[keyof T]>[0]['state'];
type Output<F> = F extends (...a: any[]) => infer O ? Awaited<O> : never;
export interface CallOptions { signal?: AbortSignal; timeoutMs?: number }
type Call<F> = [Input<F>] extends [void]
  ? (input?: void, options?: CallOptions) => Promise<Output<F>>
  : (input: Input<F>, options?: CallOptions) => Promise<Output<F>>;
export type TaskCalls<T extends TaskSet<any>> = { readonly [K in keyof T]: Call<T[K]> };
export interface Executor<T extends TaskSet<any>> {
  readonly run: TaskCalls<T>;
  readonly closed: boolean;
  dispose(): void;
}
export interface PoolExecutor<T extends TaskSet<any>> extends Executor<T> {
  readonly size: number;
  readonly map: {
    readonly [K in keyof T]: (inputs: readonly Input<T[K]>[], options?: CallOptions & { chunkSize?: number }) => Promise<Output<T[K]>[]>;
  };
}
export interface ClientOptions<S extends SharedShape<S>> {
  state: S | SharedSource<S>;
  channel?: string;
  timeoutMs?: number;
  memory?: 'share' | 'copy';
  onError?: (error: Error) => void;
}
export interface ServeOptions {
  endpoint?: SharedEndpoint;
  channel?: string;
  timeoutMs?: number;
  onError?: (error: Error) => void;
}
export interface PoolOptions<S extends SharedShape<S>> extends ClientOptions<S> { size?: number; maxPending?: number }

const PROTOCOL = 'zerocopy/tasks', VERSION = 1;
let clients = 0;
type Fields = {
  kind: 'hello' | 'ready' | 'call' | 'result' | 'error' | 'cancel' | 'close';
  id?: number; task?: string; input?: unknown; value?: unknown;
  message?: string; revision?: number; cancelBuffer?: SharedArrayBuffer;
};
type Msg = Fields & { protocol: string; version: number; channel: string; client: string };
function endpointOf(value: any): SharedEndpoint {
  const endpoint = value?.port ?? value;
  if (typeof endpoint?.postMessage !== 'function') throw new TypeError('Expected a Worker, SharedWorker, or MessagePort');
  return endpoint;
}
function msg(channel: string, client: string, fields: Fields): Msg {
  return { protocol: PROTOCOL, version: VERSION, channel, client, ...fields };
}
function valid(value: any, channel: string): value is Msg {
  return value?.protocol === PROTOCOL && value.version === VERSION && value.channel === channel && typeof value.client === 'string';
}
// Unflagged calls poll the same private zero. Copy-only transports need no shared memory.
const idle = new Int32Array(1);
function makeCancelFlag(): Int32Array<SharedArrayBuffer> | undefined {
  if (typeof SharedArrayBuffer === 'undefined') return;
  try { return new Int32Array(new SharedArrayBuffer(4)); } catch { return; }
}
function sourceOf<S extends SharedShape<S>>(state: S | SharedSource<S>): SharedSource<S> {
  return state && typeof (state as any).getSnapshot === 'function' && typeof (state as any).subscribe === 'function'
    ? state as SharedSource<S> : { getSnapshot: () => state as S, subscribe: () => () => {} };
}
export function defineTasks<S>() { return <T extends TaskSet<S>>(tasks: T): T => Object.freeze({ ...tasks }); }

// Cancellation can reject the public result before the remote handler stops.
type TaskPromise<T> = Promise<T> & { readonly settled: Promise<void> };
type Client<T extends TaskSet<any>> = Executor<T> & { readonly _ready: Promise<void> };
function releaseResource(resource: any): void {
  try { Promise.resolve(resource.terminate?.()).catch(() => {}); } catch {}
  try { resource.port?.close?.(); } catch {}
}
function report(options: Pick<ServeOptions, 'onError'>, error: Error): void {
  try { options.onError?.(error); } catch (failure) { console.error('[zerocopy/worker]', failure); }
}
function checkCall(closed: boolean, signal?: AbortSignal, pool = false) {
  if (closed) throw new Error(pool ? 'Worker pool is closed' : 'Worker executor is closed');
  if (signal?.aborted) throw signal.reason ?? new Error('Task aborted');
}
function methods<T>(make: (name: string) => unknown, cache = false): T {
  return new Proxy(Object.create(null), {
    get(target, key) {
      if (typeof key !== 'string') return;
      return cache ? target[key] ??= make(key) : make(key);
    },
  });
}

function client<T extends TaskSet<any>, S extends SharedShape<S>>(resource: any, options: ClientOptions<S>, owned: boolean): Client<T> {
  if (options.memory !== undefined && options.memory !== 'share' && options.memory !== 'copy')
    throw new TypeError('memory must be share or copy');
  const endpoint = endpointOf(resource), channel = options.channel ?? 'default';
  const shared = options.memory === 'share' || (options.memory === undefined && typeof Bun === 'undefined');
  const clientId = Date.now().toString(36) + '-' + (++clients);
  const send = (fields: Fields) => endpoint.postMessage(msg(channel, clientId, fields));
  const source = sourceOf(options.state), server = handshake<void>();
  let closed = false, id = 0, constructed = false, remove = () => {};
  let state: ReturnType<typeof createSharedSession<S>> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const pending = new Map<number, { resolve(value: unknown): void; reject(error: unknown): void; finish(): void }>();

  function close(error: Error) {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    try { send({ kind: 'close' }); } catch {}
    remove();
    state?.dispose();
    server.reject(error);
    for (const item of pending.values()) { item.finish(); item.reject(error); }
    pending.clear();
    // Startup rollback belongs to the caller until construction returns.
    if (owned && constructed) releaseResource(resource);
  }
  function fail(error: Error) {
    if (closed) return;
    close(error);
    report(options, error);
  }

  let stateReady: Promise<void>;
  try {
    state = createSharedSession({ source }, {
      channel: 'tasks:' + channel + ':' + clientId, timeoutMs: options.timeoutMs, onError: fail,
      copy: options.memory === undefined ? undefined : options.memory === 'copy',
    });
    if (closed) throw new Error('Shared state initialization failed');
    remove = listen(endpoint, data => {
      if (!valid(data, channel) || data.client !== clientId) return;
      if (data.kind === 'ready') return server.resolve();
      if (data.kind === 'close') return close(new Error(data.message ?? 'Task server closed'));
      if ((data.kind !== 'result' && data.kind !== 'error') || data.id === undefined) return;
      const item = pending.get(data.id);
      if (!item) return;
      pending.delete(data.id);
      item.finish();
      if (data.kind === 'result') item.resolve(data.value);
      else item.reject(new Error(data.message ?? 'Worker task failed'));
    }, fail);
    stateReady = Promise.all([state.connect(endpoint), server.ready]).then(() => clearTimeout(timer));
    stateReady.catch(() => {});
    timer = setTimeout(() => fail(new Error('Worker executor handshake timed out')), options.timeoutMs ?? 10000);
    send({ kind: 'hello' });
  } catch (error) {
    close(errorOf(error));
    throw error;
  }

  function invoke(task: string, input: unknown, call: CallOptions = {}): TaskPromise<any> {
    let complete!: () => void;
    const settled = new Promise<void>(resolve => { complete = resolve; });
    const result = new Promise((resolve, reject) => {
      let callId: number | undefined, callTimer: ReturnType<typeof setTimeout> | undefined;
      const cleanup = () => { clearTimeout(callTimer); call.signal?.removeEventListener('abort', abort); };
      const finish = () => { cleanup(); complete(); };
      let flag: Int32Array<SharedArrayBuffer> | undefined;
      function cancel(error: Error) {
        if (callId === undefined || !pending.has(callId)) return;
        if (flag) Atomics.store(flag, 0, 1);
        cleanup();
        reject(error);
        // Keep the entry until the remote result releases the worker.
        try { send({ kind: 'cancel', id: callId }); } catch (failure) { fail(errorOf(failure)); }
      }
      const abort = () => cancel(call.signal?.reason instanceof Error ? call.signal.reason : new Error('Task aborted'));
      try {
        checkCall(closed, call.signal);
        if (call.timeoutMs !== undefined && (!Number.isFinite(call.timeoutMs) || call.timeoutMs <= 0))
          throw new RangeError('timeoutMs must be positive');
        // Publishing can synchronously close the executor or abort the call.
        const revision = state!.publish(source.getSnapshot());
        checkCall(closed, call.signal);
        if (id === Number.MAX_SAFE_INTEGER) throw new RangeError('Task IDs exhausted');
        callId = ++id;
        if (shared && (call.signal || call.timeoutMs !== undefined)) flag = makeCancelFlag();
        pending.set(callId, { resolve, reject, finish });
        call.signal?.addEventListener('abort', abort, { once: true });
        if (call.timeoutMs !== undefined) callTimer = setTimeout(() => cancel(new Error('Worker task timed out')), call.timeoutMs);
        const request: Fields = { kind: 'call', id: callId, task, input, revision };
        if (flag) request.cancelBuffer = flag.buffer;
        send(request);
      } catch (error) {
        if (callId !== undefined) { pending.delete(callId); cleanup(); }
        complete();
        reject(error);
      }
    });
    return Object.assign(result, { settled });
  }
  const run = methods<TaskCalls<T>>(name => (input?: unknown, call?: CallOptions) => invoke(name, input, call), true);
  constructed = true;
  return { run, _ready: stateReady, get closed() { return closed; }, dispose() { close(new Error('Worker executor is closed')); } };
}

async function start<T extends TaskSet<any>, S extends SharedShape<S>>(resource: any, options: ClientOptions<S>, owned: boolean): Promise<Executor<T>> {
  let value: Client<T> | undefined;
  try {
    value = client<T, S>(resource, options, owned);
    await value._ready;
    return value;
  } catch (error) {
    if (value) value.dispose();
    else if (owned) releaseResource(resource);
    throw error;
  }
}
export async function connect<T extends TaskSet<any>, S extends SharedShape<S> = StateFor<T>>(endpoint: any, options: ClientOptions<S>): Promise<Executor<T>> {
  return start<T, S>(endpoint, options, false);
}
export async function spawn<T extends TaskSet<any>, S extends SharedShape<S> = StateFor<T>>(factory: () => any, options: ClientOptions<S>): Promise<Executor<T>> {
  return start<T, S>(factory(), options, true);
}

/** Run handlers on the calling thread. Cancellation is cooperative. */
export function local<T extends TaskSet<S>, S extends SharedShape<S>>(tasks: T, options: { state: S | SharedSource<S> }): Executor<T> {
  let closed = false;
  const source = sourceOf(options.state);
  const run = Object.fromEntries(Object.entries(tasks).map(([name, task]) => [name, async (input: unknown, call: CallOptions = {}) => {
    checkCall(closed, call.signal);
    const controller = new AbortController(), { signal } = controller;
    const abort = () => controller.abort(call.signal?.reason);
    call.signal?.addEventListener('abort', abort, { once: true });
    const timer = call.timeoutMs ? setTimeout(() => controller.abort(new Error('Worker task timed out')), call.timeoutMs) : undefined;
    try { return await task({ state: source.getSnapshot(), signal, isCancelled: () => signal.aborted }, input); }
    finally { clearTimeout(timer); call.signal?.removeEventListener('abort', abort); }
  }])) as TaskCalls<T>;
  return { run, get closed() { return closed; }, dispose() { closed = true; } };
}

/** A task retains one snapshot at or after the requested revision. */
async function atRevision<S extends SharedShape<S>>(reader: SharedReader<S>, revision: number | undefined, signal: AbortSignal): Promise<S> {
  signal.throwIfAborted();
  if (!reader.closed) {
    if (revision === undefined || reader.version >= revision) return reader.current;
    for await (const value of reader.snapshots({ emitCurrent: false, signal })) {
      if (reader.version >= revision) return value;
    }
  }
  throw new Error('Shared state reader closed');
}

export async function serve<T extends TaskSet<any>, S extends SharedShape<S> = StateFor<T>>(tasks: T, options: ServeOptions = {}): Promise<() => void> {
  const endpoint = endpointOf(options.endpoint ?? globalThis), channel = options.channel ?? 'default';
  type Peer = { lifetime: AbortController; running: Map<number, AbortController>; reader?: Promise<SharedReader<S>> };
  const peers = new Map<string, Peer>();
  let closed = false, remove = () => {};

  function close(id: string, peer: Peer, error: Error, notify = true) {
    if (peers.get(id) !== peer) return false;
    peers.delete(id);
    for (const controller of peer.running.values()) controller.abort(error);
    peer.running.clear();
    // Notify first so server disposal isn't reported as a reader transport error.
    if (notify) {
      try { endpoint.postMessage(msg(channel, id, { kind: 'close', message: error.message })); } catch {}
    }
    peer.lifetime.abort(error);
    return true;
  }
  function shutdown(error: Error, failed = false) {
    if (closed) return;
    closed = true;
    remove();
    for (const [id, peer] of peers) close(id, peer, error);
    if (failed) report(options, error);
  }
  function reply(client: string, fields: Fields) {
    try { endpoint.postMessage(msg(channel, client, fields)); }
    catch (error) { shutdown(errorOf(error), true); }
  }
  function hello(client: string) {
    if (!peers.has(client)) {
      const peer: Peer = { lifetime: new AbortController(), running: new Map() };
      peers.set(client, peer);
      const fail = (reason: unknown) => {
        const error = errorOf(reason);
        if (close(client, peer, error)) report(options, error);
      };
      try {
        peer.reader = connectSharedSession<S>({
          endpoint, channel: 'tasks:' + channel + ':' + client,
          timeoutMs: options.timeoutMs, signal: peer.lifetime.signal, onError: fail,
        });
        peer.reader.catch(fail);
      } catch (error) { fail(error); }
    }
    if (peers.has(client)) reply(client, { kind: 'ready' });
  }
  async function run(peer: Peer, id: number, task: Task<any, any, S>, data: Msg) {
    const { client, cancelBuffer } = data;
    const controller = new AbortController(), { signal } = controller;
    const flag = cancelBuffer ? new Int32Array(cancelBuffer, 0, 1) : idle;
    const isCancelled = () => Atomics.load(flag, 0) !== 0 || signal.aborted;
    peer.running.set(id, controller);
    try {
      // A cancel can overtake a call if postMessage itself triggers an abort.
      if (isCancelled()) controller.abort(new Error('Task aborted'));
      const state = await atRevision(await peer.reader!, data.revision, signal);
      signal.throwIfAborted();
      if (isCancelled()) throw new Error('Task aborted');
      const value = await task({ state, signal, isCancelled }, data.input);
      // A result that cannot be cloned fails this call. Keep the client alive.
      if (peers.get(client) === peer) endpoint.postMessage(msg(channel, client, { kind: 'result', id, value }));
    } catch (error) {
      if (peers.get(client) === peer) reply(client, { kind: 'error', id, message: errorOf(error).message });
    } finally { peer.running.delete(id); }
  }
  remove = listen(endpoint, data => {
    if (closed || !valid(data, channel)) return;
    const { client, kind, id, cancelBuffer } = data;
    if (kind === 'hello') return hello(client);
    const peer = peers.get(client);
    if (!peer) return;
    if (kind === 'close') { close(client, peer, new Error('Task client closed'), false); return; }
    if (kind === 'cancel' && id !== undefined) return peer.running.get(id)?.abort(new Error('Task aborted'));
    if (kind !== 'call' || id === undefined || !Number.isSafeInteger(id) || id < 1 || typeof data.task !== 'string') return;
    const task = Object.hasOwn(tasks, data.task) ? tasks[data.task] : undefined;
    if (typeof task !== 'function') return reply(client, { kind: 'error', id, message: 'Unknown task: ' + data.task });
    if (cancelBuffer !== undefined && (typeof SharedArrayBuffer === 'undefined' ||
        !(cancelBuffer instanceof SharedArrayBuffer) || cancelBuffer.byteLength !== 4))
      return reply(client, { kind: 'error', id, message: 'Invalid worker task cancellation buffer' });
    run(peer, id, task, data).catch(error => shutdown(errorOf(error), true));
  }, error => shutdown(error, true));
  return () => shutdown(new Error('Task server closed'));
}

/** Borrow supplied endpoints. Release only workers created by the pool. */
export async function pool<T extends TaskSet<any>, S extends SharedShape<S> = StateFor<T>>(
  workers: readonly any[] | (() => any), options: PoolOptions<S>,
): Promise<PoolExecutor<T>> {
  const owned = !Array.isArray(workers);
  const size = owned ? (options.size ?? Math.max(1, Math.min(4, typeof navigator === 'undefined' ? 4 : (navigator.hardwareConcurrency || 4))))
    : (workers as readonly any[]).length;
  const max = options.maxPending ?? 128;
  if (!Number.isSafeInteger(size) || size < 1) throw new RangeError('Pool size must be a positive integer');
  if (!Number.isSafeInteger(max) || max < 0) throw new RangeError('maxPending must be a non-negative integer');

  const resources: any[] = [], executors: Client<T>[] = [];
  try {
    if (owned) for (let i = 0; i < size; i++) resources.push((workers as () => any)());
    else resources.push(...workers as readonly any[]);
    for (const resource of resources) executors.push(client<T, S>(resource, options, owned));
    await Promise.all(executors.map(executor => executor._ready));
  } catch (error) {
    for (const executor of executors) executor.dispose();
    if (owned) for (const resource of resources.slice(executors.length)) releaseResource(resource);
    throw error;
  }

  let closed = false;
  const idle = executors.slice();
  const queue: { run(executor: Client<T>): void; reject(error: unknown): void }[] = [];
  function release(executor: Client<T>) {
    if (closed) return;
    const next = queue.shift();
    if (next) next.run(executor);
    else idle.push(executor);
  }
  function schedule(key: string, input: () => unknown, call?: CallOptions) {
    return new Promise((resolve, reject) => {
      const signal = call?.signal;
      checkCall(closed, signal, true);
      if (!idle.length && queue.length >= max) throw new Error('Worker pool queue overflow');
      const cleanup = () => signal?.removeEventListener('abort', abort);
      function abort() {
        const index = queue.indexOf(item);
        if (index < 0) return;
        queue.splice(index, 1);
        item.reject(signal?.reason ?? new Error('Task aborted'));
      }
      const item = {
        reject(error: unknown) { cleanup(); reject(error); },
        run(executor: Client<T>) {
          cleanup();
          let result: TaskPromise<unknown>;
          try { result = executor.run[key](input() as never, call) as TaskPromise<unknown>; }
          catch (error) { release(executor); reject(error); return; }
          // Cancellation rejects immediately, but only actual completion frees
          // the worker. Release it before a successful batch schedules more.
          result.settled.then(() => release(executor));
          result.then(value => result.settled.then(() => resolve(value)), reject);
        },
      };
      const executor = idle.shift();
      if (executor) item.run(executor);
      else {
        queue.push(item);
        signal?.addEventListener('abort', abort, { once: true });
        if (signal?.aborted) abort();
      }
    });
  }
  const run = methods<TaskCalls<T>>(key => (input?: unknown, call?: CallOptions) => schedule(key, () => input, call));
  const map = methods<PoolExecutor<T>['map']>(key => async (inputs: readonly unknown[], call?: CallOptions & { chunkSize?: number }) => {
    checkCall(closed, call?.signal, true);
    const results = new Array(inputs.length), width = call?.chunkSize ?? size;
    if (!Number.isSafeInteger(width) || width < 1) throw new RangeError('chunkSize must be a positive integer');
    let next = 0, failed = false;
    async function feed() {
      try {
        while (!failed && next < inputs.length) {
          const index = next++;
          results[index] = await schedule(key, () => inputs[index], call);
        }
      } catch (error) { failed = true; throw error; }
    }
    await Promise.all(Array.from({ length: Math.min(width, size, inputs.length) }, feed));
    return results;
  });
  function dispose() {
    if (closed) return;
    closed = true;
    const error = new Error('Worker pool is closed');
    for (const queued of queue.splice(0)) queued.reject(error);
    for (const executor of executors) executor.dispose();
  }
  return { run, map, size, get closed() { return closed; }, dispose };
}
