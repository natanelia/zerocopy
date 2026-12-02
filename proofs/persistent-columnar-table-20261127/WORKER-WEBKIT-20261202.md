# WebKit eight-reader compatibility qualification — Dec 2 SGT

Proof only. This is a separate browser-engine check; it does not change the Chromium/Firefox fixed-arrival evidence or the production runtime.

Base: current main `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`. The test reuses the pinned schema/worker/queue proof from `proof/viewport-fixed-arrivals-20261201` at `8552fa0c5733eec370006f2a75437a48f4979f2d`, and adds a WebKit-only driver plus a separate workflow path. It does not edit the shared Chromium/Firefox driver or its workflow.

## Why this is distinct

The eight-reader mixed-arrival test 46812829775 is complete in Chromium and Firefox, but no WebKit worker result exists. Earlier baseline WebKit isolation diagnostic 37774948192 ran three independent attempts: two succeeded and one failed during concurrent-tab service-worker installation (`installing` timed out and the page remained unisolated). That failure was in website service-worker setup, not the columnar worker queue. The older WebKit readiness branches are far behind current main and are not reused as a current implementation baseline.

This proof checks whether the actual 100k-road browser worker harness can run under WebKit with cross-origin isolation and SharedArrayBuffer, eight readers, real edit/publication, stale viewport suppression, cooperative cancellation, revision/generation guards and retained-root verification. It keeps the three existing arms (drain, identical drain A/A, cancel), 12 bursts per trial and the same pinned 2025 TIGER/Line Los Angeles road fixture. It uses two measured rounds per arm plus one warmup: enough for a compatibility gate, not enough for latency or p95 claims.

## Measurements and safety

The driver records cold startup/first publication, dispatch lag, first useful group, final group, settlement, edit/publication, cancellation acknowledgements, worker replies, retained snapshots and 100 ms sampled process-tree PSS. These are diagnostic only. No renderer/frame or physical GPU timing is measured. PSS includes browser, oracle and retained diagnostics and is not exact peak or production-only memory.

All non-cancelled worker tuples are compared with the independent JSON oracle. Cancelled replies must retain request/revision identity, have the cancellation flag set and expose no partial result. Every burst must settle with zero pending queue work. The useful-dense final query must complete on all eight readers; sparse and useful-dense controls must not be cancelled.

The workflow is isolated to this branch and its own YAML path, uses read-only `contents: read` and `actions: read` permissions, disables checkout credentials, has no secrets or deployment steps, and is bounded to 30 minutes. It downloads only the already-pinned public road-input artifact. The regular CI workflow runs only on main and pull requests to main, so this proof branch does not duplicate the full CI suite.

## Result

Pending. No browser or memory result is claimed until the WebKit job and raw artifact complete. If WebKit cannot provide `crossOriginIsolated`/SharedArrayBuffer under the existing headers, record that as a compatibility limitation rather than changing application isolation policy in this proof.

No production change, PR, merge, release, deployment or publication.


## Run launched — Dec 2 SGT

[Workflow 46821841973](https://github.com/natanelia/zerocopy/actions/runs/46821841973), exact head `4109aa634cf86bd6a6eda410f55e656c2ee54e3a`. The pinned road artifact download and checksum verification passed; Node 22/Bun 1.4.2 setup, Rust/WASM/browser build, WebKit installation, script syntax checks and deterministic queue/cancellation tests all passed. The 100k-road, eight-reader browser replay is in progress. No WebKit result or performance claim yet.
