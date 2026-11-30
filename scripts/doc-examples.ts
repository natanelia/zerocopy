import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

/** Read one named code fence from the documentation, rejecting duplicate markers. */
type FenceLanguage = 'ts' | 'js' | 'html';

export function extract(file: string, name: string, language: FenceLanguage): string {
  const text = readFileSync(resolve(root, file), 'utf8');
  return extractText(text, name, language, file);
}

/** Keep marker/language validation identical for script and HTML examples. */
export function extractText(text: string, name: string, language: FenceLanguage, file = 'Markdown'): string {
  const marker = `<!-- example: ${name} -->`;
  assert.equal(text.split(marker).length, 2, `${file}: expected one ${name} example`);
  const block = text.slice(text.indexOf(marker) + marker.length).match(/^\s*```(ts|js|html)\r?\n([\s\S]*?)\r?\n```/);
  assert.ok(block && block[1] === language, `${file}: missing ${language} fence after ${name}`);
  return block[2];
}

export const browserExamples = [
  { name: 'readme', file: 'docs/worker-sharing.md', owner: 'readme-browser-owner', reader: 'readme-browser-reader', expected: 12 },
  { name: 'guide', file: 'docs/worker-sharing.md', owner: 'browser-owner', reader: 'browser-reader', expected: { ok: true, value: 12 } },
];
