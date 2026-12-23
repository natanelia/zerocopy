import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { unzipSync, strFromU8 } from 'fflate';
import { extractText } from '../../scripts/doc-examples.mjs';

const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const examples = [
  {
    slug: 'nodejs', runtime: 'node', doc: '../content/nodejs.md',
    scripts: { start: 'node main.mjs' },
    files: [['main.mjs', 'node-owner', 'js'], ['worker.mjs', 'node-reader', 'js']],
  },
  {
    slug: 'getting-started', runtime: 'browser', doc: '../../docs/getting-started.md',
    scripts: { start: 'vite --host 127.0.0.1', build: 'vite build' },
    files: [
      ['index.html', 'starter-html', 'html'], ['vite.config.mjs', 'starter-vite-config', 'js'],
      ['main.ts', 'readme-direct-owner', 'ts'], ['state.worker.ts', 'readme-direct-reader', 'ts'],
    ],
  },
];

for (const { slug, runtime, doc, scripts, files } of examples) {
  test(`the ${runtime} starter contains exactly the documented project`, () => {
    const source = readFileSync(new URL(doc, import.meta.url), 'utf8');
    const html = readFileSync(new URL(`../_site/docs/${slug}/index.html`, import.meta.url), 'utf8');
    const [_, data, name] = html.match(/href="data:application\/zip;base64,([^"]+)" download="([^"]+)\.zip"/);
    assert.equal(name, 'heaplark-' + runtime);
    const project = unzipSync(Buffer.from(data, 'base64'));
    assert.deepEqual(Object.keys(project).sort(), [...files.map(([file]) => file), 'package.json'].map(file => name + '/' + file).sort());
    const contents = file => strFromU8(project[name + '/' + file]);
    for (const [file, marker, lang] of files) {
      assert.equal(contents(file), extractText(source, marker, lang) + '\n');
    }
    const manifest = JSON.parse(contents('package.json'));
    assert.equal(manifest.name, name);
    assert.equal(manifest.type, 'module');
    assert.equal(manifest.private, true);
    assert.deepEqual(manifest.scripts, scripts);
    assert.equal(manifest.dependencies.heaplark, version);
    assert.ok(source.includes('heaplark@' + manifest.dependencies.heaplark));
    if (runtime === 'browser') assert.ok(source.includes('vite@' + manifest.devDependencies.vite));
  });
}

// The first snippets in these three guides are complete JavaScript examples.
// Exercise the same source a reader or agent gets after link rewriting.
for (const [slug, expected] of [
  ['points', '[ 1, 1, 8, 6 ]\n2\n[ -1, 1, 8, 6 ]\n1\n[ 1, 1, 8, 6 ]'],
  ['numeric', '2'],
  ['builds', '{ jsonViews: true, listBatchEdits: true }'],
]) {
  test(`${slug} example runs against the repository build`, () => {
    const guide = readFileSync(new URL(`../_site/docs/${slug}/index.md`, import.meta.url), 'utf8');
    const source = guide.match(/```[jt]s\n([\s\S]+?)```/)[1];
    const output = execFileSync(process.execPath,
      ['--input-type=module', '--eval', source + (slug === 'numeric' ? '\nconsole.log(count);' : '')],
      { cwd: new URL('../../', import.meta.url), timeout: 10_000, encoding: 'utf8' });
    assert.equal(output.trim(), expected);
  });
}

test('published APIs and starter versions agree across HTML and Markdown', () => {
  for (const path of ['index.md', 'llms.txt', 'docs/builds/index.md', 'docs/builds/index.html']) {
    const text = readFileSync(new URL('../_site/' + path, import.meta.url), 'utf8');
    assert.ok(text.includes('heaplark@' + version), path);
  }
  for (const slug of ['collections', 'sessions', 'memory', 'catalog', 'records', 'columnar']) {
    for (const file of ['index.md', 'index.html']) {
      const text = readFileSync(new URL(`../_site/docs/${slug}/${file}`, import.meta.url), 'utf8');
      assert.doesNotMatch(text, /Package support|0\.2\.1|require the source build/, slug);
    }
  }
});
