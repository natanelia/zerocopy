import { readFileSync } from 'node:fs';

const encoded = readFileSync('persistent-core.wasm').toString('base64');
const result = await Bun.build({
  entrypoints: ['arena.ts'],
  outdir: 'dist',
  naming: '[name].js',
  target: 'browser',
  format: 'esm',
  splitting: false,
  plugins: [{
    name: 'proof-embedded-wasm',
    setup(build) {
      build.onLoad({ filter: /[\\/]wasm-utils\\.ts$/ }, () => ({
        contents: `export function loadWasm() {
          const text = atob(${JSON.stringify(encoded)});
          const bytes = new Uint8Array(text.length);
          for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
          return bytes;
        }`,
        loader: 'js',
      }));
    },
  }],
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
if (!result.outputs.some(output => output.path.endsWith('/arena.js'))) {
  throw new Error('proof Arena bundle was not emitted');
}
console.log('Built proof-only dist/arena.js');
