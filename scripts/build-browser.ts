import { minifySync } from 'rolldown/utils';
import { readFileSync, rmSync } from 'node:fs';
// The browser uses the same source and WASM as Bun. Embed WASM so this entry
// does not need Node APIs, asynchronous module initialization, or a fetch URL.
const base64 = (name: string) => JSON.stringify(readFileSync(new URL('../' + name + '.wasm', import.meta.url)).toString('base64'));
const embedded = (signature: string, source: string) => ({
  contents: `function decode(data) {
    if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(data);
    const text = atob(data), bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    return bytes;
  }
  export function ${signature} { return decode(${source}); }`,
  loader: 'js' as const,
});
rmSync('dist', { recursive: true, force: true });
const result = await Bun.build({
  // Keep public function and class names intact for callers and stack traces.
  minify: { whitespace: true, syntax: true },
  entrypoints: ['shared.ts', 'tanstack-db-collection.ts', 'redux.ts', 'worker.ts', 'state.ts', 'numeric.ts', 'columnar.ts', 'records.ts', 'geometry.ts'], naming: '[name].js', target: 'browser', format: 'esm', splitting: true,
  plugins: [{ name: 'embedded-wasm', setup(build) {
    build.onLoad({ filter: /[\\/]wasm-utils\.ts$/ }, () => embedded('loadWasm()', base64('persistent-core')));
    build.onLoad({ filter: /[\\/]numeric-wasm\.ts$/ }, () => embedded('loadNumericWasm(simd)', `simd ? ${base64('numeric-kernels-simd')} : ${base64('numeric-kernels')}`));
    build.onLoad({ filter: /[\\/]geometry-wasm\.ts$/ }, () => embedded('loadGeometryWasm()', base64('geometry-kernels')));
  } }],
});
if (!result.success) { for (const log of result.logs) console.error(log); process.exit(1); }
let bytes = 0;
for (const file of result.outputs) {
  // Shorten locals only. Keep class, function and export names observable.
  const { code, errors } = minifySync(file.path, await file.text(), {
    module: true, compress: false, mangle: { toplevel: true, keepNames: true },
  });
  if (errors.length) throw new AggregateError(errors, file.path);
  bytes += await Bun.write('dist/' + file.path, code);
}

// Bun previously imported the TypeScript sources. Its bundler can give shared
// exports a numeric suffix. Restore only the original declarations on the Bun
// entry path, keeping aliases and class identity across all entry points.
const bunEntries: Record<string, string> = {
  state: 'export { createSharedState as createState } from "./bun-worker.js";',
  redux: 'import "./bun-shared.js"; export * from "./redux.js";',
  'tanstack-db-collection': 'import "./bun-shared.js"; export * from "./tanstack-db-collection.js";',
};
for (const entry of ['shared', 'worker']) {
  const source = await import(`../${entry}.ts`);
  const names = Object.keys(source).filter(key => typeof source[key] === 'function' && source[key].name === key);
  bunEntries[entry] = `${entry === 'worker' ? 'import "./bun-shared.js";' : ''}
import * as api from "./${entry}.js";
export * from "./${entry}.js";
for (const key of ${JSON.stringify(names)}) {
  if (api[key].name !== key) Object.defineProperty(api[key], 'name', { value: key });
}`;
}
for (const [name, code] of Object.entries(bunEntries)) bytes += await Bun.write(`dist/bun-${name}.js`, code);
console.log(`Built ${result.outputs.length} portable modules and ${Object.keys(bunEntries).length} Bun entries: ${bytes} bytes`);
