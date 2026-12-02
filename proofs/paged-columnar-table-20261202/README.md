# Paged fixed-width table — real-road qualification

**Proof only. No production API, runtime, codec, or wire-format change.** This continues the existing persistent-columnar investigation; it does not introduce another layout. The candidate is the existing \`table-paged-runs.mjs\` implementation and its \`editMany\` block grouping, immutable two-level directory pages, coalesced contiguous scans, and root-only worker publication.

## Question

Does copying each touched fixed-width column block once per revision pay off in a real two-reader workload, compared with the current \`SharedList\`-per-column schema? The candidate may help full scans and dense edits, but can amplify a one-row or scattered sparse edit by copying a whole block. This proof explicitly includes both clustered and scattered edits so the tradeoff is visible.

## Fixture and schema

Use the pinned 2025 TIGER/Line Los Angeles County road-centerline fixture acquired in [run 46334916503](https://github.com/natanelia/zerocopy/actions/runs/46334916503), artifact [15339676928](https://github.com/natanelia/zerocopy/actions/runs/46334916503/artifacts/15339676928). The 1k case is the first 1,000 rows of the pinned 10k file. The benchmark keeps six real scalar fields: \`left\`, \`bottom\`, \`right\`, \`top\`, \`kind\`, and \`active\`. Geometry arrays and strings are intentionally outside this fixed-width screen; this is not a full road editor or HD-map benchmark.

The table uses Float64 bounds, Uint8 road kind, and byte booleans. The SharedList control uses the current numeric/boolean list codecs. The JSON control stores the same six scalar fields in an object map. A duplicate JSON and duplicate SharedList arm provide A/A noise controls. Native Map is included as an immutable-copy control: the owner clones the Map for each revision and structured-clones each full snapshot to both workers.

## Workload and method

- Pinned current-main runtime base `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`; the workflow rejects a moved main or any non-proof source diff. Node 22.23.5 Linux x64; six measured fresh-process rounds per arm and size, plus one excluded warmup. Arm order rotates and reverses on alternating rounds. The reported nearest-rank p95 with six samples equals the maximum and is descriptive only, not a stable tail estimate.
- 1k, 10k, and 100k rows; two actual Node Worker threads per trial.
- Five spatial queries per publication: one full-extent active-road scan and four bounded windows with kind filters. Every result is checked against an independent row oracle.
- 1,024 deterministic point reads per publication (all rows at 1k), with a stable string-key index for list/table arms. Every point-read sum is checked.
- Six sequential revisions: one-field; metadata-only; 25-row clustered multi-column; 25-row scattered multi-column; 1% scattered; and 10% scattered dense. Each phase reports input preparation, owner mutation, payload construction, two-reader publication/query round trip, attach, scan and point-read time separately.
- Every worker retains all seven roots (initial plus six revisions). After timing, both workers compute full SHA-256 digests of every retained root; every digest must match the independent owner-side oracle.
- JSON and SharedList use \`getWorkerData\`/\`initWorker\` with shared memory. The paged table uses its existing full handshake followed by root-only \`openPublisher\`/\`openReader\` publications. This transport distinction is measured as part of the end-to-end result; do not attribute it solely to block copying.
- Arena used-prefix bytes and capacity are reported separately from process high-water RSS. Used-prefix growth is allocation accounting, not live bytes. RSS is a process high-water metric, not exact peak or a GC measurement.

The benchmark includes no artificial pauses, forced GC, renderer, GPU, external services, or production data. It does not compare Node numbers with browser numbers.

## Reproduction

From this branch after the pinned fixture artifact is downloaded into \`road-input/\`:

\`\`\`sh
bun install --frozen-lockfile
bun run build:wasm && bun run build:browser
node --test proofs/persistent-columnar-table-20261127/table-paged.test.mjs proofs/persistent-columnar-table-20261127/table-paged-session.test.mjs proofs/persistent-columnar-table-20261127/table-paged-runs.test.mjs proofs/persistent-columnar-table-20261127/table-paged-fast.test.mjs
node proofs/paged-columnar-table-20261202/bench.mjs paged-results-100000.json 6 100000
\`\`\`

The read-only workflow runs one size per job and retains raw JSON plus the paired summary. It downloads and SHA-256 verifies the existing public fixture artifact; no credentials beyond read-only repository/artifact access are used.

## Gate

A scan-only win is not enough. Promotion requires a useful complete worker round-trip or repeated application-sequence gain without material one-field, metadata-only, scattered-sparse, point-read, or dense regressions, and with bounded allocation-prefix growth and process memory. If the table loses on realistic sparse edits or only wins in its synthetic scan kernel, reject it and preserve the evidence. Browser/Bun qualification is a follow-up only if this Node gate clears. No production PR, merge, publication, deployment, package release, or settings change is part of this proof.


## Harness correction — 2 December 2026

The first real-road workflow, [46913615832](https://github.com/natanelia/zerocopy/actions/runs/46913615832), passed fixture verification, WASM/browser builds, and all paged-table lifecycle tests at 1k, 10k, and 100k. The benchmark then failed in every size before producing timing artifacts. The worker history recorded the initial root twice (once during `init`, then again before the first `publish`) and consequently omitted the final published root. The independent seven-root digest check correctly caught this bookkeeping defect.

The harness now keeps the initial root once and records each new root only after the publication is accepted. It also checks retained-root count explicitly before comparing every digest. No runtime or table implementation changed. The failed run supplies no performance measurements; only a complete successful rerun may be interpreted.


## Current execution status — 2 December 2026

Harness fix commit: `780a237562f09f5393a1401a285172f1fbe6a6d4`. It changes only the proof benchmark and this README; no runtime source or public contract changed. The GitHub Actions listing still shows only the failed pre-fix run `46913615832`; no run is associated with the corrected commit. A local clone attempt was also unavailable because this environment could not resolve `github.com`; only Node 22.16.0 is installed here (the proof requires the pinned Bun and Rust/WASM toolchain). Therefore the corrected benchmark remains **unexecuted and unverified**. Do not interpret the failed run as performance evidence or promote this prototype. Resume the existing branch by running its push-triggered workflow from a Git client that can trigger Actions, then consume all three size artifacts before making a design decision.
