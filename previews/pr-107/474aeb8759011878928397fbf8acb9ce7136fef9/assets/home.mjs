import { confirmCopy, notify } from './main.mjs';
import { setupCityDemo } from './city-demo.mjs';
import { memoryScene } from './memory-scene.mjs';

setupCityDemo(document.querySelector('.city-demo'));

const copy = document.querySelector('.copy-install');
copy.disabled = false;
copy.addEventListener('click', async () => {
  copy.removeAttribute('data-copy-success');
  try {
    await navigator.clipboard.writeText(document.querySelector('.install-command code').textContent);
    confirmCopy(copy, 'Install command copied.');
  } catch {
    notify('Select the install command to copy it.');
  }
});

const tabs = [...document.querySelectorAll('[data-code-tab]')];
const steps = [...document.querySelectorAll('[data-step]')];
function selectStep(key) {
  const file = key === 'update' ? 'owner' : key;
  for (const tab of tabs) {
    const active = tab.dataset.codeTab === file;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    document.getElementById(tab.getAttribute('aria-controls')).toggleAttribute('data-inactive', !active);
  }
  for (const step of steps) step.setAttribute('aria-pressed', String(step.dataset.step === key));
  document.querySelector('.code-demo').dataset.show = key;
}

for (const step of steps) step.addEventListener('click', () => selectStep(step.dataset.step));
for (const tab of tabs) {
  tab.addEventListener('click', () => selectStep(tab.dataset.codeTab));
  tab.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs.at(-1) : tabs[1 - tabs.indexOf(tab)];
    selectStep(next.dataset.codeTab);
    next.focus();
  });
}
selectStep('owner');

const reveal = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    reveal.unobserve(entry.target);
    entry.target.classList.add('revealed');
  }
}, { threshold: .13 });
document.querySelectorAll('[data-reveal]').forEach(section => reveal.observe(section));

memoryScene(document.querySelector('.memory-scene'));
