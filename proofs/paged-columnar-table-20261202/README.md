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


## Completed selective-JSON comparison — 3 Dec 2026 SGT

The bounded follow-up ran on exact proof head `c5b26d581ee190ff432401fb639eadd8a4b8d0d8` in [workflow 46932061344](https://github.com/natanelia/zerocopy/actions/runs/46932061344). All three jobs (1k, 10k and 100k) passed. Each artifact contains 70 records: ten arms × six measured rounds plus one excluded warm-up. All records report `verified: true`; both workers retained and checked all seven roots. The run uses Node 22.23.5/Linux x64, two real Node workers, the pinned 2025 TIGER/Line fixtures, and the same six scalar fields and edit/query sequence described above.

Raw artifacts: [1k](https://github.com/natanelia/zerocopy/actions/runs/46932061344/artifacts/15633154470) · [10k](https://github.com/natanelia/zerocopy/actions/runs/46932061344/artifacts/15634523728) · [100k](https://github.com/natanelia/zerocopy/actions/runs/46932061344/artifacts/15633594955).

### Selective JSON control

The proof-only `valuesView()` shim is copied from held PR #100 at `172839f20b24392d96ba21723fd300efa2e5ee8b`; it changes no runtime source. Paired complete owner-to-worker phase ratios versus the key-based JSON scan were:

| Rows | Median ratio range across phases | Paired wins |
|---:|---:|---:|
| 1k | 0.884–1.142 | mixed |
| 10k | 0.803–0.875 | 6/6 in every phase |
| 100k | 0.795–0.815 | 6/6 in every phase |

At 10k and 100k, direct value iteration makes this JSON scan about 12–20% faster. At 1k the result is mixed and the JSON A/A warm control varied by 8.7%; do not generalize a small-map gain. Crucially, the valuesView JSON arm is still about 2.4–11.8× slower than SharedLists at 10k and 11.5–23.4× slower at 100k. This supports the narrow JSON iteration optimization in #100, not JSON as a competitive structured-column storage representation. Keep #100's existing draft/opt-in hold unchanged.

A/A warm paired ratios (candidate/control) were 1.087 / 1.021 / 0.967 for JSON / valuesView / SharedLists at 1k, 1.002 / 1.006 / 0.983 at 10k, and 0.989 / 1.000 / 1.001 at 100k. The larger-size controls are stable; the 1k JSON cell is noisy.

### Paged table versus the strongest existing control

The table below gives the range across block sizes 256 / 1024 / 4096 of six paired median complete owner-to-worker ratios against SharedLists. Below 1 favors the table; above 1 is a regression.

| Rows | First | Warm | One field | Metadata | Clustered sparse | Scattered sparse | 1% edit | Dense |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1k | 0.908–0.963 | 0.915–1.121 | 0.742–0.975 | 0.886–1.199 | 0.781–0.991 | 0.733–0.852 | 0.801–1.036 | 0.922–1.107 |
| 10k | 1.035–1.062 | 1.369–1.748 | 1.210–1.290 | 1.319–1.457 | 1.395–1.628 | 0.644–0.896 | 0.684–1.211 | 0.920–0.966 |
| 100k | 0.724–0.757 | 0.904–0.945 | 0.562–0.676 | 1.009–1.339 | 0.506–0.835 | 0.258–0.306 | 0.430–0.443 | 1.052–1.139 |

At 100k the paged layout is consistently strong for one-field and sparse edits, but every block size regresses on metadata-only or dense end-to-end work. At 10k, first, warm, one-field, metadata and clustered-sparse phases regress for every block size. No block size dominates. The 1k results are close and mixed. The complete workload gate therefore **fails**: do not advance this table to a production PR or browser/Bun matrix.

At the initial 100k root, paged used-prefix allocation is about 8.93–8.94 MB versus 10.48 MB for SharedLists (14.7% lower), and capacity is 9.76 versus 10.55 MB (7.5% lower). After the dense phase, the paged table uses 9.75–10.31 MB of prefix versus 12.29 MB for SharedLists, but its capacity has grown to 13.96 MB versus 12.39 MB. These are allocator prefix/capacity counters, not live memory, RSS/PSS, reclaimable bytes, or GC savings. The process high-water RSS varies by arm and round; there is no reliable resident-memory improvement claim.

### Decision

Keep the paged table proof-only and stop this general-purpose promotion path. The result does not justify another block-size screen: all three sizes show the same 10k regression pattern and the same 100k metadata/dense tradeoff. Do not rerun the completed Node matrix. Browser/Bun work was gated on a clean Node result and is not warranted now.

There is also a separate correctness/ownership hold: [the directory-page reuse probe](https://github.com/natanelia/zerocopy/tree/proof/paged-directory-page-reuse-guard-20261203) demonstrates that writable shared memory can mutate a reused page and an older retained root. This is not a supported writer operation, but promotion would require an explicit immutable/read-only reader contract or a different ownership design. The current prototype does not establish that contract.

No production source, public API, codec, wire format, PR, merge, publication, deployment or release changed in this run.
