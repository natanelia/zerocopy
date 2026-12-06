/** Build inputs and compiler identity for new recordings of either engine. */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = (root: string | URL): string => root instanceof URL ? fileURLToPath(root) : resolve(root);

export function kernelSourceFiles(root: string | URL) {
  const pathRoot = directory(root);
  const files = ['package.json'];
  for (const file of ['scripts/build-wasm.mjs', 'scripts/build-wasm.ts', 'scripts/rust-wasm.mjs', 'scripts/rust-wasm.ts']) {
    if (existsSync(join(pathRoot, file))) files.push(file);
  }
  if (existsSync(join(pathRoot, 'rust/Cargo.toml'))) {
    files.push('rust-toolchain.toml', 'rust/Cargo.toml');
    if (existsSync(join(pathRoot, 'rust/Cargo.lock'))) files.push('rust/Cargo.lock');
    if (existsSync(join(pathRoot, 'rust/wasm-abi.json'))) files.push('rust/wasm-abi.json');
    const walk = (relative: string): void => {
      for (const entry of readdirSync(join(pathRoot, relative), { withFileTypes: true })) {
        const path = `${relative}/${entry.name}`;
        if (entry.isDirectory()) walk(path);
        else if (entry.isFile() && entry.name.endsWith('.rs')) files.push(path);
      }
    };
    walk('rust/src');
  } else {
    files.push(...readdirSync(pathRoot).filter(file => file.endsWith('.as.ts')));
  }
  return [...new Set(files)].sort();
}

export function withKernelSources(root: string | URL, files: string[]) {
  return [...new Set([...files, ...kernelSourceFiles(root)])].sort();
}

export function kernelCompiler(root: string | URL) {
  const pathRoot = directory(root);
  if (existsSync(join(pathRoot, 'rust/Cargo.toml'))) {
    const config = readFileSync(join(pathRoot, 'rust-toolchain.toml'), 'utf8');
    const version = /^channel\s*=\s*"([^"\n]+)"/m.exec(config)?.[1];
    if (!version) throw new Error('Missing pinned Rust compiler');
    return {
      language: 'Rust', version, target: 'wasm32-unknown-unknown',
      binaryen: (JSON.parse(readFileSync(join(pathRoot, 'node_modules/binaryen/package.json'), 'utf8')) as { version: string }).version,
    };
  }
  return {
    language: 'AssemblyScript',
    version: (JSON.parse(readFileSync(join(pathRoot, 'node_modules/assemblyscript/package.json'), 'utf8')) as { version: string }).version,
  };
}
