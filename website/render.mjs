import { marked } from 'marked';
import ts from 'typescript';
import { icon } from './icons.mjs';
import { posix } from 'node:path';
import { repository } from './config.mjs';

export const escape = text => String(text).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const unescape = text => text.replace(/&(amp|lt|gt|quot|#39|#x27);/g, (_, name) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'" }[name]));
/** Use the project's TypeScript scanner, not client-side highlighting code. */
export function highlight(code, language = 'ts') {
  if (!/^(ts|tsx|js|jsx|typescript|javascript)$/.test(language)) return escape(code);
  const scan = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard, code);
  let html = '';
  for (let kind = scan.scan(); kind !== ts.SyntaxKind.EndOfFileToken; kind = scan.scan()) {
    const cls = kind >= ts.SyntaxKind.FirstKeyword && kind <= ts.SyntaxKind.LastKeyword ? 'kw'
      : [ts.SyntaxKind.StringLiteral, ts.SyntaxKind.NoSubstitutionTemplateLiteral, ts.SyntaxKind.TemplateHead, ts.SyntaxKind.TemplateTail].includes(kind) ? 'str'
      : [ts.SyntaxKind.SingleLineCommentTrivia, ts.SyntaxKind.MultiLineCommentTrivia].includes(kind) ? 'comment'
      : kind === ts.SyntaxKind.NumericLiteral ? 'num'
      : kind === ts.SyntaxKind.Identifier && /^[A-Z]/.test(scan.getTokenText()) ? 'type'
      : kind === ts.SyntaxKind.Identifier && code[scan.getTextPos()] === '(' ? 'fn' : '';
    const text = escape(scan.getTokenText());
    html += cls ? `<span class="${cls}">${text}</span>` : text;
  }
  return html;
}
export function codeBlock(code, label = 'TypeScript', language = 'ts') {
  return `<div class="code-block"><div class="code-label"><span>${escape(label)}</span><button type="button" class="copy-code" aria-label="Copy ${escape(label)} code">${icon('copy', 14)}${icon('check', 14)}Copy</button></div><pre tabindex="0"><code>${highlight(code, language)}</code></pre></div>`;
}
export function slug(text) {
  return unescape(text.replace(/<[^>]*>/g, '').replace(/[`*~]/g, '')).toLowerCase().replace(/[^\p{L}\p{N}\p{M}_\-\s]/gu, '').replace(/\s/g, '-');
}
/** Text from our checked-in HTML, before code-copy controls are added. */
function plainText(html) {
  return unescape(html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, ' '))
    .replace(/&nbsp;/g, ' ').replace(/&#(x[\da-f]+|\d+);/gi, (match, value) => {
      const code = value[0].toLowerCase() === 'x' ? parseInt(value.slice(1), 16) : Number(value);
      return code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }).replace(/\s+/g, ' ').trim();
}

/** Share the renderer's actual heading IDs with the local search index. */
function searchSections(html) {
  const headings = [...html.matchAll(/<h([2-6]) id="([^"]+)">([\s\S]*?)<\/h\1>/g)];
  const sections = [{ id: '', title: '', context: '', text: plainText(html.slice(0, headings[0]?.index ?? html.length)) }];
  const ancestors = [];
  for (let index = 0; index < headings.length; index++) {
    const heading = headings[index], depth = Number(heading[1]);
    const title = plainText(heading[3].replace(/<a class="heading-link"[\s\S]*?<\/a>/g, ''));
    while (ancestors.length && ancestors.at(-1).depth >= depth) ancestors.pop();
    sections.push({ id: heading[2], title, context: ancestors.map(item => item.title).join(' › '),
      text: plainText(html.slice(heading.index + heading[0].length, headings[index + 1]?.index ?? html.length)) });
    ancestors.push({ depth, title });
  }
  return sections;
}
/** Only checked-in Markdown is rendered. Search input never enters this renderer. */
export function renderMarkdown(source, file, routes, base) {
  const toc = [], used = new Set();
  // Prevent duplicate h1s: the page shell supplies the title.
  let html = marked.parse(source.replace(/^# .+\r?\n/, ''), { gfm: true, headerIds: false });
  for (const match of html.matchAll(/<a\b[^>]*\b(?:id|name)="([^"]+)"/g)) used.add(match[1]);
  html = html.replace(/<h([2-6])(?:\s+[^>]*)?>([\s\S]*?)<\/h\1>/g, (_, depth, text) => {
    const original = slug(text); let id = original, count = 0;
    while (used.has(id)) id = `${original}-${++count}`;
    used.add(id);
    if (+depth <= 3) toc.push({ id, text: unescape(text.replace(/<[^>]*>/g, '')), depth: +depth });
    return `<h${depth} id="${id}">${text}<a class="heading-link" href="#${id}" aria-label="Link to ${escape(unescape(text.replace(/<[^>]*>/g, '')))}">#</a></h${depth}>`;
  });
  const sections = searchSections(html);
  html = html.replace(/href="([^"]*)"/g, (_, raw) =>
    `href="${escape(documentLink(unescape(raw), file, routes, base))}"`);
  html = html.replace(/<pre><code(?: class="language-([^"]+)")?>([\s\S]*?)<\/code><\/pre>/g,
    (_, lang = 'text', code) => codeBlock(unescape(code).replace(/\n$/, ''), lang, lang));
  html = html.replace(/<table>/g, '<div class="table-scroll" tabindex="0"><table>').replace(/<\/table>/g, '</table></div>');
  return { html, toc, sections };
}

/** Use the same public paths for rendered guides and their standalone Markdown. */
function documentLink(href, file, routes, base) {
  if (/^(https?:|mailto:|#)/i.test(href)) return href;
  if (/^[a-z][a-z\d+.-]*:/i.test(href)) return '#';
  const hash = href.indexOf('#'), path = hash < 0 ? href : href.slice(0, hash), fragment = hash < 0 ? '' : href.slice(hash);
  const resolved = posix.normalize(posix.join(posix.dirname(file), path));
  const legacy = resolved === 'README.md' ? {
    '#build-from-source': 'docs/getting-started/#install-the-source-package',
    '#read-shared-state-directly': 'docs/getting-started/',
    '#run-a-typed-task': 'docs/tasks/',
    '#performance': 'docs/benchmarks/',
    '#memory-shared-vs-immutablejs-vs-native': 'docs/benchmarks/#memory-shared-vs-immutablejs-vs-native',
    '#reproduce-the-timing-and-memory-comparisons': 'docs/benchmarks/#reproduce-the-timing-and-memory-comparisons',
  }[fragment] : undefined;
  const demo = resolved === 'website/README.md' ? { '#playground': 'playground/', '#benchmark-lab': 'lab/', '#product-catalog-comparison': 'compare/', '#feature-attribute-example': 'compare/', '#catalog-benchmark': 'investigation-benchmark/', '#feature-map-benchmark': 'investigation-benchmark/', '#log-explorer': 'historical/log-explorer/', '#investigation-benchmark': 'historical/log-benchmark/', '#side-by-side-comparison': 'historical/log-compare/' }[fragment] : undefined;
  const route = routes.get(resolved);
  if (demo || legacy) return base + (demo || legacy);
  if (route !== undefined) return base + route + fragment;
  if (resolved.startsWith('docs/assets/')) return base + resolved.slice(5) + fragment;
  return repository + '/blob/main/' + resolved + fragment;
}

/**
 * Rewrite inline links in source order without reformatting the Markdown or
 * touching examples. A fragment needs a page URL when guides are concatenated.
 */
export function linkedMarkdown(source, file, routes, base) {
  source = source.replaceAll('\r\n', '\n');
  let output = '', cursor = 0;
  marked.walkTokens(marked.lexer(source), token => {
    if (!['link', 'image', 'code', 'codespan'].includes(token.type)) return;
    // The label may contain its own code spans. Handle it as part of the
    // link so traversal never consumes a matching span later in the guide.
    if (token.type === 'link' || token.type === 'image') token.tokens = [];
    const start = source.indexOf(token.raw, cursor);
    if (start === -1) return;
    const end = start + token.raw.length;
    output += source.slice(cursor, start);
    cursor = end;
    if (!token.href || /^(https?:|mailto:)/i.test(token.href)) {
      output += token.raw;
      return;
    }
    const url = token.href.startsWith('#') ? base + routes.get(file) + token.href
      : documentLink(token.href, file, routes, base);
    output += token.raw.replace('](' + token.href, '](' + url);
  });
  return (output + source.slice(cursor)).replace(/^<!-- example: [\w-]+ -->\n/gm, '').trimEnd() + '\n';
}
