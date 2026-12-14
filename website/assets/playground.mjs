import { checkCapability } from './capability.mjs';
const start = document.querySelector('#start-playground'), apply = document.querySelector('#apply-edit'), stop = document.querySelector('#stop-playground'), stockInput = document.querySelector('#stock');
let state, worker, pending = false, generation = 0;
const log = document.querySelector('#snapshot-log');
const controls = document.querySelector('.playground-controls');
const connectionLabel = start.querySelector('span');
const cards = [...document.querySelectorAll('.snapshot-live')];
const timeline = document.querySelector('#snapshot-history');
const versions = document.querySelector('#history-versions');
const saved = document.querySelector('.snapshot-live.retained');
let readings = [], selectedVersion = 0;

function showSnapshot(version) {
  const snapshot = readings.find(item => item.version === version);
  if (!snapshot) return;
  selectedVersion = version;
  const first = snapshot === readings[0];
  saved.querySelector('h2').textContent = first ? 'First snapshot' : `Snapshot v${version}`;
  saved.querySelector('code').textContent = (first ? 'initial' : 'snapshot') + ".stock.get('headphones')";
  saved.querySelector(':scope > p').textContent = first
    ? 'Keeps the original count after every edit.'
    : 'Reads the count saved at this version.';
  value('retained-value', snapshot.units);
  for (const button of versions.children) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.version) === version));
  }
}

function updateTimeline(next) {
  readings = next;
  // Preserve focus when a new report arrives while a user is inspecting a
  // version. Only a dropped snapshot needs its button removed.
  const kept = new Set(readings.map(item => String(item.version)));
  for (const button of [...versions.children]) {
    if (!kept.has(button.dataset.version)) {
      if (document.activeElement === button) versions.firstElementChild.focus({ preventScroll: true });
      button.remove();
    }
  }
  for (const { version, units } of readings) {
    if (versions.querySelector(`[data-version="${version}"]`)) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.version = version;
    const prefix = document.createElement('span');
    const suffix = document.createElement('span');
    prefix.className = suffix.className = 'sr-only';
    prefix.textContent = 'Snapshot ';
    suffix.textContent = units === 1 ? ' unit' : ' units';
    const label = document.createElement('span');
    label.textContent = 'v' + version;
    button.append(prefix, label, document.createTextNode(' ' + units), suffix);
    button.addEventListener('click', () => {
      showSnapshot(version);
      entry(`Inspecting v${version} · ${units} ${units === 1 ? 'unit' : 'units'}.`);
    });
    versions.append(button);
  }
  timeline.hidden = false;
  if (!kept.has(String(selectedVersion))) {
    entry(`Released v${selectedVersion}. Showing the first snapshot again.`);
    selectedVersion = readings[0].version;
  }
  showSnapshot(selectedVersion);
}

function updateMeters() {
  // Use the same scale in all three panels, including for restocks above 12.
  const limit = Math.max(12, ...cards.map(card => Number(card.dataset.units) || 0));
  for (const card of cards) {
    const filled = Number(card.dataset.units ?? 0) / limit * 12;
    card.querySelectorAll('.stock-meter i').forEach((cell, index) => {
      cell.style.setProperty('--fill', Math.max(0, Math.min(1, filled - index)));
    });
  }
}
function resetReadings() {
  if (readings.length) showSnapshot(readings[0].version);
  readings = [];
  selectedVersion = 0;
  versions.replaceChildren();
  timeline.hidden = true;
  for (const card of cards) {
    delete card.dataset.units;
    card.querySelector('.stock-value').firstChild.textContent = '—';
    card.querySelector('.stock-value span').textContent = 'units';
    card.querySelector('.stock-status').textContent = 'Not loaded';
    card.classList.remove('flash');
  }
  updateMeters();
}
function entry(message) {
  const item = document.createElement('li'); item.textContent = message; log.append(item);
  while (log.children.length > 16) log.firstElementChild.remove();
  log.scrollTop = log.scrollHeight;
}
function value(id, number) {
  const element = document.getElementById(id); element.replaceChildren(document.createTextNode(String(number)));
  const unit = document.createElement('span'); unit.textContent = number === 1 ? 'unit' : 'units'; element.append(unit);
  const availability = document.getElementById(id.replace('-value', '-availability'));
  availability.textContent = number === 0 ? 'Sold out' : 'In stock';
  const card = element.closest('.snapshot-live');
  if (card.dataset.units !== String(number)) {
    card.dataset.units = number;
    updateMeters();
    card.classList.remove('flash');
    void card.offsetWidth;
    card.classList.add('flash');
  }
}
function disconnect() {
  generation++; pending = false; state?.dispose(); worker?.terminate(); state = undefined; worker = undefined;
  controls.classList.remove('connected');
  connectionLabel.textContent = 'Connect a worker';
  resetReadings();
  start.disabled = false; apply.disabled = true; stop.disabled = true; stockInput.disabled = true;
}
checkCapability(() => { start.disabled = false; });
start.addEventListener('click', async () => {
  if (pending || worker) return;
  pending = true; start.disabled = true; const currentGeneration = ++generation;
  connectionLabel.textContent = 'Connecting…';
  log.replaceChildren(); entry('Loading the product catalog.');
  try {
    const [{ SharedMap }, { createState }] = await Promise.all([import('../library/shared.js'), import('../library/state.js')]);
    if (currentGeneration !== generation) return;
    state = createState({ stock: new SharedMap('number').set('headphones', 12) }, { copy: false });
    value('owner-value', 12);
    worker = new Worker(new URL('./snapshot-worker.mjs', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (currentGeneration !== generation) return;
      if (data.type === 'error') { entry(`Error: ${data.message}`); disconnect(); return; }
      if (data.type !== 'snapshot') return;
      const latest = data.readings.at(-1);
      value('reader-value', latest.units);
      updateTimeline(data.readings);
      entry(`Worker v${latest.version} · Current ${latest.units} · First snapshot ${data.readings[0].units}`);
    };
    worker.onerror = error => { if (currentGeneration !== generation) return; entry(`Worker error: ${error.message}`); disconnect(); };
    worker.onmessageerror = () => { if (currentGeneration !== generation) return; entry('Worker returned an unreadable message.'); disconnect(); };
    await state.connect(worker);
    if (currentGeneration !== generation) return;
    controls.classList.add('connected');
    connectionLabel.textContent = 'Connected';
    pending = false; apply.disabled = false; stop.disabled = false; stockInput.disabled = false;
    entry('Connected through shared transport. Each .get() reads locally.');
  } catch (error) { if (currentGeneration === generation) { entry(`Could not connect: ${error.message}`); disconnect(); } }
});
document.querySelector('#stock-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!state || !worker) return;
  if (!stockInput.reportValidity()) return;
  const next = Number(stockInput.value);
  if (!Number.isSafeInteger(next) || next < 0 || next > 200) return;
  if (state.current.stock.get('headphones') === next) {
    entry('The stock count is unchanged. Enter a different number to publish an update.');
    return;
  }
  try {
    state.update('stock', stock => stock.set('headphones', next));
    value('owner-value', state.current.stock.get('headphones'));
    entry(`Owner · ${next} ${next === 1 ? 'unit' : 'units'} (${next === 0 ? 'sold out' : 'in stock'}). Waiting for the worker.`);
  } catch (error) { entry(`Update failed: ${error.message}`); }
});
stop.addEventListener('click', () => { disconnect(); entry('Disconnected. This worker was terminated.'); });
window.addEventListener('pagehide', () => {
  if (worker || pending) {
    disconnect();
    entry('Disconnected when leaving the page.');
  }
});
