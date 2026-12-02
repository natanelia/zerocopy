# Selective geometry range reads — Dec 2 SGT

Isolated read/query proof branch from packed-schema evidence head `6508e2a759923ded158389aa032e20bbf256c64a`: `proof/columnar-selective-geometry-ranges-20261202`. No production storage files, public API, format, or serial-maintainer branches are changed.

## Hypothesis

The current broad column scan copies an 8,192-value geometry lookahead window when the first matching road falls outside the previous window. For sparse result sets this can copy far more coordinate values than the query actually validates. A narrow alternative copies only the matched row's exact geometry into the same reusable scratch buffer. Dense blocks may still benefit from the existing window. The adaptive proof selects exact copies when a block's matched-row density is below 12.5%, otherwise keeps the window.

This changes only proof-private query scratch behavior. Geometry ranges, row identity, bounds validation, tuple shape, sorting, result ownership, snapshots and worker publication remain unchanged. It does not claim zero-copy: both modes copy into query-local scratch.

## Qualification plan

- Pinned public 2025 TIGER/Line Los Angeles County road input from acquisition run 46334916503; verify both 10k and 100k SHA-256 values before use.
- 1k is a deterministic every-tenth-row sample of the pinned 10k file, reindexed to dense surrogate IDs; label it as a sample, not an independent source extract.
- Four actual Node 22 worker threads query all four road kinds on full-extent scans. The same 12-step edit/viewport workflow retains old roots and applies geometry and metadata edits. Local viewport queries continue through the existing index path; index-update behavior is held identical across arms so this proof isolates broad-scan geometry reads.
- Five arms: pinned JSON `valuesView` control, columnar 8,192-window baseline, identical columnar A/A, exact-per-row geometry copies, and per-block adaptive exact/window copies.
- Ten fresh-process rounds per size with cyclic and reverse arm order. The three full-extent queries exercise sparse, medium and dense kind selectivity; other steps retain local indexed viewport queries.
- Verify every full result against the independent Map oracle, owner and worker retained roots, forked roots, revision guards, points and selected full rows. Keep query service time, complete command/round trip, cold build/seed/worker/first reply, copy counts, typed scratch bytes, cumulative arena used prefix and sampled process RSS separate.
- `geometryValuesCopied` counts values copied into scratch; `geometryValuesUsed` counts values consumed by validation. Their ratio is copy amplification, not physical DRAM traffic. `scratchBytes` is typed-array capacity, not process memory. `arenaUsedPrefixBytes` is cumulative used prefix, not live/reclaimable bytes. RSS is sampled after steps, not an exact peak.
- This first gate is Node worker qualification only. Browser qualification follows only if a repeatable improvement survives A/A and whole-command checks; do not duplicate the completed browser/WebKit lane.

## Initial harness correction\n\nThe first bounded run completed the WASM/browser builds and all 33 selected contract tests, then stopped before timing because the inherited spatial-projection replay assumed at least two active rows in every metadata batch. That assumption is not guaranteed by the deterministic 1k sample. The range-read replay now disables that unrelated projection-specific query rewrite; metadata-only index intent remains, and all four readers are still verified. No performance trial completed in the first run.\n\n## Decision gates

Do not promote from copy-volume reduction alone. Require exact result equality, all retained/fork checks, no cold or local-viewport regression, and repeatable paired query and whole-command gains beyond A/A variation. Report median and descriptive nearest-rank p95 across the ten rounds; do not overstate tail confidence. If exact copies lose on dense queries or adaptive adds too much second-pass overhead, keep the existing window path.

No PR, production change, merge, release, deployment, or publication is authorized by this proof.


## Completed result and decision — Dec 2 SGT

[Run 46832996690](https://github.com/natanelia/zerocopy/actions/runs/46832996690), exact head `547c572641eb722753aebca475ac77c911399c46`, [raw artifact 15582460156](https://github.com/natanelia/zerocopy/actions/runs/46832996690/artifacts/15582460156). Node 22.23.5 / Bun 1.4.2; all 33 selected contract tests passed. The replay contains 10 fresh-process rounds for each of five arms at 1k, 10k and 100k rows (150 complete trial records). Four actual Node worker threads query four different road filters in parallel. Every trial verified its output; each 100k trial recorded 12 retained-root and four fork-root checks (600 retained and 200 fork checks across the ten 100k rounds). The 1k input is every tenth row of the pinned 10k source, reindexed; 10k and 100k use the full pinned 2025 TIGER/Line Los Angeles County source.

Arms: pinned PR #100 `valuesView` JSON control, existing columnar 8,192-value geometry window, duplicate columnar window A/A, exact-per-row geometry copies, and adaptive exact/window copies (12.5% per-block match threshold). A/A means the same implementation repeated to measure normal run-to-run variation.

### Whole four-worker query event

`queryOnlyMs` is the no-change, full-extent event at step 12: one request/response round trip covering all four worker queries in parallel. It excludes build, spatial seed, worker startup, edit work and oracle verification. Values below are median / nearest-rank p95 across ten fresh-process rounds, in milliseconds.

| Rows | JSON `valuesView` | Columnar window | Columnar A/A | Exact | Adaptive |
|---:|---:|---:|---:|---:|---:|
| 1k* | 19.62 / 23.85 | 4.78 / 5.54 | 4.52 / 5.56 | 5.83 / 6.69 | 4.90 / 5.99 |
| 10k | 121.32 / 135.24 | 44.32 / 49.01 | 41.29 / 47.40 | 48.40 / 60.80 | 48.63 / 51.12 |
| 100k | 974.77 / 991.95 | 200.69 / 221.46 | 201.04 / 208.66 | 218.21 / 227.19 | 202.97 / 210.53 |

*The 1k case is a deterministic sample, not an independent source extract.

At 100k, the existing columnar window path is 4.86× faster than the JSON control for this repeated four-worker full-extent event: median paired candidate/control ratio 0.207, nearest-rank p95 of paired ratios 0.229, 10/10 paired wins. The duplicate columnar A/A median is 201.04 ms and its paired ratio to JSON is 0.208 (10/10 wins), so the large JSON-versus-columnar difference is not explained by the measured A/A variation. The window/A/A paired ratio is 0.999 (5/10 wins).

The new geometry policies do **not** improve the complete event over the existing window path: exact/window paired median ratio 1.070 (0/10 wins); adaptive/window 1.016 (4/10 wins); adaptive/A/A 1.005 (4/10 wins). At 1k and 10k, the window path also beats JSON 10/10 paired rounds (median ratios 0.249 and 0.368), but is 4–5% slower than its duplicate A/A median at those smaller sizes. Do not infer browser or eight-reader results from this Node four-worker run.

### Per-reader geometry scan and copy amplification

At the unchanged step-12 event, `scanMs` is the individual worker's scan service time, not the full four-worker round trip. Medians in milliseconds:

| Matching rows | Window | Exact | Adaptive | Adaptive/window paired ratio |
|---:|---:|---:|---:|---:|
| 229 | 17.31 | 17.84 | 14.00 | 0.964 (6/10 wins) |
| 502 | 30.47 | 20.32 | 13.36 | 0.750 (10/10 wins) |
| 7,362 | 48.27 | 45.16 | 48.09 | 0.967 (6/10 wins) |
| 91,907 | 128.28 | 143.46 | 129.53 | 1.024 (4/10 wins) |

The 502-match query is the one promising narrow result: adaptive is 56% lower than window by median scan time and wins all ten paired rounds against window; versus the duplicate A/A its paired median ratio is 0.779 with seven wins. This is only ten rounds of one query shape, and it does not improve the complete four-worker event. The other categories do not show a repeatable gain after A/A comparison.

Median geometry copy amplification (copied values / values consumed by validation):

| Matching rows | Window | Exact | Adaptive |
|---:|---:|---:|---:|
| 229 | 7.70× | 1.00× | 1.00× |
| 502 | 16.46× | 1.00× | 1.00× |
| 7,362 | 14.31× | 1.00× | 2.03× |
| 91,907 | 1.16× | 1.00× | 1.16× |

This confirms the copy-volume hypothesis, not a general latency improvement. Both exact and window modes copy into query-local scratch; neither is zero-copy.

### Cold and memory tradeoffs

Cold first-answer time includes owner build, spatial seed, worker creation and the first reply. Columnar window medians versus JSON were 163.04 vs 155.60 ms (1k), 299.51 vs 260.46 ms (10k), and 1,160.58 vs 1,082.60 ms (100k). Paired window/JSON ratios were 1.046 (1/10 wins), 1.171 (0/10), and 1.075 (0/10). The repeated-query win does not remove the cold-start cost.

At 100k, cumulative used arena prefix was 33.63 MiB columnar vs 69.34 MiB JSON. This is allocator prefix accounting, not live/reclaimable bytes or resident memory. Median sampled process RSS was 690.32 MiB columnar vs 636.03 MiB JSON (+8.5%); samples are not an exact peak and include worker/oracle process accounting. Across 1k/10k/100k the arena prefix was lower for columnar, while sampled RSS was roughly equal, lower, then higher. No process-memory win is established.

### Decision and handoff

- Keep the existing window reader as the baseline. Reject exact-per-row as a default (8% slower on the complete 100k query event).
- Do not promote the adaptive 12.5% policy: its copy amplification is much lower for sparse filters and it helps the 502-match query, but the complete four-worker event is not faster than window/A/A.
- Preserve the 502-match observation as a targeted hypothesis only if real editor traces show this query shape is common. Do not spend another CI run on it until the currently running grouped-bounds browser qualification is consumed.
- The strongest verified read result here is the existing columnar block path versus the pinned #100 JSON `valuesView` control for repeated full-extent queries. This is a Node 22 four-worker result, not a browser, eight-reader, cold-start or universal workload claim.

The separate grouped-bounds browser run [46848585731](https://github.com/natanelia/zerocopy/actions/runs/46848585731) is still in progress on `proof/columnar-packed-schema-20261201`; this lane did not launch an overlapping run. No production files, public API, PR, merge, publication or release were changed.


## Cross-lane browser read check: grouped bounds — Dec 2 SGT

Consumed the completed serial storage-layout proof [run 46848585731](https://github.com/natanelia/zerocopy/actions/runs/46848585731), candidate head `d0a3dff9622d8ac7a083142ff0a0b9b62c2741be`, pinned baseline `6508e2a759923ded158389aa032e20bbf256c64a`. Raw browser artifacts: [Chromium 15588720717](https://github.com/natanelia/zerocopy/actions/runs/46848585731/artifacts/15588720717) and [Firefox 15587563740](https://github.com/natanelia/zerocopy/actions/runs/46848585731/artifacts/15587563740). Both jobs passed WASM/browser builds, Playwright, and 40/40 Node contract tests. Six measured rounds per arm, four actual browser workers, 100k real roads, 88-command edit/viewport trace, 48 churn commands, retained roots and late-reader replay (89 requests, three snapshots, two mismatches rejected). This is a simulated editor replay, not a customer trace.

The candidate packs four adjacent bounds fields into one persistent numeric root. It does not improve the no-change full-extent query consistently:

| Engine | Baseline median | Grouped median | Paired candidate/baseline ratio | Wins |
|---|---:|---:|---:|---:|
| Chromium full-extent query-only event | 185.89 ms | 188.14 ms | 1.003 | 3/6 |
| Firefox full-extent query-only event | 283.16 ms | 285.82 ms | 1.010 | 2/6 |
| Chromium 88-command sum | 705.05 ms | 703.85 ms | 0.982 | 4/6 |
| Firefox 88-command sum | 913.61 ms | 907.98 ms | 0.997 | 3/6 |

Median per-trial viewport-command p95 was 8.40 → 8.69 ms Chromium and 11.40 → 11.30 ms Firefox; paired ratios were 1.070 (2/6 wins) and 0.991 (3/6). Active-edit sampled process-tree PSS medians were 465,663 → 458,312.5 KiB Chromium (-1.6%) and 1,037,878 → 1,036,824 KiB Firefox (-0.1%). Initial/final arena used prefixes were unchanged for baseline and candidate (40,596,392 / 41,707,476 bytes). These small, inconsistent changes do not establish a query or memory benefit; six rounds also make tail estimates descriptive only.

**Read-lane decision:** grouped bounds does not displace the separate-bounds baseline on query evidence. It slightly improves the full-extent-after-churn median in both engines, but the no-change full-extent query and whole 88-command trace do not improve beyond the A/A variation. Leave the storage-layout decision with the serial maintainer; no additional browser run or runtime change from this lane.
