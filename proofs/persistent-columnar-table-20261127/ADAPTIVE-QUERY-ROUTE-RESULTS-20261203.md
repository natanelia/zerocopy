# Adaptive columnar query routing — results, Dec 3 SGT

## Decision

**Do not promote this adaptive threshold as a production policy.** The run passed its correctness and browser gates, but adaptive routing did not beat the best fixed strategy consistently across browsers and dataset sizes. It is much better than fixed indexed no-insert for broad queries, but fixed block scan already captures most of that gain. The only clear whole-trace advantage over fixed block scan was a 3% Chromium result at 100k; Firefox did not reproduce it, p95 viewport behavior did not improve, and sampled PSS did not fall.

The next candidate should distinguish an unbounded full-extent query from a finite-cell wide query. The current estimate treats both through one row-count threshold even though their costs differ.

## Exact qualification

[Workflow run 46919930751](https://github.com/natanelia/zerocopy/actions/runs/46919930751) completed successfully on candidate head `819896a8748ce301058bc0a186e722ec1ef11e5d`, with all six Chromium/Firefox × 1k/10k/100k jobs successful.

- Pinned baseline: `3c25151b5bfbe66d53b95a44d5f74acb191b868c`.
- Six arms: fixed indexed no-insert, its A/A duplicate, fixed block scan, its A/A duplicate, adaptive, and its A/A duplicate.
- Six balanced measured rounds per arm and size; the one `round=-1` warmup is excluded.
- 100k public 2025 TIGER/Line Los Angeles County roads; 1k is the first 1,000 rows of the pinned 10k file.
- Four actual browser workers, the same binary-ingested persistent-columnar snapshot and typed shared grid, and identical query filters across all arms.
- The 88-command simulated editor replay includes two full-extent queries, one wide query, edits/deletes/restores and 48 churn commands. The initial `open` command is measured separately.
- All 216 measured trials verified their independent ordered-result oracle and 12 retained-reader snapshots. Each arm's first measured round also replayed 89 requests in a late reader, verified three retained snapshots and rejected two deliberately stale/mismatched requests.
- The focused contract log passed all 10 tests in every job; WASM/browser builds and all six browser replays passed.

This is a simulated editor workload, not a recorded customer query distribution. The experiment isolates routing on the columnar storage path; it does not compare JSON, native Map or numeric-list storage controls.

## Whole replay: 88-command sum

Milliseconds, median of six trials per arm. The paired ratio is the median of the six same-round adaptive/fixed-blockscan ratios; wins count rounds where adaptive was faster.

| Browser / rows | Fixed no-insert | Fixed block scan | Adaptive | Adaptive / block scan |
|---|---:|---:|---:|---:|
| Chromium / 1k | 149.49 | 138.88 | 139.07 | 1.000 (3/6) |
| Firefox / 1k | 161.20 | 151.19 | 156.88 | 1.053 (1/6) |
| Chromium / 10k | 366.31 | 278.59 | 295.93 | 1.070 (2/6) |
| Firefox / 10k | 394.51 | 314.55 | 318.22 | 1.004 (3/6) |
| Chromium / 100k | 1,532.25 | 722.55 | 703.13 | 0.970 (5/6) |
| Firefox / 100k | 1,396.37 | 712.61 | 711.79 | 0.992 (4/6) |

Fixed block scan beat fixed no-insert in all six cells. Adaptive was effectively tied with block scan at 1k, slower at 10k, and only modestly faster in Chromium at 100k. The Chromium 100k paired ratio of 0.970 is not reproduced in Firefox (0.992) and is close to the adaptive A/A variation.

## Wide + two full-extent queries

Milliseconds, median of six trials; these three commands are the only commands routed through the dense strategy in the replay.

| Browser / rows | Fixed no-insert | Fixed block scan | Adaptive | Adaptive / block scan |
|---|---:|---:|---:|---:|
| Chromium / 1k | 25.11 | 12.91 | 14.63 | 1.129 (2/6) |
| Firefox / 1k | 24.36 | 12.27 | 13.64 | 1.166 (1/6) |
| Chromium / 10k | 157.30 | 67.87 | 82.44 | 1.216 (0/6) |
| Firefox / 10k | 162.10 | 78.93 | 81.28 | 1.022 (3/6) |
| Chromium / 100k | 1,240.72 | 435.56 | 412.46 | 0.942 (5/6) |
| Firefox / 100k | 1,192.03 | 500.84 | 502.48 | 1.001 (3/6) |

Adaptive is substantially better than the intentionally fixed no-insert arm for dense queries, but fixed block scan is already the stronger baseline. The only repeated adaptive-over-blockscan broad-query win is Chromium 100k; it is absent in Firefox and reverses at smaller sizes.

The initial `open` command is measured separately and selects no-insert in all adaptive cells. Its all-reader wall time did not show a consistent advantage over fixed no-insert: paired ratios ranged from 0.940 to 1.138, with 2–6 wins out of six depending on browser and size. This metric waits for all four reader replies; it is not first-single-reader-answer latency.

## Why the current estimator is not ready

The route uses a conservative upper bound based on per-kind counts, spatial-cell membership and overlay rows. It does not decode rows or allocate candidate IDs, and the upper-bound contract passed. However, it is not yet a calibrated cost model.

1. After churn, the shared overlay contains 474 rows at 1k and 515 at 10k. The threshold is 256 in both cases. Since the estimator adds the entire overlay count, it saturates at the threshold and selects block scan for every wide/full query. The adaptive arm therefore does not adapt those broad queries after churn.
2. At 100k the threshold is 2,000 and the overlay contains 515 rows, so the estimator selects a mixture: block scan for kinds 2/3 and indexed no-insert for kinds 0/1. But the low estimate is not enough to establish that indexed lookup is cheaper. For the repeated full-extent `kind=1` query (estimated 1,017, 502 spatial candidates, zero final visible rows), adaptive no-insert median worker service was 29.04 ms in Chromium versus 13.47 ms for fixed block scan (2.20×), and 11.57 ms in Firefox versus 5.45 ms (2.23×). It won only 1/6 and 0/6 paired rounds respectively.
3. The estimate uses spatial kind/cell bounds but does not account for `reviewedOnly` or `minimumSpeed` selectivity. A conservative high estimate is correct for safety, but may choose a slower route; a low candidate count also does not by itself prove indexed materialization is cheaper than a direct column scan.

The existing `ViewportIndex.keys(query)` returns `null` when the query cannot be represented by a bounded cell list (including full-extent queries). That is a useful distinct signal: a finite-cell wide query and an unbounded full-extent scan should not share the same cost rule. A narrowly scoped next proof can test “`keys(query) === null` ⇒ block scan; otherwise apply the existing threshold”, retaining no-insert for the initial sparse query and finite-cell selective queries. This is a new hypothesis, not a production recommendation.

## Tail and memory controls

- Local viewport commands do not use the adaptive dense route. Their per-trial p95 ratios versus fixed block scan ranged from 0.939 to 1.112 and showed no consistent effect; treat them as a negative control, not a routing win.
- At 100k, sampled active-edit process-tree PSS medians were 416.1 vs 403.2 MiB (Chromium adaptive vs block scan) and 738.2 vs 727.1 MiB (Firefox). Adaptive did not reduce sampled memory.
- Final used arena bytes were identical across all arms at each size: 1,099,580 (1k), 4,967,900 (10k), and 41,707,476 (100k). This experiment changes routing, not storage layout.
- A/A controls were generally near 1.0, but some 1k/10k block-scan cells showed 5–10% drift. Six rounds are enough to reject the current universal claim, not to tune a production threshold.

## Raw artifacts

All six artifacts are retained by GitHub Actions (30-day retention). Each contains `report.json`, 42 JSONL trial records (one warmup + 36 measured), input manifest, source hashes, versions and the 10-test contract log.

| Browser / rows | Artifact |
|---|---|
| Chromium / 1k | [15629265674](https://github.com/natanelia/zerocopy/actions/runs/46919930751/artifacts/15629265674) |
| Firefox / 1k | [15630655033](https://github.com/natanelia/zerocopy/actions/runs/46919930751/artifacts/15630655033) |
| Chromium / 10k | [15627361630](https://github.com/natanelia/zerocopy/actions/runs/46919930751/artifacts/15627361630) |
| Firefox / 10k | [15629350092](https://github.com/natanelia/zerocopy/actions/runs/46919930751/artifacts/15629350092) |
| Chromium / 100k | [15630745354](https://github.com/natanelia/zerocopy/actions/runs/46919930751/artifacts/15630745354) |
| Firefox / 100k | [15629840885](https://github.com/natanelia/zerocopy/actions/runs/46919930751/artifacts/15629840885) |

No runtime production files, public APIs, PRs, merges, releases or publications were changed. The report is separate from the path-filtered plan so recording results does not rerun the matrix.


## Follow-up candidate: unbounded cell enumeration — Dec 3 SGT

The first matrix showed that full-extent queries (where `ViewportIndex.keys(query)` returns `null`) and finite-cell wide queries have different costs. The next proof-only candidate now routes unbounded/capped cell enumeration directly to block scan, while finite-cell queries continue to use the existing candidate threshold. The route result exposes `cellEnumerationCapped` for attribution.

- Candidate commit: [`5d2a6a6`](https://github.com/natanelia/zerocopy/commit/5d2a6a63f3f43e9b8e39b8397115145156869aed).
- Exact two-file diff from the prior proof head: `adaptive-query-route.mjs` and `adaptive-query-route.test.mjs`; no production files changed.
- Local Node v22.16.0 checks passed: `node --check` on both changed files and `node --test adaptive-query-route.test.mjs` (6/6 tests). The focused test used the exact changed files and copied proof support modules; it is not a full WASM/browser build.
- GitHub Actions qualification is **blocked / not run**: the proof workflow is push-only and its six-job matrix did not appear for this head; Actions run lookup and commit status both returned zero. The GitHub connector's ref update moved the branch but did not create a push run, and no workflow-dispatch action is available in this execution environment. Do not treat the candidate as browser-qualified or claim a performance gain.

Next: run the existing six-cell browser matrix on the current branch head (code candidate `5d2a6a6`, followed only by documentation commits) when a supported push/dispatch or local browser runner is available. No PR, production integration, merge, release or publication.


## Related persistent-columnar read comparison — Dec 3 SGT

Consumed the completed paged-table/JSON comparison rather than starting another read matrix:

- [Run 46932061344](https://github.com/natanelia/zerocopy/actions/runs/46932061344), measured source head `c5b26d581ee190ff432401fb639eadd8a4b8d0d8`.
- [Run 46936060330](https://github.com/natanelia/zerocopy/actions/runs/46936060330), source head `bcdf450955aaba716b0f1dd40ec8de9c03c9b553`. Comparing the two heads shows exactly one intervening commit changing only the paged-proof README; benchmark source is unchanged. This is an independent repeat, not a new candidate.
- Both runs passed all three Node jobs (1k/10k/100k). Each size artifact has 70 records: ten arms × six measured rounds plus one excluded warmup. Every record has `verified: true`; two actual Node workers retained and checked all seven roots. The pinned runtime base is main `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`. The fixture is 2025 TIGER/Line Los Angeles roads, six scalar fields, five spatial queries, 1,024 deterministic point reads and six sequential edit phases.
- Raw artifacts: run 46932061344 [1k](https://github.com/natanelia/zerocopy/actions/runs/46932061344/artifacts/15633154470), [10k](https://github.com/natanelia/zerocopy/actions/runs/46932061344/artifacts/15634523728), [100k](https://github.com/natanelia/zerocopy/actions/runs/46932061344/artifacts/15633594955); repeat 46936060330 [1k](https://github.com/natanelia/zerocopy/actions/runs/46936060330/artifacts/15637198182), [10k](https://github.com/natanelia/zerocopy/actions/runs/46936060330/artifacts/15638870012), [100k](https://github.com/natanelia/zerocopy/actions/runs/46936060330/artifacts/15640140228).

### Selective JSON versus key-based JSON

The proof-only `valuesView()` shim is pinned to held PR #100 head `172839f20b24392d96ba21723fd300efa2e5ee8b`; no runtime file changed. Across eight complete owner-to-worker phases, paired median ratios for valuesView/key-based JSON were:

- 10k: 0.795–0.868, with 6/6 paired wins in every phase.
- 100k: 0.806–0.841, with 6/6 paired wins in every phase.
- 1k: mixed; the JSON A/A warm control itself drifted to 0.867 in the repeat, so no small-map claim.

The selective JSON iteration is a useful 13–20% improvement over key-based JSON at 10k/100k, but it remains far behind the strongest structured control: valuesView was 2.4–11.7× slower than SharedLists at 10k and 11.6–26.1× slower at 100k across these phases. This supports the narrow JSON iteration in #100; it does not make JSON a competitive persistent-column representation. Keep #100's existing hold unchanged.

### Paged table versus SharedLists

At 100k, paired complete owner-to-worker phase ratios across block sizes 256/1024/4096 were:

| Phase | Ratio range | Paired result |
|---|---:|---|
| First answer | 0.688–0.699 | 6/6 wins at every size |
| Warm query | 0.941–0.956 | 5–6/6 wins |
| One-field edit | 0.578–0.677 | 5–6/6 wins |
| Metadata-only | 0.814–1.030 | block-size dependent |
| Clustered sparse | 0.619–0.706 | 6/6 wins |
| Scattered sparse | 0.287–0.350 | 6/6 wins |
| 1% edit | 0.442–0.495 | 6/6 wins |
| Dense edit | 1.188–1.294 | 0/6 wins |

The 10k dataset still regresses for first answer, one-field, metadata and clustered-sparse phases across all three block sizes; 1k is mixed. No block size dominates. The general-purpose promotion gate therefore fails even though the 100k sparse-update cases are compelling.

Read attribution at 100k: first full-scan max-reader service was 33.5–35.7 ms for the paged table versus 72.8 ms for SharedLists; warm scan was 49.3–50.2 versus 52.4 ms. The 1,024 point-read batch moved the other way: first max-reader point phase was 11.2–11.5 ms versus 7.35 ms; warm was 2.32–3.40 versus 2.24 ms. The current point arm materializes all six fields, so this does not test a single-field projection.

At 100k, initial used-prefix allocation was 8.93–8.94 MB for the table versus 10.48 MB for SharedLists; after dense edits it was 9.75–10.31 versus 12.29 MB. But table capacity grew to 13.96 MB versus 12.39 MB, and recorded process high-water RSS was essentially equal (about 365–367 MiB versus 366 MiB). Used-prefix is allocation accounting, not live memory or reclaimable bytes. No resident-memory win is established.

**Decision:** retain the paged table as proof-only and stop this general-purpose promotion path. The repeated Node run confirms the same size/workload tradeoff; do not rerun the matrix or proceed to browser/Bun qualification for this candidate. The ownership/read-only contract issue in the separate directory-page reuse probe is an additional hold.

A separate attempted browser job, [run 46947412101](https://github.com/natanelia/zerocopy/actions/runs/46947412101), failed in its preflight allowlist before installing browsers or measuring anything. Its diff included another lane's `.github/workflows/columnar-hardened-inventory-proof.yml`; the guard's escaped-dot pattern rejected the workflow path. There are no browser artifacts or performance results from that run. Do not modify that shared branch here; in any case, the paged-table Node gate did not clear.

This is Node 22.23.5/Linux x64 evidence for a fixed six-scalar road fixture, not a browser/Bun, variable-length geometry, customer-trace or released-library qualification. No production files, API, codec, wire format, PR state, merge, publication or release changed.


## Follow-up candidate: six-browser artifact analysis — Dec 3 SGT

The previously missing artifact-level analysis is now complete for [run 46933494716](https://github.com/natanelia/zerocopy/actions/runs/46933494716), candidate head `6aa14f412252e3a9e9185cd678da00a05435c584`. I downloaded and inspected all six raw ZIP artifacts (Chromium/Firefox × 1k/10k/100k). All six jobs passed; each report contains six measured rounds plus one excluded warmup for each of six arms. Across the matrix, all 216 measured arm records passed the report's correctness flag and retained-snapshot checks. The input is the pinned 2025 TIGER/Line Los Angeles road fixture, with four actual browser workers and the same binary-ingested columnar snapshot/grid for fixed indexed-noinsert, fixed blockscan, adaptive routing and independent A/A controls.

The candidate code is the unbounded-cell follow-up: when `index.keys(query) === null`, select block scan; finite-cell queries retain the conservative row-count threshold. The branch's earlier result text incorrectly still says this candidate was not browser-qualified. This section supersedes that stale status.

### Complete 88-command replay

Median milliseconds per trial. Paired ratio is the median of six same-round adaptive/fixed-blockscan ratios; wins count rounds in which adaptive was faster.

| Browser / rows | Fixed block scan | Adaptive | Paired adaptive / block scan |
|---|---:|---:|---:|
| Chromium / 1k | 151.96 | 155.14 | 1.031 (2/6 wins) |
| Firefox / 1k | 179.53 | 177.26 | 0.979 (4/6) |
| Chromium / 10k | 311.56 | 320.11 | 1.012 (2/6) |
| Firefox / 10k | 229.24 | 229.53 | 0.988 (4/6) |
| Chromium / 100k | 418.48 | 414.22 | 0.991 (5/6) |
| Firefox / 100k | 856.86 | 872.84 | 1.012 (2/6) |

The full-trace results are effectively tied with fixed block scan, with small mixed differences. They do not establish an adaptive end-to-end win.

### Wide and full-extent query commands

Sum of the three wide/full-extent command wall times per trial; median of six trials. Paired ratio uses the same round pairing.

| Browser / rows | Fixed block scan | Adaptive | Paired adaptive / block scan |
|---|---:|---:|---:|
| Chromium / 1k | 14.13 | 17.63 | 1.290 (0/6 wins) |
| Firefox / 1k | 14.31 | 14.62 | 0.963 (4/6) |
| Chromium / 10k | 76.88 | 87.51 | 1.083 (1/6) |
| Firefox / 10k | 57.05 | 57.54 | 1.010 (2/6) |
| Chromium / 100k | 262.67 | 256.89 | 0.998 (3/6) |
| Firefox / 100k | 575.50 | 587.87 | 1.016 (2/6) |

At 100k the adaptive broad-query result is essentially tied with fixed block scan in both engines. At smaller sizes it is slower in Chromium. The unbounded full-extent queries correctly select block scan for all four readers; finite-cell wide queries can still choose either route based on the estimate. The strategy distinction is verified, but it has not produced a consistent latency benefit over simply using block scan for the mixed replay.

### Tail and memory controls

For the per-trial p95 of the slowest reader's round-trip across viewport commands, adaptive/fixed-blockscan paired median ratios were:

| Browser / rows | Paired p95 ratio | Adaptive wins |
|---|---:|---:|
| Chromium / 1k | 0.918 | 6/6 |
| Firefox / 1k | 0.968 | 4/6 |
| Chromium / 10k | 1.013 | 3/6 |
| Firefox / 10k | 0.989 | 3/6 |
| Chromium / 100k | 1.117 | 1/6 |
| Firefox / 100k | 0.950 | 4/6 |

This is a negative control for the route because viewport commands do not use the adaptive dense route. There is no consistent tail improvement, and Chromium/100k is a warning rather than a win.

The recorded active-edit PSS medians are **descendant-process PSS only**, not whole process-tree or application PSS. The shared sampler excludes its Node harness/owner PID (see the audit comment in #99); therefore these values must not be used to claim an application-memory change. Arena used-prefix bytes are identical among routing arms because the experiment changes query selection, not storage layout. No memory reduction is established.

### Decision and next step

The browser execution gate is cleared for this exact proof head, and the raw artifacts are now analyzed. The special unbounded-cell rule is correct and routes full-extent queries to block scan, but fixed block scan remains the strongest simple baseline for this simulated mixed replay. The adaptive policy does not meet its own whole-trace, broad-query and viewport-tail decision gates. **Do not promote the threshold policy or create a production PR from this result.**

The useful follow-up is not another threshold tweak. If a real workload justifies it, measure a distinct finite-cell selectivity model that includes post-spatial predicates (such as reviewed-only and minimum-speed) and query result cardinality, while retaining the full ordered-result oracle and A/A controls. Until then, prefer the simpler fixed strategy. This six-job run already supplies the needed browser evidence; do not rerun it.
