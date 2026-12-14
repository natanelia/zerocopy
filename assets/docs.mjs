const active = document.querySelector('.docs-sidebar [aria-current=page]');
const sidebar = active.closest('aside');
if (active.offsetTop + active.offsetHeight > sidebar.clientHeight) {
  sidebar.scrollTop = active.offsetTop - sidebar.clientHeight / 2;
}

// Highlight the last heading above the reading line without rewriting the
// URL or changing focus. Re-measure after folds, fonts or viewport changes.
const links = [...document.querySelectorAll('.doc-toc nav a')];
const headings = links.map(link => document.getElementById(decodeURIComponent(link.hash.slice(1))));
let current, offsets = [], scheduled = false;
function update() {
  scheduled = false;
  const index = offsets.findLastIndex(offset => offset <= window.scrollY + 120);
  const link = links[index];
  if (link === current) return;
  current?.removeAttribute('aria-current');
  current = link;
  link?.setAttribute('aria-current', 'location');
  if (link) {
    const toc = link.closest('aside');
    if (link.offsetTop < toc.scrollTop || link.offsetTop + link.offsetHeight > toc.scrollTop + toc.clientHeight) {
      toc.scrollTop = link.offsetTop - toc.clientHeight / 2;
    }
  }
}
if (links.length) {
  new ResizeObserver(() => {
    offsets = headings.map(el => el.getBoundingClientRect().top + window.scrollY);
    update();
  }).observe(document.querySelector('.doc-main'));
  window.addEventListener('scroll', () => {
    if (!scheduled) { scheduled = true; requestAnimationFrame(update); }
  }, { passive: true });
}
for (const menu of document.querySelectorAll('.mobile-page-menu, .mobile-docs-menu')) {
  menu.addEventListener('click', event => {
    if (event.target.closest('a')) menu.open = false;
  });
}

const card = document.querySelector('.sharing-card');
if (card) {
  const range = card.querySelector('#worker-count');
  const writer = card.querySelector('#writer-thread');
  const list = card.querySelector('#reader-nodes');
  const buttons = [...card.querySelectorAll('[data-storage]')];
  function render() {
    const count = Number(range.value);
    const shared = card.dataset.model === 'shared';
    card.querySelector('#owner-thread').textContent = writer.selectedOptions[0].text;
    card.querySelector('#worker-count-value').textContent = count;
    card.querySelector('#arena-label').textContent = shared ? 'Shared backing storage' : 'Owner storage';
    card.querySelector('#storage-count').textContent = shared ? '1 backing store' : count + 1 + ' separate stores';
    list.replaceChildren();
    for (let i = 1; i <= count; i++) {
      const node = document.createElement('div');
      node.className = 'reader-node';
      const mode = document.createElement('small');
      mode.textContent = shared ? 'Read-only view' : 'Local copy';
      node.append('Worker ' + i, mode);
      list.append(node);
    }
    buttons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.storage === card.dataset.model)));
  }
  buttons.forEach(button => button.addEventListener('click', () => {
    card.dataset.model = button.dataset.storage;
    render();
  }));
  range.addEventListener('input', render);
  writer.addEventListener('change', render);
  render();
}
