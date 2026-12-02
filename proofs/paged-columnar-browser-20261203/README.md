# Paged columnar DedicatedWorker qualification — 3 December 2026

**Proof only. No production API, runtime, codec, or wire-format change.** This is the worker/browser integration follow-up to the Node real-road screen in [the paged-table proof](../paged-columnar-table-20261202/README.md). It reuses the exact table-paged-runs.mjs implementation; it does not change the storage kernel.

## Question

Do the Node results for the fixed-width paged table survive actual browser DedicatedWorkers at four and eight readers, when compared with the strongest existing fixed-width control: six SharedList columns?

The test focuses on application integration: cold worker creation and first useful result, repeated root publications, query and point-read correctness, historical-root retention across edits, negative publication guards, owner allocation growth, and whole process-tree memory.

## Fixture and schema

- Pinned 2025 TIGER/Line Los Angeles County road-centerline fixture from [run 46334916503](https://github.com/natanelia/zerocopy/actions/runs/46334916503), artifact [15339676928](https://github.com/natanelia/zerocopy/actions/runs/46334916503/artifacts/15339676928).
- 100,000 real records, six scalar fields: left, bottom, right, top, kind, and active.
- Candidate: ColumnTable with 256-row blocks, one shared WebAssembly memory, paged immutable directory, and root-only publication.
- Control: existing SharedList per field, shared arena transport, and getWorkerData/initWorker publication with previous-reader reuse.
- Chromium and Firefox; four and eight actual DedicatedWorkers.
- Cross-origin-isolated page, required by the existing shared-WASM runtime.

## Workload and validation

Each fresh-browser trial performs one initial publication and six sequential revisions:

1. One-field kind edit.
2. Two-row active metadata edit.
3. Twenty-five clustered bounds edits.
4. Twenty-five scattered bounds edits.
5. One-percent scattered kind edits.
6. Ten-percent scattered active edits.

Each reader runs two spatial aggregate queries and 128 deterministic point reads at every revision. The owner and all readers keep the initial root plus all six subsequent roots.

Correctness is not sampled: each query count/sum and every point row is checked against an independent typed-array oracle after every publication. At the end, every reader computes a SHA-256 digest over all six columns for all seven retained roots. The oracle digest must match each reader. Negative checks verify wrong-session and malformed-root rejection for the paged transport, and unsupported-version rejection for the existing SharedList transport; the current snapshot must remain unchanged.

The trial order alternates shared then paged, and paged then shared across six measured pairs. One warmup per arm is excluded. Each trial uses a fresh browser process. Raw per-trial data is retained in the workflow artifact.

## Metrics

- Input preparation, owner build, worker creation, first-reader useful result, all-reader first result, and worker-ready time are separate.
- Every revision records owner mutation, payload construction, first-reader response, all-reader group wall time, per-reader round trip, and worker service time.
- Arena allocation-prefix bytes and capacity are reported separately. These are allocation counters, not live memory.
- Linux process-tree PSS is sampled every 100 ms across the Node harness and browser descendants. It is sampled attribution, not an exact peak or production-only memory.
- p95 uses nearest-rank. The per-reader and group-publication p95 values pool correlated revisions within six independent paired trials, so they are descriptive rather than a stable tail guarantee.

No renderer, frame-time, or physical GPU measurement is included. The worker reads are trusted and read-only by API. The underlying shared WebAssembly memory is physically writable; this proof does not claim a security boundary. The separate [directory-page reuse contract probe](../paged-directory-page-reuse-guard-20261203/README.md) documents that assumption and its limits.

## Reproduction

The bounded workflow verifies the pinned main SHA and public fixture digest, builds the existing browser/WASM package, installs Chromium and Firefox, and runs one job per engine/reader-count pair.

~~~sh
bun install --frozen-lockfile
bun run build:wasm && bun run build:browser
bunx playwright install --with-deps chromium firefox
node proofs/paged-columnar-browser-20261203/browser.mjs paged-browser-results.json chromium 4
node proofs/paged-columnar-browser-20261203/browser.mjs paged-browser-results.json firefox 8
~~~

No credentials beyond read-only repository and Actions artifact access are required. No secrets, deployment, package publication, or settings changes.

## Decision gate

Do not promote the table based on a scan-only or one-browser result. Compare the complete first-useful and repeated-publication paths with the existing SharedList control, retain all dense and sparse update costs, and inspect both arena counters and sampled process-tree PSS. A browser regression, incomplete worker result, digest mismatch, stale revision, leaked request, or memory-growth failure blocks the qualification. Results remain evidence only for the serial maintainer; no production PR or merge is part of this branch.
