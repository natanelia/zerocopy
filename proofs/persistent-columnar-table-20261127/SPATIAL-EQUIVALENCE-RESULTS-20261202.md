# Spatial-equivalence read qualification — completed result, Dec 2 SGT

## Exact run and reproducibility

[GitHub Actions run 46903924257](https://github.com/natanelia/zerocopy/actions/runs/46903924257) completed successfully on exact tested head `f189f24982a237af269aa39a93a7c14fbb45bde6`. [Raw artifact 15617998062](https://github.com/natanelia/zerocopy/actions/runs/46903924257/artifacts/15617998062), ZIP SHA-256 `21c135cbb2ab95ab3acfd94d89abbdf4fcf2aa48264bd38219cbdf3b7943e5fc`. The archive contains 48 raw JSONL trials, source/build hashes, pinned input manifest and the 36-test TAP log.

- Node 22.23.5, Bun 1.4.2; 100,000 public Los Angeles County TIGER/Line roads (1,178,430 vertices; input SHA-256 `f4ea04346be80ced7957d982ee7d891c0b18284a670bfc269aa9c8feb22654c7`).
- Two actual Node worker_threads per fresh process; 12 balanced rounds for each of four arms (48 trials): projected columnar baseline, baseline A/A, equivalent-membership candidate and candidate A/A.
- Same 13-step sparse editor trace, full independent ordered-row/query oracle, retained roots at three revisions, fork verification and read-only checks.
- All 48 trials reported `verified: true`; 576 full-root checks passed. The focused Node contract suite passed 36/36 tests. `bun install --frozen-lockfile`, `bun run build:wasm && bun run build:browser`, syntax checks and the complete qualification job passed.
- This is Node-worker evidence. The workflow built the browser bundle but did not run Chromium, Firefox or WebKit.

## Complete trace

Each trial's sequence sum is the sum of its 13 sequential owner-command round trips. Ratios are the median of 12 paired candidate/baseline trial ratios; lower is better.

| Metric | Projected baseline median | Equivalent candidate median | Paired candidate/baseline | Candidate wins |
|---|---:|---:|---:|---:|
| Full 13-command sequence | 134.577 ms | 126.166 ms | 0.9346 | 11/12 |
| Reader round-trip sum | 96.473 ms | 89.633 ms | 0.9301 | 11/12 |
| Reader index-refresh phase sum | 28.175 ms | 23.412 ms | 0.8213 | 12/12 |
| Cold build/seed/worker/first reply | 939.713 ms | 942.359 ms | 1.0092 | 4/12 |
| Scan phase sum | 9.230 ms | 9.013 ms | 0.9850 | 8/12 |
| Point + full-row phase sum | 7.798 ms | 7.516 ms | 0.9744 | 9/12 |

A/A controls: baseline A/A / baseline paired ratios were 0.9881 for full sequence, 0.9875 for reader round trips and 1.0126 for index phase. Candidate A/A / candidate ratios were 1.0191, 1.0003 and 0.9628 respectively. The index-phase improvement is much larger than observed baseline A/A drift, but candidate A/A also ran about 3.7% faster on the summed index phase; keep the full-sequence claim scoped to this trace.

The candidate reduced per-reader summed membership updates from 2,008 to 902 (55.1%) and final shadow/overlay rows from 6,051/6,046 to 5,407/5,402 (10.6%). Arena used bytes were identical at 35,919,908. Sampled RSS medians were 373,770,240 → 369,051,648 bytes (paired ratio 0.9873, 12/12 wins), but this is too small to claim a memory improvement and does not measure exact peak or retained live bytes.

Across 144 warm command events (steps 1–12, nearest-rank p95), index-phase p95 was 14.708 → 13.118 ms, reader round-trip p95 16.179 → 15.535 ms, and complete-command p95 41.232 → 41.033 ms. The complete-command p95 is effectively unchanged; do not claim a whole-application tail-latency win. These pooled command p95s mix different editor steps and are not browser or customer-trace p95s.

## Where the gain comes from — and the tradeoff

The 1,000-row metadata-only step (step 11) is the strong case. The candidate skipped all 1,000 spatial-membership mutations while still invalidating a cached full row. Median index phase fell from 14.819 to 8.493 ms (paired ratio 0.567, 12/12 wins); reader round trip fell from 16.472 to 9.864 ms (0.591, 12/12); the complete command fell from 21.147 to 14.674 ms (0.694, 12/12).

The 1,000-row geometry-edit step (step 7) is the counterexample. Only 103 rows had equivalent spatial projections, so 897 still needed membership updates. The comparison overhead made the candidate slower: index phase 12.702 → 13.254 ms (paired ratio 1.082, 1/12 wins), reader round trip 14.627 → 15.609 ms (1.081, 2/12). A general equality check on every changed row is therefore not a free optimization.

Single-row geometry edits with unchanged bounds also took the equivalent path and preserved full-row cache invalidation. Spatial changes, active transitions, insertions and deletions continued to update membership. The tests cover metadata and interior-geometry changes with unchanged bounds, movement, activation/deactivation, insert/delete, duplicate IDs, identity mismatch, cache freshness and retained roots.

## Decision and handoff

**Keep this as a proof-only, conditional optimization; do not promote the unconditional equality check.** The trace supports avoiding index membership work for changes known to leave the spatial projection unchanged, especially large metadata-only batches. It does not support paying the comparison cost for every geometry edit: when most rows genuinely move, the candidate regresses the index phase.

The serial maintainer can evaluate a trusted, narrowly scoped unchanged-spatial-intent path for metadata-only edits, while retaining the current update path for geometry/bounds changes. Any integration must preserve full-row cache invalidation, old roots, fork semantics and all membership transitions, then repeat a browser/multi-worker mixed trace and long-lived churn qualification. No production API or runtime change is proposed by this proof.

No production code, public API, wire format, storage schema, PR, merge, release or publication changed. This result is evidence for the serial maintainer, not production readiness.


## Related completed controls — consumed Dec 2 SGT

These two earlier runs on the serial packed-schema proof branch were inspected and their raw artifacts independently summarized. They were not rerun.

### Trusted metadata-only index intent

[Run 46721119792](https://github.com/natanelia/zerocopy/actions/runs/46721119792), exact head `04173df857bf07115f6634f183b44799df869c32`, [artifact 15525869810](https://github.com/natanelia/zerocopy/actions/runs/46721119792/artifacts/15525869810). Fifty fresh-process trials (10 per arm), two Node workers, 100k real LA roads, 600 full-root checks and 35/35 contracts passed.

For the columnar arm, a narrowly checked patch containing only one boolean `reviewed` field sets metadata-only intent. It still invalidates full-row cache entries, but skips spatial membership refresh. Compared with the same columnar patch path without that intent:

| Metric | Normal patch | Trusted metadata intent | Paired ratio / wins |
|---|---:|---:|---:|
| Full 13-command sequence | 103.556 ms | 82.387 ms | 0.8012, 10/10 |
| Reader round-trip sum | 89.597 ms | 68.685 ms | 0.7699, 10/10 |
| Index-refresh sum | 22.409 ms | 0.772 ms | 0.0353, 10/10 |
| Membership updates per reader | 1,009 | 8 | 1,001 avoided |
| Final shadow / overlay rows | 2,057 / 2,052 | 47 / 42 | — |

The baseline A/A ratios were 1.0140 for full sequence, 1.0156 for reader round trips and 1.0308 for index time. Cold first answer was unchanged (paired ratio 1.0027). Across 120 warm command events, trace p95 fell from 20.64 to 0.16 ms for index refresh, 24.50 to 2.77 ms for reader round trip, and 31.58 to 9.20 ms for the complete command; this tail is dominated by the 1,000-row metadata batch that the candidate removes. This is a proof-only intent for the exact `reviewed` patch shape, not a general trust flag or customer-trace p95.

### Columnar spatial projection for changes that still need membership updates

[Run 46766335803](https://github.com/natanelia/zerocopy/actions/runs/46766335803), exact head `e2e38ad21399167b306b7467ded37da6934f6888`, [artifact 15548924489](https://github.com/natanelia/zerocopy/actions/runs/46766335803/artifacts/15548924489). Fifty fresh-process trials (10 per arm), two Node workers, 100k real LA roads, 600 full-root checks and 39/39 contracts passed.

With the same metadata-only intent gate enabled, projecting the seven spatial fields from columnar storage instead of materializing the full row improved the remaining index refreshes:

| Metric | Full columnar row | Columnar spatial projection | Paired ratio / wins |
|---|---:|---:|---:|
| Full 13-command sequence | 147.694 ms | 136.320 ms | 0.9235, 10/10 |
| Reader round-trip sum | 104.780 ms | 94.435 ms | 0.8924, 10/10 |
| Index-refresh sum | 26.135 ms | 14.723 ms | 0.5716, 10/10 |

The full-row A/A ratios were 0.9931 / 0.9977 / 1.0072 for those three metrics. There was no projected A/A arm, so retain that limitation. JSON `getView` projection did not improve its index or round-trip phase (paired index ratio 1.1342, 2/10 wins). Cold time was unchanged; point/full phase was about 5.9% slower for the columnar projected arm. Warm pooled index-phase p95 was 23.93 → 13.13 ms, reader round-trip p95 27.56 → 16.27 ms, and complete-command p95 56.77 → 45.79 ms (120 warm commands; no browser p95 claim). The full-row A/A p95s were 24.25 / 27.82 / 57.46 ms respectively; there was no projected A/A arm.

### Combined decision

The stronger existing path is **trusted metadata-only intent + selective columnar spatial projection for the remaining real membership changes**. The newer general equality-check candidate is useful when the spatial projection happens to remain equal, but it adds overhead when most geometry rows really move. Do not replace the explicit intent/projection path with an unconditional equality check. The serial maintainer owns any integration and must still run browser/multi-worker churn and exact-head validation before promotion.
