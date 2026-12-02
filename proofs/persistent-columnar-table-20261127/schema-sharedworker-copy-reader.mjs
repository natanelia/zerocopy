import { connectSharedSession } from '/dist/worker.js';
import { get, pointMetadata, scanMixedBlocks } from './schema-lane-runtime.mjs';
import { digest } from './lane-fixture.mjs';

const mode = 'schema-mixed-packed-column-bulk-direct-row-occupancy32-fieldwise-proof';

function rootOf(value) {
  const columns = Object.create(null);
  for (const [name, collection] of Object.entries(value)) {
    if (name !== 'index') columns[name] = collection;
  }
  return { index: value.index, columns };
}

async function hashText(value) {
  const bytes = new TextEncoder().encode(value);
  const result = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(result), byte => byte.toString(16).padStart(2, '0')).join('');
}

self.addEventListener('connect', event => {
  const port = event.ports[0];
  const history = new Map();
  port.start();

  const sendError = (type, id, error) => {
    port.postMessage({
      type,
      id,
      message: String(error && error.message || error),
      stack: typeof (error && error.stack) === 'string' ? error.stack : undefined,
    });
  };

  port.addEventListener('message', event => {
    const message = event.data;
    if (!message || typeof message.type !== 'string') return;

    void (async () => {
      if (message.type === 'query') {
        const root = history.get(message.revision);
        if (!root) throw new Error('missing retained revision ' + message.revision);
        const started = performance.now();
        const profile = {};
        const visible = scanMixedBlocks(mode, root, message.query, profile);
        if (!Array.isArray(visible)) throw new Error('query returned no complete result');
        const visibleHash = await hashText(JSON.stringify(visible));
        const points = message.ids.map(id => pointMetadata(mode, root, id, 'selective'));
        const selected = get(mode, root, message.selectedId);
        port.postMessage({
          type: 'proof-result',
          id: message.id,
          revision: message.revision,
          visibleCount: visible.length,
          visibleHash,
          points,
          selected,
          serviceMs: performance.now() - started,
          blocksVisited: profile.blocksVisited,
          scratchBytes: profile.scratchBytes,
        });
      } else if (message.type === 'verify') {
        const digests = [];
        for (const revision of message.revisions) {
          const root = history.get(revision);
          if (!root) throw new Error('missing retained revision ' + revision);
          const value = await digest(message.size, id => get(mode, root, id));
          digests.push({ revision, size: value.size, hash: value.hash });
        }
        const current = history.get(message.revisions[message.revisions.length - 1]);
        let readOnly = false;
        try { current.index.set('__copy-proof-write__', -1); }
        catch (error) { readOnly = /read-only/.test(String(error && error.message || error)); }
        if (!readOnly) throw new Error('reader index accepted a write');
        port.postMessage({ type: 'proof-verified', id: message.id, digests, readOnly });
      } else if (message.type === 'ping') {
        port.postMessage({ type: 'proof-pong', id: message.id, revisions: [...history.keys()] });
      }
    })().catch(error => sendError('proof-error', message.id, error));
  });

  void (async () => {
    const reader = await connectSharedSession({
      endpoint: port,
      channel: 'columnar-sharedworker-copy-proof',
      timeoutMs: 120000,
      onError: error => sendError('reader-error', undefined, error),
    });
    const retain = (value, version) => {
      history.set(version, rootOf(value));
      port.postMessage({ type: 'version', version });
    };
    retain(reader.current, reader.version);
    reader.subscribe(retain);
    port.postMessage({
      type: 'ready',
      version: reader.version,
      crossOriginIsolated: self.crossOriginIsolated === true,
      sharedArrayBuffer: typeof SharedArrayBuffer !== 'undefined',
      // connectSharedSession has already attached the copied bytes to this reader's WASM memory.
      sharedMemoryAttached: true,
    });
  })().catch(error => sendError('reader-error', undefined, error));
});
