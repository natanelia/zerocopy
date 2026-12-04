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


## Completed real-road screen — 2 December 2026

The corrected harness was run on exact branch head `f49c76696f7ee43e53b31968df2028d0fe5022c3` in [workflow 46921625761](https://github.com/natanelia/zerocopy/actions/runs/46921625761). All three jobs (1k, 10k and 100k) passed the pinned fixture checks, build, table lifecycle tests, paired worker benchmark, and retained-history verification. Each size used six measured rounds plus one excluded warm-up; both real Node workers verified all seven retained roots against the independent oracle.

### Decision from the strongest existing control

Compare `paged-256` against the existing six-`SharedList` schema, not only the much slower whole-record JSON map. The ratios below are medians of six same-round pairs for the complete phase: owner input + owner mutation + payload construction + worker round trip (worker creation is also included in the first phase). A ratio below 1 favors the table.

| Rows | First | Warm | One field | Metadata | Clustered sparse | Scattered sparse | 1% scattered | Dense |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1k | 0.943 (6/6) | 1.418 (1/6) | 1.021 (3/6) | 1.120 (1/6) | 0.711 (6/6) | 1.028 (3/6) | 0.927 (5/6) | 1.099 (2/6) |
| 10k | 1.036 (2/6) | 1.324 (2/6) | 1.424 (0/6) | 1.386 (1/6) | 1.536 (1/6) | 1.056 (3/6) | 0.547 (6/6) | 1.007 (3/6) |
| 100k | 0.842 (6/6) | 1.077 (1/6) | 0.578 (5/6) | 1.133 (3/6) | 0.779 (6/6) | 0.256 (6/6) | 0.461 (6/6) | 1.063 (1/6) |

The 100k table used 8,941,544 bytes of allocation prefixes and 9,764,864 bytes of capacity, versus 10,476,644 and 10,551,296 bytes for SharedLists (14.7% less used prefix, 7.5% less capacity). These are arena allocation counters, not live bytes or resident memory. Do not infer GC savings from them.

Important counterweights at 100k:

- Warm round trips were 7.7% slower end-to-end.
- The metadata-only edit was 13.3% slower.
- Dense edits were 6.3% slower end-to-end even though worker wall time alone was much lower: owner mutation cost was 36.73 ms versus 14.83 ms for SharedLists.
- The 1,024 point-read batch was slower: first-phase max point time 8.42 ms versus 5.68 ms; warm 1.95 ms versus 1.52 ms.
- At 10k, one-field and clustered sparse edits were materially slower. The advantage is therefore size- and workload-dependent, not a general replacement for SharedLists.

**Conclusion:** keep the table experimental. The 100k scattered-sparse and 1%-edit cases are promising, and allocation-prefix use is lower, but warm, metadata, dense, point-read, and 10k controls prevent promotion. Six-sample p95 equals the maximum and is descriptive only. This remains a fixed-width six-scalar road fixture, not a browser, Bun, geometry, or customer-trace result.

### Next bounded comparison: selective JSON scan

The next run adds two proof-only arms that install the exact `valuesView()` method from held draft [PR #100](https://github.com/natanelia/zerocopy/pull/100), pinned to `172839f20b24392d96ba21723fd300efa2e5ee8b`. The method is installed only on the benchmark's `SharedMap` prototype; no production file or public API is changed. It iterates JSON values directly without decoding map keys or performing a key lookup for each row. Point reads still use `getView()`.

The comparison keeps current-main key-based JSON scan, its A/A control, the valuesView scan and its A/A control, SharedLists and its A/A control, native Map, and the three paged block sizes. It reports both worker wall time and complete owner-to-worker phase time. All arms retain and verify seven roots. The result must show whether the table beats the strongest selective JSON and SharedList controls before any production design is considered.

## Coordination notes

- The separate adaptive-query-routing proof [46919930751](https://github.com/natanelia/zerocopy/actions/runs/46919930751) passed but rejected its universal threshold: fixed block scan already beat fixed indexed no-insert, while adaptive routing was tied or slower across most browser/size cells. Its next distinct hypothesis is to treat unbounded full-extent queries separately from finite-cell wide queries; this lane does not duplicate that routing work.
- Worker cancellation PR [#102](https://github.com/natanelia/zerocopy/pull/102) remains a separate draft. The per-iteration overhead proof [46910093655](https://github.com/natanelia/zerocopy/actions/runs/46910093655) shows a 2.70× scan median without options and about 5.4× with signal/timeout options; the block-granularity overhead proof and the unresolved review thread are still outstanding. Do not promote from cancellation-settlement wins alone.
