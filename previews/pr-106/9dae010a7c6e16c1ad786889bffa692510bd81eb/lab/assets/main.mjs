import { findResults, resultSnippet, validateSearchIndex } from './search.mjs';

// WebKit can evaluate this module before <body> exists during navigation.
// Observe its insertion rather than awaiting DOMContentLoaded: module
// evaluation itself may delay that event in some engines.
if (!document.body) {
  await new Promise(resolve => {
    const observer = new MutationObserver(() => {
      if (!document.body) return;
      observer.disconnect();
      resolve();
    });
    observer.observe(document.documentElement, { childList: true });
  });
}
const base = document.body.dataset.base;
const root = document.documentElement;
const toggleTheme = document.querySelector('.theme-switch');
function describeTheme() {
  const light = root.dataset.theme === 'light';
  toggleTheme.title = light ? 'Switch to dark theme' : 'Switch to light theme';
  toggleTheme.setAttribute('aria-label', toggleTheme.title);
  document.querySelector('meta[name="theme-color"]').content = light ? '#ffffff' : '#08090d';
}
describeTheme();
toggleTheme.addEventListener('click', () => {
  root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
  describeTheme();
  try { localStorage.setItem('zerocopy-theme', root.dataset.theme); } catch { /* A tab-local preference still works. */ }
  document.dispatchEvent(new Event('themechange'));
});

if (!/Mac|iPhone|iPad/.test(navigator.platform)) document.querySelector('.search-open kbd').textContent = 'Ctrl K';

const dialog = document.querySelector('.search-dialog');
const input = document.querySelector('#search-input');
const resultList = document.querySelector('#search-results');
const status = document.querySelector('#search-status');
const retry = document.querySelector('#search-retry');
let searchData, loading, notifyTimer, searchOpener;
export function notify(text) {
  const toast = document.querySelector('.toast');
  toast.textContent = text; toast.classList.add('visible');
  clearTimeout(notifyTimer); notifyTimer = setTimeout(() => toast.classList.remove('visible'), 2300);
}
let copiedButton, copyFeedbackTimer;
export function confirmCopy(button, message = 'Copied.') {
  copiedButton?.removeAttribute('data-copy-success');
  clearTimeout(copyFeedbackTimer);
  button.setAttribute('data-copy-success', '');
  copiedButton = button;
  copyFeedbackTimer = setTimeout(() => {
    button.removeAttribute('data-copy-success');
    copiedButton = undefined;
  }, 1600);
  notify(message);
}
async function openSearch(event) {
  if (dialog.open) return;
  // WebKit doesn't always focus a button on pointer activation.
  searchOpener = event?.currentTarget ?? document.activeElement;
  searchOpener?.focus({ preventScroll: true });
  dialog.showModal(); input.focus();
  if (searchData) search();
  else await loadSearch();
}
function closeSearch() {
  dialog.close();
  if (searchOpener?.isConnected) searchOpener.focus({ preventScroll: true });
}
async function loadSearch() {
  retry.hidden = true;
  status.textContent = 'Loading the local search index…';
  resultList.setAttribute('aria-busy', 'true');
  try {
    loading ??= fetch(base + 'search.json', { cache: 'no-cache' }).then(response => {
      if (!response.ok) throw new Error('Search index unavailable');
      return response.json().then(validateSearchIndex);
    });
    searchData = await loading;
    if (dialog.open) search();
  } catch {
    searchData = undefined; loading = undefined;
    status.textContent = 'Search could not load. Retry, or browse the documentation.';
    retry.hidden = false;
  } finally { resultList.setAttribute('aria-busy', 'false'); }
}
function highlightMatches(element, text, terms) {
  // Match literal terms only. Search results never pass through an HTML parser.
  const lower = text.toLowerCase();
  let offset = 0;
  while (offset < text.length) {
    let start = text.length, length = 0;
    for (const term of terms) {
      const match = lower.indexOf(term, offset);
      if (match >= 0 && match < start) { start = match; length = term.length; }
    }
    element.append(text.slice(offset, start));
    if (!length) break;
    const mark = document.createElement('mark');
    mark.textContent = text.slice(start, start + length);
    element.append(mark);
    offset = start + length;
  }
}
function search() {
  if (!searchData) return;
  const { results, total, terms } = findResults(searchData, input.value);
  resultList.replaceChildren();
  for (const page of results) {
    const item = document.createElement('li');
    const link = document.createElement('a'); link.className = 'search-result'; link.href = base + page.route;
    const title = document.createElement('strong'); highlightMatches(title, page.heading || page.title, terms);
    const context = document.createElement('span'); context.className = 'search-context';
    context.textContent = page.heading ? [page.title, page.context].filter(Boolean).join(' › ') : 'Guide';
    const description = document.createElement('p'); highlightMatches(description, terms.length ? resultSnippet(page, terms) : page.description, terms);
    link.append(context, title, description); item.append(link); resultList.append(item);
  }
  status.textContent = !terms.length ? 'Start with a guide, or search for a topic or method.'
    : total ? `${total} matching ${total === 1 ? 'result' : 'results'}${total > results.length ? `; showing ${results.length}` : ''}.`
    : 'No results. Try a collection name, method, or a shorter phrase.';
}
document.querySelectorAll('.search-open').forEach(button => button.addEventListener('click', openSearch));
document.querySelector('.search-close').addEventListener('click', closeSearch);
retry.addEventListener('click', async () => { input.focus(); await loadSearch(); });
resultList.addEventListener('click', event => { if (event.target.closest('a')) closeSearch(); });
dialog.addEventListener('cancel', event => { event.preventDefault(); closeSearch(); });
dialog.addEventListener('click', event => { if (event.target === dialog) { const box = dialog.getBoundingClientRect(); if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) closeSearch(); } });
input.addEventListener('input', search);
dialog.addEventListener('keydown', event => {
  if (event.key === 'Escape') { event.preventDefault(); closeSearch(); return; }
  const links = [...resultList.querySelectorAll('a')];
  const index = links.indexOf(document.activeElement);
  if (event.key === 'ArrowDown' && links.length) { event.preventDefault(); links[(index + 1) % links.length].focus(); }
  if (event.key === 'ArrowUp' && links.length) { event.preventDefault(); if (index <= 0) input.focus(); else links[index - 1].focus(); }
  if (event.key === 'Enter' && document.activeElement === input && links.length) { event.preventDefault(); links[0].click(); }
});
document.addEventListener('keydown', event => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); openSearch(); } });
const menuButton = document.querySelector('.menu-toggle');
const nav = document.querySelector('#mobile-nav');
function setMenu(open) {
  nav.hidden = !open;
  menuButton.setAttribute('aria-expanded', String(open));
}
menuButton.addEventListener('click', () => setMenu(nav.hidden));
matchMedia('(max-width: 900px)').addEventListener('change', () => setMenu(false));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !nav.hidden) { setMenu(false); menuButton.focus(); }
});
document.addEventListener('click', event => {
  if (!nav.hidden && !event.target.closest('.menu-toggle')) setMenu(false);
});
document.addEventListener('focusin', event => {
  if (!nav.hidden && !event.target.closest('#mobile-nav,.menu-toggle')) setMenu(false);
});
document.addEventListener('click', async event => {
  const button = event.target.closest('.copy-code, .copy-page');
  if (!button) return;
  button.removeAttribute('data-copy-success');
  try {
    let text;
    if (button.matches('.copy-code')) text = button.closest('.code-block').querySelector('code').textContent;
    else { const response = await fetch(button.dataset.markdown); if (!response.ok) throw new Error('Unavailable'); text = await response.text(); }
    await navigator.clipboard.writeText(text);
    confirmCopy(button);
  } catch { notify('Copy was blocked. Select the code and copy it manually.'); }
});
