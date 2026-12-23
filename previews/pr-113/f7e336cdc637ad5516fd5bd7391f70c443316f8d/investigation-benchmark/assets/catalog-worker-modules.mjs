/**
 * Link a run's verified worker sources in dependency order. Every new Worker
 * still executes its own module graph, including the chosen dynamic imports.
 * The only shared resources are the immutable source blobs.
 */
export function createWorkerModules(graph, sources) {
  const urls = new Map();
  const close = () => {
    for (const url of urls.values()) URL.revokeObjectURL(url);
    urls.clear();
  };
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  try {
    for (const [path, imports] of graph) {
      if (urls.has(path) || !sources.has(path)) throw new Error('Unverified or duplicate worker module: ' + path);
      const source = decoder.decode(sources.get(path)), parts = [];
      let cursor = 0;
      for (const [offset, specifier, target] of imports) {
        const url = urls.get(target);
        const quote = source[offset - 1];
        if (!url || !Number.isInteger(offset) || offset < cursor || !specifier.startsWith('.') ||
            (quote !== "'" && quote !== '"') || source[offset + specifier.length] !== quote ||
            !source.startsWith(specifier, offset) ||
            new URL(specifier, 'https://benchmark.invalid/' + path).pathname !== '/' + target) {
          throw new Error('Worker import mismatch in ' + path);
        }
        parts.push(source.slice(cursor, offset), url);
        cursor = offset + specifier.length;
      }
      parts.push(source.slice(cursor));
      urls.set(path, URL.createObjectURL(new Blob(parts, { type: 'text/javascript' })));
    }
    return {
      reads: new URL(urls.get('assets/read-benchmark-owner.mjs')),
      legacy: new URL(urls.get('assets/feature-owner.mjs')),
      close,
    };
  } catch (error) {
    close();
    throw error;
  }
}
