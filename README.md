# Owner-inclusive PSS browser requalification — 4 December 2026

**Proof only.** This is an isolated remeasurement of the existing four-browser real-road qualification. It does not change the shared browser harness, storage implementation, worker protocol, or PR #99.

## Why a separate run

The earlier browser runner imported `proofs/persistent-columnar-table-20261127/process-memory.mjs`. Its process-tree traversal seeded the visited set with the Node owner PID but summed only descendants. The separately qualified helper in `proofs/owner-inclusive-pss-20261204/process-tree-memory.mjs` includes the owner and all reachable descendants and rejects incomplete samples rather than treating missing processes as zero.

This branch copies that independently tested helper and the existing browser runner into a new path. The only runner change is the sampler import and a clarification of the PSS metric label. The existing page and worker modules are reused byte-for-byte from the pinned browser proof base.

## Workload

- Pinned 2025 TIGER/Line Los Angeles County fixture, 100,000 rows.
- Existing SharedList control versus 256-row paged ColumnTable.
- Chromium and Firefox, four and eight actual DedicatedWorkers.
- One warmup per arm and six paired alternating trials per configuration.
- Six sequential revisions, two spatial aggregate queries and 128 deterministic point reads per reader and revision.
- All seven retained roots verified by SHA-256 against the independent typed-array oracle; negative session/root/version checks retained.
- Cold browser launch, first-reader actionable result, all-reader readiness, repeated publication, arena allocation and sampled PSS recorded separately.

## Memory definition

The PSS sampler root is the Node browser harness. Each sample sums the Node owner and every reachable descendant, including browser processes, from Linux `/proc/<pid>/smaps_rollup`. The short-lived `ps` sampler is excluded. If any process in a sample is inaccessible or has exited, that sample is incomplete and contributes no PSS value.

`peakSampledProcessTreePssKiB` is the maximum complete sampled sum at a 100 ms interval. It is **not** exact peak RSS/PSS, a guarantee of capturing short-lived peaks, or production-only browser memory. The owner is intentionally included. Historical descendant-only PSS values from the old harness are not directly comparable.

Arena used-prefix and capacity counters remain separate from PSS. No renderer, frame-time, or physical GPU measurement is made. Worker access is trusted/read-only by API; shared WebAssembly memory is physically writable.

## Reproduction

The workflow pins main to `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`, checks the proof delta against the original browser proof base `34131370cf92bc8ed30e21efeb14c76d2201b7bf`, verifies the public fixture SHA-256, runs the sampler contract tests, builds the existing WASM/browser package, and executes the four engine/reader configurations.

No secrets, write permissions, publication, deployment, or repository settings are used. Artifacts retain raw per-trial JSON, including complete and incomplete PSS sample counts.

## Decision gate

Treat this as a corrected measurement, not a measured improvement. Compare the two arms within this run only. Do not subtract old descendant-only PSS values from new owner-inclusive values. Any incomplete sample counts, worker correctness failure, digest mismatch, stale revision, or browser failure blocks the corresponding configuration. Results are evidence for the serial maintainer; no production change or merge is part of this branch.
