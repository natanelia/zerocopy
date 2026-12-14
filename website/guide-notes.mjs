// Place version differences beside the methods, including when someone lands
// on a heading from search. Both Markdown and HTML get the same paragraphs.
const notes = {
  columnar: [
    ['# Column tables', 'Use the [source build](../website/content/builds.md) for `zerocopy/columnar`. This module is unavailable in npm 0.2.1.'],
  ],
  collections: [
    ['## Read selected JSON fields', 'The [source build](../website/content/builds.md) adds `getView()`. With npm 0.2.1, read the full object with `get()` and access its fields locally.'],
    ['## Lists, stacks, and queues', 'For lists, `setMany()`, typed-array imports, `toFloat64Array()` and `copyToFloat64Array()` require the [source build](../website/content/builds.md). On npm 0.2.1 use `set()` for each list edit and pass an ordinary array to `pushMany()`.'],
  ],
  sessions: [
    ['## Memory and limits', 'The [source build](../website/content/builds.md) adds `transferCopies`. On npm 0.2.1, use `copy: true` for an independent copy and omit `transferCopies`.'],
  ],
  memory: [
    ['## Rust WASM engine', 'This section describes the [source build](../website/content/builds.md), including JSON field views. The npm 0.2.1 package uses `get()` for JSON values.'],
  ],
};

export function guideSource(page, source) {
  for (const [heading, text] of notes[page.slug] ?? []) {
    const anchor = (source.startsWith(heading + '\n') ? '' : '\n') + heading + '\n';
    if (!source.includes(anchor)) throw new Error('Missing section for package note in ' + page.source + ' at ' + heading);
    source = source.replace(anchor, anchor + '\n> **Package support** ' + text + '\n');
  }
  return source;
}
