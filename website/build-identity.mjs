import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join, posix } from 'node:path';
import ts from 'typescript';

// Hash the complete copied library, including embedded-Wasm chunks. Hashing
// shared.js alone does not identify the implementation imported by that entry.
export function fileHashes(directory, names) {
  return Object.fromEntries([...names].sort().map(name => [name,
    createHash('sha256').update(readFileSync(join(directory, name))).digest('hex'),
  ]));
}

function version(command, args) {
  try { return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return null; }
}

// Record only module specifiers, never matching text in comments or data.
// Emit dependencies first so each verified file needs a single Blob URL.
function workerModules(directory) {
  const graph = [], seen = new Set(), pending = new Set();
  function visit(path) {
    if (seen.has(path)) return;
    if (pending.has(path)) throw new Error('Circular benchmark import in ' + path);
    pending.add(path);
    const source = readFileSync(join(directory, path), 'utf8');
    const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
    const imports = [];
    function scan(node) {
      let literal;
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) literal = node.moduleSpecifier;
      else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) literal = node.arguments[0];
      else if (ts.isNewExpression(node) && node.expression.getText(file) === 'URL' &&
          node.arguments?.[1]?.getText(file) === 'import.meta.url') literal = node.arguments[0];
      if (literal) {
        if (!ts.isStringLiteral(literal) || !literal.text.startsWith('.')) throw new Error('Expected local worker import in ' + path);
        const target = posix.join(posix.dirname(path), literal.text);
        if (!/^(assets|library|vendor)\/[\w.-]+\.m?js$/.test(target)) throw new Error('Unexpected worker module: ' + target);
        visit(target);
        imports.push([literal.getStart(file) + 1, literal.text, target]);
      }
      ts.forEachChild(node, scan);
    }
    scan(file);
    pending.delete(path);
    seen.add(path);
    graph.push([path, imports]);
  }
  visit('assets/read-benchmark-owner.mjs');
  visit('assets/feature-owner.mjs');
  return graph;
}

export function buildIdentity(root, website, benchmarkFiles) {
  const dist = join(root, 'dist');
  let sourceDirty = null;
  try { sourceDirty = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: root, encoding: 'utf8' }).trim() !== ''; }
  catch { /* Archive builds still carry their explicitly supplied source SHA. */ }
  return {
    sourceDirty,
    workerModules: workerModules(join(website, '_site/investigation-benchmark')),
    libraryFilesSHA256: fileHashes(dist, readdirSync(dist).filter(name => name.endsWith('.js'))),
    wasmFilesSHA256: fileHashes(root, readdirSync(root).filter(name => name.endsWith('.wasm'))),
    benchmarkFilesSHA256: fileHashes(join(website, 'assets'), benchmarkFiles),
    vendorFilesSHA256: fileHashes(join(website, '_site/vendor'), ['immutable.mjs', 'immer.mjs', 'version.mjs']),
    buildEnvironment: {
      node: process.version,
      bun: version('bun', ['--version']),
      rustCompiler: version('rustc', ['--version']),
      rustToolchain: /channel\s*=\s*"([^"]+)"/.exec(readFileSync(join(root, 'rust-toolchain.toml'), 'utf8'))?.[1] ?? null,
    },
  };
}
