// Compatibility entry point for historical proof commands.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { main } from './diagnostics.ts';
export * from './diagnostics.ts';
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try { main(); } catch (error) { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; }
}
