// Compatibility entry point for existing tooling and recorded proof commands.
import { fileURLToPath } from 'node:url';
import { main } from './serve.ts';
export * from './serve.ts';
if (process.argv[1] === fileURLToPath(import.meta.url)) main();
