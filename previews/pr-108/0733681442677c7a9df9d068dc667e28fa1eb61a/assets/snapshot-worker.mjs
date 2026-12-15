import { connectSharedSession } from '../library/worker.js';

try {
  const shared = await connectSharedSession({ onError: error => self.postMessage({ type: 'error', message: error.message }) });
  const snapshots = [];
  function report(snapshot, version) {
    // Keep the original handle and at most six updates. Re-read every saved
    // handle here so the demo proves that the older snapshots are still usable.
    snapshots.push({ version, stock: snapshot.stock });
    if (snapshots.length > 7) snapshots.splice(1, 1);
    const readings = snapshots.map(({ version, stock }) => ({ version, units: stock.get('headphones') }));
    self.postMessage({ type: 'snapshot', readings });
  }
  report(shared.current, shared.version);
  shared.subscribe(report);
} catch (error) { self.postMessage({ type: 'error', message: error.message }); }
