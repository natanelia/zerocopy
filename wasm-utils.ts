import { readFileSync } from 'node:fs';

// The browser build replaces this module with the embedded kernel.
export function loadWasm(filename: string): Uint8Array {
  return readFileSync(new URL(filename, import.meta.url));
}
