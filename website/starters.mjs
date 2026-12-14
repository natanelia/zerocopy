import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { extractText } from '../scripts/doc-examples.mjs';

const browser = readFileSync(new URL('../docs/getting-started.md', import.meta.url), 'utf8');
const node = readFileSync(new URL('./content/nodejs.md', import.meta.url), 'utf8');

// Both the walkthrough and the ZIP downloads use the displayed source files.
export const nodeFiles = {
  'main.mjs': extractText(node, 'node-owner', 'js'),
  'worker.mjs': extractText(node, 'node-reader', 'js'),
};
const browserFiles = {
  'index.html': extractText(browser, 'starter-html', 'html'),
  'vite.config.mjs': extractText(browser, 'starter-vite-config', 'js'),
  'main.ts': extractText(browser, 'readme-direct-owner', 'ts'),
  'state.worker.ts': extractText(browser, 'readme-direct-reader', 'ts'),
};

function archive(name, guide, files, scripts) {
  const pin = pkg => {
    const version = guide.match(new RegExp(pkg + '@([0-9]+[.][0-9]+[.][0-9]+)'))?.[1];
    if (!version) throw new Error('Missing version for ' + pkg + ' in the ' + name + ' starter');
    return version;
  };
  const manifest = {
    name: 'zerocopy-' + name, private: true, type: 'module', scripts,
    dependencies: { zerocopy: pin('zerocopy') },
    ...(name === 'browser' && { devDependencies: { vite: pin('vite') } }),
  };
  const project = { ...files, 'package.json': JSON.stringify(manifest, null, 2) };
  const bytes = zipSync(Object.fromEntries(Object.entries(project).map(([path, contents]) =>
    [manifest.name + '/' + path, strToU8(contents + '\n')])), { mtime: new Date(2025, 0, 1) });
  // Small inline downloads also work on a static host and without JavaScript.
  return 'data:application/zip;base64,' + Buffer.from(bytes).toString('base64');
}

export const starters = {
  'getting-started': archive('browser', browser, browserFiles, { start: 'vite --host 127.0.0.1', build: 'vite build' }),
  nodejs: archive('node', node, nodeFiles, { start: 'node main.mjs' }),
};
