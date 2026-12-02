# Checked keyed column gathering — Dec 1 SGT

Pinned proof base 6ea4205aa01ad270b098d3f7c2587877d733e181 (serial lane allocation diagnostic pending), main 84ad23a76ee197f45cbc7316017f28b5bbe93d6c and JSON control #100 172839f20b24392d96ba21723fd300efa2e5ee8b. Existing 64-trial inventory gate 46533156591 showed modest Node selective-read gains but repeated keys and weaker full-record/copy paths; do not repeat that workload. Real road 11-ID trace gave little point-read opportunity; this is a deliberately larger selection/inspection screen, not observed production frequency.

Compare unchanged compiled scalar row projection against checked two-phase gather (key lookup once per request, independent output object for each hit, descriptor-resolved column-major traversal) and the same gather with sorted physical slots. Duplicate baseline A/A, pinned JSON getView and native Map controls. Native Map uses copied snapshots and is a local service comparator only, not a matched shared-memory transport comparison. No claim of zero-copy output or of a changed key-lookup complexity. All arms return the same nine scalar fields, ordered results and misses, two actual Node workers, 1k/10k/100k pinned public roads, four successive publications, deletion/reinsert and nullable/Unicode changes. 1/8/32/128/1024 batch sizes, rotating/repeated/consecutive source-ID patterns, same concurrent batch shape and separate reader IDs, immediate repeat. Consecutive IDs need not mean geographic proximity; rotating queries can overlap across sizes and wrap for 1k. Report actual previous-request hit counts (not cache hit rates) and don't label them truly uncached. Six fresh-process balanced rounds per size, 36 trials per job, raw local service and wall time, build, attachment, first verified reply, sampled Node process RSS (not exact peak), separate post-timing gather phase attribution. First verified reply includes correctness assertion; use the separate attach and wall values for app timing. Digest old and current roots in both readers and the current owner over every full row, including geometry. Separate actual WASM selftest checks duplicate independence, misses, invalid IDs, wrong/deleted slots, null/Unicode, retained/repacked and attached roots. No numeric-list timing as it cannot return equivalent record payload; don't infer any new public API or universal win.

This is a private raw schema proof with the same numeric identity and checked slot semantics, not a proposed bypass of the opaque boundary. No edits to existing storage, reader, cancellation or benchmark kernels, no repeated browser or allocation runs. Workflow is dedicated to this isolated branch and its own YAML, public standard runners, read-only permissions, bounded timeouts and pinned public road artifact. Local clone unavailable (DNS); syntax and actual runtime tests will run in CI. Pending results; no gains claimed. #100 exact-head CI/docs green but existing approval/publication hold remains; #99 unchanged and #96 untouched. Serial maintainer alone owns any integration and merge.

## Completed screen — Dec 1 SGT: reject general-purpose gather

[Exact-head run 46543952698](https://github.com/natanelia/zerocopy/actions/runs/46543952698), head `fa461d05a74a896fcde7c186e47ccdf0c21e569a`: all three jobs completed successfully, including pinned fixture hashes, WASM/browser bundle build, actual WASM selftest, 36 measured fresh processes per size and artifact upload. Independently parsed every raw JSONL trial from the job logs (108 total, 120 timed events per trial, 12,960 paired-worker events, all verified=true; one matching old and one matching new digest across all modes at each size). Artifacts: [1k](https://github.com/natanelia/zerocopy/actions/runs/46543952698/artifacts/15436814561), [10k](https://github.com/natanelia/zerocopy/actions/runs/46543952698/artifacts/15437601766), [100k](https://github.com/natanelia/zerocopy/actions/runs/46543952698/artifacts/15438427143). This is not full repository CI or a browser runtime test. 

For each trial, sum 120 event wallMs (request to both replies) or sum the larger of the two serviceMs values per event; compute nearest-rank p95 of the 120 event wall times. Match each mode to the baseline with the same round and size; report median of six trial ratios. The summed wall metric is query time only, not full session including edits/build. A/A is the unchanged duplicate baseline. No samples discarded.

| Records | A/A wall ratio | Gather wall ratio (wins/6) | Sorted wall ratio (wins/6) | Gather p95 ratio | Sorted p95 ratio | JSON wall ratio |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1k | .925 | 1.059 (1) | 1.098 (0) | 1.222 | 1.285 | 1.990 |
| 10k | .977 | 1.051 (1) | 1.068 (0) | 1.131 | 1.116 | 1.902 |
| 100k | .998 | 1.064 (1) | 1.080 (0) | .994 | 1.020 | 1.561 |

100k median trial values (baseline / A/A / gather / sorted / JSON / native): sum wall ms 182.739 / 184.022 / 194.789 / 201.050 / 294.333 / 126.387; sum max local service ms 106.959 / 109.228 / 113.615 / 115.135 / 221.399 / 54.711; event p95 wall ms 7.335 / 7.262 / 7.264 / 7.413 / 10.855 / 4.281; cold through first verified reply ms 417.591 / 422.857 / 416.244 / 428.311 / 586.589 / 524.536; sampled process RSS MiB 279.117 / 279.336 / 282.791 / 282.262 / 282.072 / 1004.762. Native Map is copied rather than shared and is not a matched transport or isolated memory comparator. Sampled RSS is whole-process, not exact peak. Six independent rounds do not establish precise population p95s.

100k, 1024 requests, first pass per query, median round-matched ratios (sum max service / sum wall) by pattern:

| Pattern | A/A | Gather | Sorted | JSON |
| --- | --- | --- | --- | --- |
| Rotating | 1.029/1.006 | .998/1.011 | .977/1.049 | 1.481/1.400 |
| Repeated | .993/.940 | 1.470/1.226 | 1.692/1.345 | 1.851/1.364 |
| Consecutive source IDs | 1.133/1.007 | .846/.867 | .678/.846 | 2.280/1.698 |

Across the four 1024-record first-pass requests per reader, rotating previously requested hit count 338/8064, repeated 6592/8063, consecutive source IDs 759/8064 (not measured cache hits). For the 100k candidate's post-timing 1024-record profiles, gather median lookup/gather ms rotating 1.005/1.873, repeated .642/1.864, consecutive .757/.437. Sorted rotating 1.060/.149/1.778 (lookup/sort/gather), repeated .680/.144/1.648, consecutive .781/.016/.482. Phase medians are separate and not additive savings. Sorting is not a compelling general optimization; repeated keys have a particularly adverse first pass. The clustered slice is a hypothesis for block-local reuse or direct block views, not a validated adaptive policy; clustered means consecutive source IDs, not geographic proximity. The existing row projection remains the default and is faster than the pinned JSON projection for this particular large selection trace. Do not generalize to full records or the mixed inventory workload, and do not integrate either gather variant as-is. No rerun, competing PR or production change. A distinct follow-up would need a real selection trace proving substantial block locality and an equivalent ordered-output, revision-safe block-local candidate; otherwise prioritize existing serial storage work. 


## Read-side overhead budget after publication — Dec 1 SGT

Reconciled live main `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`, serial packed proof `ad8322019467d161d8676a102b1932cde51f20c7` (delta pages rejected; serial now owns integrated workload break-even), this branch `e85769745f3b6d2c0774720e9f0c9e94d29337f5`, open PRs and current Actions. No pending duplicate query proof. #100 opt-in draft and separate publication hold unchanged, #101 unrelated failing tooling CI. Worker lane owns browser harness recovery. No production changes or new CI.

New read-specific budget from the existing exact-head [46543952698](https://github.com/natanelia/zerocopy/actions/runs/46543952698) logs: independently parsed all 108 verified trials from jobs 142289612098/142289611584/142289612122, 36 each at 1k/10k/100k. Use only baseline raw schema, identical A/A and JSON getView. Match by size and round, exclude initial publication (step 0); for each requested batch size sum 18 wall-clock events (3 later publications x 3 key patterns x 2 repetitions), take JSON minus columnar in each of six rounds, report median paired sum divided by 18. Both readers receive the same batch size and independent keys. Not individual-event p95, nor a measured hardened-schema margin. No fresh runtime execution.

| Requested IDs per reader | 1k roads ms saved/burst | 10k | 100k | 100k rounds with positive aggregate |
| ---: | ---: | ---: | ---: | ---: |
| 1 | .0196 | .0336 | .0149 | 5/6 |
| 8 | .0473 | .0177 | .0301 | 6/6 |
| 32 | .2562 | .1723 | .0829 | 5/6 |
| 128 | .9116 | .7507 | .6402 | 6/6 |
| 1024 | 5.3099 | 3.6556 | 2.9083 | 6/6 |

1024-ID bursts are only 20% of this trace's request events but account for median 83.5%/80.3%/80.2% of paired aggregate savings at 1k/10k/100k. At 100k the first-pass 32-ID average saving is effectively zero (-.00088 ms); immediate repeats save .2295 ms. Do not call all first passes uncached or use this artificial batch mix as a user telemetry distribution. 100k A/A median paired per-burst differences for 1/8/32/128/1024: -.0002/-.0011/-.0024/+.1160/-.1972 ms (signed A/A minus baseline). This is a noisy small sample, not a confidence bound.

For the 100k trace only, sum selected later query wall and all three later publication round trips in each arm, subtract columnar from JSON, divide by 3, and take median of six within-round differences. This is the **remaining read/publication allowance per revision for any incremental owner edit/safety cost**, not measured complete session speed:

| Included batch sizes | Query-only saving ms/revision | After measured publication cost ms/revision | Positive pairs | A/A after publication median |
| --- | ---: | ---: | ---: | ---: |
| 1/8/32 (18 bursts per revision) | .907 | .602 | 5/6 | -.019 |
| +128 (24 bursts) | 4.699 | 4.384 | 6/6 | .575 |
| +1024 (30 bursts) | 21.780 | 21.465 | 6/6 | -.996 |

The small-selection allowance spans -.386 to +1.200 ms across six rounds; the full trace +20.707 to +28.473. Publication round trips already include wire creation and slowest reply; do not add worker attach times again. The benchmark does NOT time owner edits, so even the 21.465 ms is not a measured end-to-end break-even. Cold time includes first verified reply and must not be added to the full initial event sum without removing overlapping phases. Raw schema cold is faster at 100k here, but loses all six cold pairs at each of 1k/10k; no extrapolation to hardened ingress, real editing frequency, copied mode, full materialization or browser tails.

**Serial handoff:** qualify the opt-in read-heavy road path with separately reported small-selection (<=32), medium (128) and large (1024+) cohorts on the exact hardened implementation, counting owner edits and publication once, against strongest equivalent JSON. Require realistic per-revision query frequencies; do not let a large-selection aggregate mask small-selection responsiveness. The ~.6 ms remaining budget for the 100k small-selection slice is too little to justify a generalized migration without measured edit costs. The 2.91 ms/burst large-query margin is a concrete target to preserve, not permission to spend it on unnecessary format complexity. The serial owner is already planning integrated qualification; no competing proof, CI, PR, merge or publication. All nine workflow triggers at this branch inspected; this notes-only path matches none.


## Broad-query selectivity attribution — Dec 1 SGT

Distinct from the serial owner's aggregate read-heavy economics (packed-schema branch 206fd081cbccb0b2133798ed4797e18c696d236b). Same existing [matched browser run 46468569094](https://github.com/natanelia/zerocopy/actions/runs/46468569094), exact head 6ac445d1cd04b77f54dfcbd88800e2ca1417fc6f. Independently parsed 36 verified measured trials per engine, jobs 142023879752/142023880143; six round-matched pairs of schema-json-shared-typed-seeded-dense-blockscan versus json-shared-typed-seeded-dense-noinsert. Exclude warmups. Eight readers, 100k public roads; full extent is two different events (84 includes undo/publication, 86 query only). The driver assigns kind=(anchor.kind+w)%4 over the same extent, so workers w and w+4 have identical spatial/validation predicates, but **different point requests**. Do not deduplicate entire replies. This is simulated workload, not production telemetry.

For each matched event assert eight readers, matching visible count between arms, and duplicate-kind counts within each arm. Per kind/round average the two readers' scanMs, then compute median paired schema/JSON ratio across the six independent rounds. No treating readers as independent replicates. At step 86:

| Matching rows (relative kind position) | Chromium JSON → schema scan ms | Paired ratio; schema wins | Firefox JSON → schema scan ms | Paired ratio; schema wins | Geometry Float64 values copied per schema reader |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 91,907 (0) | 715.47 → 182.44 | .267; 6/6 | 656.60 → 103.57 | .162; 6/6 | 2,369,682 |
| 7,362 (1) | 86.87 → 58.95 | .695; 6/6 | 71.27 → 31.67 | .455; 6/6 | 2,247,712 |
| 229 (2) | 15.85 → 42.30 | 2.461; 0/6 | 9.91 → 18.58 | 1.714; 1/6 | 737,280 |
| 502 (3) | 21.98 → 41.79 | 1.905; 0/6 | 10.79 → 17.05 | 1.904; 0/6 | 1,179,648 |

Step 84 paired ratios in same kind order Chromium .259/.385/1.558/.923 (wins 6/6/1/3 of 6); Firefox .169/.354/.808/.505 (6/6/4/6 of 6). Scan phase only; neither latency p95 nor app speedup. Across both engines and all measured matching schema trials at both steps, identical copy counters for each duplicate-kind worker: 792 column block copies per reader; geometry window copies 290/275/90/144 respectively. Sum of geometry values copied across eight readers per full command = 13,068,644 Float64 values = 99.706 MiB logical copy traffic; the 4 repeated predicates account for half (49.853 MiB). The two rare kinds return 0.731% of all matches but account for 29.34% of geometry copy traffic. These bytes include unused prefetch and repeated ranges, not unique payload size, physical memory traffic, retained bytes, resident memory or an exact achievable saving. Scratch remains bounded. There is no timing attribution for individual geometry copies.

Source audit: [query driver](https://github.com/natanelia/zerocopy/blob/6ac445d1cd04b77f54dfcbd88800e2ca1417fc6f/proofs/persistent-columnar-table-20261127/road-grid-scale-browser.mjs#L143-L168), [scan](https://github.com/natanelia/zerocopy/blob/6ac445d1cd04b77f54dfcbd88800e2ca1417fc6f/proofs/persistent-columnar-table-20261127/schema-lane-runtime.mjs#L132-L169), [window reader](https://github.com/natanelia/zerocopy/blob/6ac445d1cd04b77f54dfcbd88800e2ca1417fc6f/proofs/persistent-columnar-table-20261127/schema-runtime.mjs#L121-L169). It loads all eight scalar/range columns per block and uses forward 8192-value windows even when the next matching row is far away. Area alone is not a sufficient scan dispatch signal.

**Handoff:** retain the bounded block scan for dense validation; do not use geographic extent alone to dispatch all broad queries. Rare-kind queries need a separate gate in the serial hardened proof: compare same schema indexed no-insert, existing window scan, and (only if a meaningful distinct hypothesis remains) exact range or bounded adaptive geometry coalescing after filtering, with complete tuples, old-root/occupancy checks, real selectivity and matched JSON. Use a cheap revision-safe estimate of candidate count and observed physical locality; no hard-coded threshold inferred from four kinds, no dual storage solely for fallback, no regression claims from a single service-phase measure. A duplicate-predicate shared result is a separate worker/application ownership issue, not a kernel improvement. Preserve each reader's point requests and revision identity. No new experiment to compete with serial integration or worker qualification.

Reproduction: parse JSON after the log timestamp delimiter "Z "; retain verified and round>=0, match arm/round and step, then compute per-reader scan averages and ratios as above. Sum queryProfile.geometryValuesCopied*8 across all readers. All 72 measured trials reported verified; this run performed analysis only, not a new runtime test. Main 84ad23a76ee197f45cbc7316017f28b5bbe93d6c, #100 exact head unchanged; separate publication holds unchanged. All nine workflows on this branch checked: this notes-only change matches no trigger. No production PR, new CI, merge or publication.


## Hardened road replay: spatial index refresh masks selective-read gains — Dec 1 SGT

Consumed serial's completed [46674523516](https://github.com/natanelia/zerocopy/actions/runs/46674523516) at exact head `9a90a847d6a08f115c6185feacb82dee6e83de6b`; all four jobs green. No new run. All 72 measured fresh-process records independently parsed from jobs 142738558264/142738558774/142738558845/142738558925, six balanced rounds per size/scenario, JSON / hardened / identical JSON A/A. Every trial reported verified, 13 events, 12 full-root checks (864 reported total), and visible count equality checked per reader/step across all matched arms. Two actual Node shared-memory readers. This analysis concerns reader phases, not serial's end-to-end build/write/publication economics.

For each trial and event take max across two readers of the specified phase, then sum over steady sparse steps (step>0 and !broad). For the combined reader phase take max per event of the **same reader's sum** indexMs + scanMs + pointAndFullMs, not the sum of maxima. Match by size/scenario/round. Display separate arm medians and median within-round hardened-minus-JSON differences (negative is faster), with identical JSON A/A differences as a noise control. No discarded samples or treating workers as independent trials.

| Roads/scenario | Sparse point+full phase JSON → hardened ms (paired ratio) | Combined sparse reader phases JSON → hardened ms | Paired difference ms; wins/6 | Combined phases excluding step 11 paired difference ms; wins/6 |
| --- | ---: | ---: | ---: | ---: |
| 10k sparse | 12.556 → 7.533 (.632) | 23.748 → 17.973 | -6.658; 6 | -5.639; 6 |
| 100k sparse | 10.436 → 6.902 (.656) | 32.227 → 33.963 | +.978; 3 | -4.024; 6 |
| 10k validation (sparse steps only) | 7.699 → 5.084 (.631) | 17.355 → 11.941 | -5.245; 5 | -2.076; 5 |
| 100k validation (sparse steps only) | 6.292 → 3.856 (.626) | 23.668 → 24.257 | -.437; 4 | -3.182; 6 |

The 64-key + miss + one full-record phase wins all six aggregate pairs in each cohort. Cold first indexed scan is slower for the hardened reader (e.g. 100k sparse reader 0, median paired ratio 1.123, 0/6 wins), while cold point+full wins 6/6 for both readers in that cohort. The combined steady 100k sparse phases are inconclusive overall (A/A paired +.629 ms); the reduced slice excluding step 11 is attribution only, not a new replay, and A/A +.662 ms. The broad validation scan at 100k still wins all 6 pairs: sum of max scan phase over three full-extent events 1917.813 → 329.027 ms, median paired ratio .172, A/A .996. Those broad events match only common kinds (~7.36k and 91.9k rows); they do not settle the rare-kind browser regression above.

**New actionable bottleneck:** step 11 toggles only `reviewed` on 1% of records; no ID, bbox, kind, active state or geometry changes. Yet the worker calls full `t.get` and index.upsert for every changed row. At 100k that is 1,000 full-row loads and membership rebuilds per worker (2,000 across both), even though spatial membership is identical. Index phase (slowest reader) alone:

| 100k scenario | JSON → hardened median ms | Median paired excess ms | A/A excess ms | Hardened wins |
| --- | ---: | ---: | ---: | ---: |
| Sparse-only | 16.085 → 21.382 | +5.295 | +.067 | 0/6 |
| With periodic validation | 12.609 → 16.634 | +2.710 | +.232 | 0/6 |

At 10k this step has 100 edits; paired excess +.151 ms (sparse A/A +.538) and -.197 ms (validation A/A -.102), not a clear material loss. At 100k sparse, all other sparse index steps summed give only +.166 ms paired excess. The step-11 loss is not a point projection regression and is not attributed to a particular decode function. The actual cost of a proposed fix has not been measured.

Source audit at exact head: [worker refresh / trace](https://github.com/natanelia/zerocopy/blob/9a90a847d6a08f115c6185feacb82dee6e83de6b/proofs/persistent-columnar-table-20261127/hardened-road.mjs), [index](https://github.com/natanelia/zerocopy/blob/9a90a847d6a08f115c6185feacb82dee6e83de6b/proofs/persistent-columnar-table-20261127/editor-viewport-index.mjs), [shared base](https://github.com/natanelia/zerocopy/blob/9a90a847d6a08f115c6185feacb82dee6e83de6b/proofs/persistent-columnar-table-20261127/shared-viewport-grid.mjs). Inherited upsert removes/reinserts membership, invalidates cached materialized validation, and stores the full row in the overlay, even though candidate filtering needs only seven spatial fields. `cacheMisses:false` disables admission in this particular replay, not in the general index. Do not infer memory savings from these source facts.

**Serial handoff:** for the next existing matched hardened replay, distinguish spatial membership changes from content changes. A trusted owner can derive a revision-scoped changed-spatial ID subset from validated before/after identity, existence, active, kind, bbox; all changed IDs still invalidate materialized validation (including geometry changes preserving bbox, reviewed/speed/nullable fields). Missing, deleted, inserted, moved, active or kind changes update membership; on uncertain provenance/base/revision or skipped changes fall back to full reconciliation. Alternatively project just the seven spatial fields from the attached root and compare membership, retaining only spatial metadata if the internal rowFor contract permits it. Never use the mutable current index to answer historical roots. Validate both JSON and columnar under the same improved index protocol; don't manufacture a relative win by optimizing one arm's avoidable maintenance. Compare unchanged baseline/A/A, include owner-side classification and wire costs in whole session, preserve query order and exact tuples, assert cache invalidation even when membership unchanged, undo/reinsert, same-bbox geometry edits, skipped/failed publications, copied/shared attach and retained roots. Report index work count and timing separately from scan and point+full; measure overlay retention rather than equating row count with heap bytes. No inferred improvement magnitude.

Live main still 84ad23a76ee197f45cbc7316017f28b5bbe93d6c; latest serial head above and existing browser sparse-isolation run cancelled; #100 exact-head CI/docs succeeded with separate publication hold; no changes to #99/#96 or other lanes. All nine workflows on this branch inspected, none trigger on this notes path. Analysis only; no new CI, production changes, PR, merge or publication.


## Metadata-selective read qualification gap — Dec 2 SGT

Source audit, not a new timing result. The two completed exact-head road matrices [46674523516](https://github.com/natanelia/zerocopy/actions/runs/46674523516) (72 measured Node trials; four jobs green, head 9a90a847d6a08f115c6185feacb82dee6e83de6b) and [46468569094](https://github.com/natanelia/zerocopy/actions/runs/46468569094) (72 measured Chromium/Firefox trials; two jobs green, head 6ac445d1cd04b77f54dfcbd88800e2ca1417fc6f) both explicitly set reviewedOnly:false and minimumSpeed:0 on every query. See [Node query generator](https://github.com/natanelia/zerocopy/blob/9a90a847d6a08f115c6185feacb82dee6e83de6b/proofs/persistent-columnar-table-20261127/hardened-road.mjs#L94-L97) and [browser generator](https://github.com/natanelia/zerocopy/blob/6ac445d1cd04b77f54dfcbd88800e2ca1417fc6f/proofs/persistent-columnar-table-20261127/road-grid-scale-browser.mjs#L143-L150). These 144 measured trials therefore qualify kind/bbox/active filtering, not metadata-selective performance. Other smaller tests may cover these predicates; this is not a claim of missing correctness coverage everywhere. The current serial [patch-intent run 46685976662](https://github.com/natanelia/zerocopy/actions/runs/46685976662) is in progress at aa395863696320b0be7ab86b1b5f184acd9a39ee and its generator retains the same disabled filters. Do not duplicate or interrupt it.

Distinct read-side issue: [ViewportIndex.query](https://github.com/natanelia/zerocopy/blob/9a90a847d6a08f115c6185feacb82dee6e83de6b/proofs/persistent-columnar-table-20261127/editor-viewport-index.mjs) calls load(id) and validate(row) before matches(row,q) on every cache miss. The cache-disabled hardened replay repeats this on every indexed query. In contrast both direct column block and JSON view broad paths reject reviewed/speed predicates before geometry validation and materialization. Thus a geographically dense query with a selective metadata predicate could favor a different path than predicted by the current kind-only screen. No counts of rejected metadata candidates, timing or memory savings can be inferred from these runs. The existing shared-grid test uses spatial-only matches; it does not establish filtered cache behavior. No new runtime test performed (local checkout DNS fails).

Handoff for the next adaptive-query gate: replay identical real road snapshots with reviewed-only, minimumSpeed:40, both predicates and the existing unfiltered control at the same viewport/extent. Record spatial candidate count, metadata-pass count, cache hits, full row loads, geometry values copied, validation calls and final exact ordered tuples; match baseline/candidate/A/A and include cache-disabled, cold and warm runs. A first candidate is to test metadata using the existing narrow projection (or JSON view) before loading geometry, only where it is selective enough to pay for the extra lookup; do not presume that the projection is cheaper on dense matches. For a generic index, retain row/validation caching semantics or use a distinct opt-in lazy-validation path; never blindly move a possibly side-effecting validate callback across a generic predicate. Verify null speed, threshold equality, reviewed toggles in both directions, same-bbox geometry edits, cache hits after changing predicates, eviction, delete/reinsert, stale publication and historical-root isolation. For any cache-admitting arm, a row rejected by one filter must remain eligible for later queries, and a previously accepted row cannot survive a revision with stale metadata. Qualify both storage arms symmetrically and compare complete round trips; no hardcoded selectivity threshold or inferred speedup. Wait for serial patch-intent result before any integrated follow-up. All nine branch workflow triggers checked; this notes-only change matches none. Main remains 84ad23a76ee197f45cbc7316017f28b5bbe93d6c, #100 exact-head CI/docs passed but existing review/publication hold remains, no changes to #99/#96 or other lanes. No new CI, production edits, PR or merge.


## Fresh requested-key reads after patch-intent qualification — Dec 2 SGT

Consumed exact-head [46685976662](https://github.com/natanelia/zerocopy/actions/runs/46685976662), head `aa395863696320b0be7ab86b1b5f184acd9a39ee`, job 142779934182 succeeded. All 50 measured JSONL trials (five arms, ten balanced rounds) parsed from logs, verified=true, 13 events and 12 full-root checks each. Two shared Node readers, 100k real public roads. This is a new read-side attribution of existing evidence, not a new timing run or a production improvement.

The [generator](https://github.com/natanelia/zerocopy/blob/aa395863696320b0be7ab86b1b5f184acd9a39ee/proofs/persistent-columnar-table-20261127/hardened-road.mjs#L171-L174) requests 64 keys plus one known miss and one full row per reader/step. Reproducing the formula for steps 0–12 gives 832 distinct requested hit IDs per reader, **zero repeated hit IDs** and zero point IDs previously requested as the explicit full-row target. This is stronger evidence of fresh requested-key performance than the inventory trace's 85.83% repeat rate. Still not guaranteed uncached: index loads, spatial matches, historical checks and internal caches may have touched keys, and each command has a repeated miss. The timing combines point and full-row reads, so not an isolated get() benchmark.

For each trial sum the slowest-reader pointAndFullMs, scanMs, attachMs or the maximum of the SAME reader's attach+index+scan+pointAndFull per event. Round-match hardened-patch to json-patch and the identical json-patch-aa to json-patch. Report arm medians and median within-round ratios; no bulk step 11 or cold step 0. No samples discarded. Two query-only steps (5,12) and nine one-ID publication steps (1,2,3,4,6,7,8,9,10); not enough events per trial for a robust p95.

| Cohort/metric | JSON patch → hardened patch (ms, sum per trial) | Paired ratio; wins/10 | JSON A/A ratio |
|---|---:|---:|---:|
| Nine one-ID publications: point + full | 13.493 → 7.170 | .541; 10 | .956 |
| Same: scan | 8.619 → 6.619 | .763; 10 | .881 |
| Same: attachment | 2.716 → 4.564 | 1.676; 0 | .925 |
| Same: combined reader phases | 23.560 → 18.060 | .732; 10 | .955 |
| Same: actual round trip | 30.480 → 23.345 | .763; 10 | .948 |
| Same: complete owner-to-reply | 33.613 → 31.353 | .930; 7 | .954 |
| Two query-only: complete round trip | 4.315 → 3.526 | .802; 7 | .961 |

Median paired point+full saving 5.972 ms across nine commands; attachment excess 1.846 ms; complete owner-to-reply saving 2.339 ms (A/A saving 1.439 ms). Independent phase maxima/medians must not be added. Reader gain robust for this specific fresh-key trace; complete sparse-edit gain is near the magnitude of the identical-build control. Query-only slice is only two commands per trial and noisy. No production latency claim or direct comparison across runners.

Handoff: preserve the measured read-side advantage and keep scalar patch opt-in; do not extrapolate the broad-scan or bulk-edit win to ordinary one-row editing. Prioritize the serial owner's full-row mutation diagnostic rather than introducing another lookup kernel. Latest [diagnostic run 46698298965](https://github.com/natanelia/zerocopy/actions/runs/46698298965) stopped at Existing contract regressions: job 142824372201 logs show SyntaxError: Identifier 'handle' has already been declared; no timing result. Serial owner owns that repair. If a subsequent profiling gate isolates attachment, use existing schema-runtime attach profile (initWorkerMs/dictionaryMs/shapeMs); preserve shape and lifetime validation and compare exact same workload. Shard reuse already failed its total-work gate. No new CI or code experiment; nine branch workflow triggers checked and this notes path triggers none. Main unchanged; #99/#100 holds unchanged, #96 untouched.


## Hardened road cold-query infrastructure handoff — Dec 2 SGT

The serial edit-phase repair completed: [46710114917](https://github.com/natanelia/zerocopy/actions/runs/46710114917), exact head `7dd101ece411445a623fd9f8101f37da090f43c6`, job 142866951841 green, 35/35 contract tests. Parsed all 18 verified measured records, six rounds in each of hardened-patch, identical A/A and profiled arms, 216 complete root checks, 100k public roads, two Node shared readers. This is not a new candidate timing run. Uninstrumented medians: cold 748.535 ms, owner table build 423.398 ms, seed + shared grid build 282.242 ms, initial command 39.277 ms. Median within-trial seed/cold fraction 37.85%; A/A 37.62%, profiled 38.07%. All three arms publish 9,422,400 grid bytes. The cold metric excludes input parsing and oracle verification; initial command is not standalone worker startup. Do not add it to cold a second time.

**Avoid a duplicate index-construction experiment:** the current [hardened-road.mjs](https://github.com/natanelia/zerocopy/blob/7dd101ece411445a623fd9f8101f37da090f43c6/proofs/persistent-columnar-table-20261127/hardened-road.mjs#L167-L171) uses `packSharedGrid(packSpatialSeed(rows),256)`, the legacy Map/Set builder, although `packTypedSharedGrid` is already present and previously qualified. The legacy and typed builder blob SHAs (563215ed7930604e82ce081ba50bb25dcfc9ff6f and 58cb2865cef8b320b3fa8a85d7413ac93b3699d8) match exact heads `d7a82ededaf7e10c1b30a4d56ad389c040a498f8` (builder screen), `6ac445d1cd04b77f54dfcbd88800e2ca1417fc6f` (matched browser architecture), and current diagnostic. Editor index blob matches the browser architecture head, not the earlier builder screen.

Reparsed the 18 measured 100k records from [46431609339](https://github.com/natanelia/zerocopy/actions/runs/46431609339), job 141892560537: legacy/typed/legacy A/A median first build 322.621/101.670/335.536 ms, repeat 304.243/101.561/308.773 ms; identical complete descriptor SHA-256 f77592f6464955fa22299e354df3e70eaa4e6dfca346fcae4cd1ee77f0510dec and 9,422,400 bytes for every arm. These timings cover pre-decoded seed construction into postings, not current hardened app startup. The existing README also records a 1k loss and prior browser integration wins; no universal default. Do not subtract or multiply historical savings into the current cold total, or claim that the current JSON/columnar difference comes from this common builder.

Handoff: in the next already-planned serial/worker matched hardened browser gate, reuse the existing typed builder symmetrically for JSON and columnar at 100k, retaining a legacy control if comparing historical cold behavior. Verify exact descriptor bytes on the actual hardened row input (matching size alone does not establish identity), unchanged full ordered results, retained/forked roots, stale/revision guards and separate seed packing/build/first answer timers. At 1k retain the legacy control, no automatic threshold. This removes a known legacy query-infrastructure cost from the next qualification without a new storage kernel or duplicate job. No new timing or production-readiness claim. All nine workflow triggers on this branch exclude this notes-only path. No production code, new CI, PR, merge, release, or publication; #99/#100 holds unchanged; #96 untouched.


## Index-intent read contract: existing overlay rows are not exercised — Dec 2 SGT

Reviewed live serial head [04173df](https://github.com/natanelia/zerocopy/commit/04173df857bf07115f6634f183b44799df869c32) before its new index-intent result was available to this lane. The connector's commit-workflow lookup exposes PR-triggered runs only; it returned none for this push proof. Do not interpret that as a failed or absent run, rerun it, or compare with the earlier differently shaped unfiltered trace. The preceding diagnostic 46710114917 job 142866951841 is confirmed green. Main unchanged 84ad23a76ee197f45cbc7316017f28b5bbe93d6c; #99/#100 holds unchanged.

Independently enumerated the actual 100k ID generator in hardened-road.mjs: step 3 toggles 24,573; step 11 toggles 1,000 distinct IDs (97*j+17, j=0..999), from 17 through 96,920. Zero overlap with step 3 or with any earlier nonmetadata edit ID (8,191; 16,382; 57,337; 65,528; 99,999; 100,000). Thus every reviewed-only update in the candidate targets an unshadowed base ID; the test never toggles metadata on an already modified active overlay row or toggles the same ID back. Cache admission is disabled throughout. New filtered queries do check two selected IDs against the current storage oracle, a useful improvement over the old unfiltered workload; they do not establish the general cache or overlay contract.

Source-level risk: ViewportIndex.upsert stores the entire input row in rows; rowFor returns that stored row for an active overlay. SharedBaseViewportIndex.rowFor delegates to it when shadowed. The new metadataOnly branch deletes only cache entries, so if an existing overlay row's reviewed value changes, rowFor would still return the old reviewed value. Current candidates consult only spatial fields and query loads the current root, so this is NOT an established incorrect query result or a reason to discard the scoped timings. Do not promise rowFor returns a current full record after adopting the new intent path. The base version already returns only spatial fields, making a spatial-only contract more coherent.

Handoff: before generalizing, add a focused existing-index contract regression (no new full benchmark needed): move a road to create an overlay, prime validation cache, patch reviewed twice and speed including null/threshold crossing, invalidate content without altering membership, assert ordered results and validation calls under both cache admission modes, and verify rowFor's explicitly spatial-only contract or load current full row from the attached snapshot. Include same-bbox geometry edit, deletion/reinsert, unaffected cached neighbor and stale/skipped base fallback as appropriate. Avoid a second full replay while serial owns this screen. Current source uses a trusted sequential step guard, not a general revision/base proof. No runtime tests executed for this source audit; deterministic ID enumeration only. No claimed timing win, no production code, no new CI or PR. Existing notes-only path on this exact branch has already been checked against its nine workflow triggers.


## Shadowed-row cache contract — focused replay, Dec 2 SGT

Follow-up to the coverage gap above, without rerunning the serial owner's successful [46721119792](https://github.com/natanelia/zerocopy/actions/runs/46721119792). Tested the exact three source modules at serial head `04173df857bf07115f6634f183b44799df869c32`: editor-viewport-index blob `fde97de6adda4b09df0de50c54e59b973a316b5a`, shared-viewport-grid `563215ed7930604e82ce081ba50bb25dcfc9ff6f`, lane-fixture `b2a7c83e26cccb0a514d4dd81717083a85d0ae62`. Executed in an isolated V8 JS environment with module import/export wrappers removed and ArrayBuffer substituted for unavailable SharedArrayBuffer; no WASM, worker, storage attachment, real road timing or shared-memory concurrency qualification. Local Node checkout still blocked by DNS. Three deterministic synthetic records are intentionally a contract test, not a performance fixture.

82/82 comparisons passed (66 ordered query/oracle results, 12 membership/neighbor-cache checks, two spatial-only base-row checks and two negative-control checks). For both cache-admission modes: move a road into the overlay, toggle reviewed false/true/false using only the existing intent path's cache.delete(id); unfiltered, reviewed-only and minimum-speed results match the independent current-row oracle; overlay membership and unaffected neighbor cache identity remain unchanged. Speed null/30/60 and same-bbox geometry changes use the ordinary replacement path, as do delete/restore. In cache-enabled mode 11 loader calls versus 63 with admission disabled, over the 33 queries per mode; these counts are not latency measurements. Deliberately omitting invalidation on a primed base row reproduces an incorrect reviewed-only result (negative control). In both modes, rowFor(0).reviewed still returns true after the final toggle to false, confirming the stale overlay field noted above, despite correct query results.

Reproduction in the pinned source directory with normal Node module imports (the equivalent snippet below is intended for the full checkout; the actual run used the V8 substitution described above):

```js
import assert from 'node:assert/strict';
import {packSpatialSeed} from './editor-viewport-index.mjs';
import {packSharedGrid,SharedBaseViewportIndex} from './shared-viewport-grid.mjs';
import {bounds,mixedMatches,validateMixed} from './lane-fixture.mjs';
const mk=(id,xy,reviewed=true,speedLimit=50)=>({
  id,xy,...bounds(xy),kind:1,active:true,reviewed,speedLimit,
  roadName:'road '+id,connections:[]
});
const seed=[mk(0,[0,0,8,8]),mk(1,[10,10,12,12]),mk(2,[200,200,220,220])];
const q={left:-10,bottom:-10,right:50,top:50,kind:1,reviewedOnly:false,minimumSpeed:0};
const qs=[q,{...q,reviewedOnly:true},{...q,minimumSpeed:40}];
const makeIndex=()=>new SharedBaseViewportIndex(
  packSharedGrid(packSpatialSeed(seed),16),seed.length,16,32);
for(const cacheMisses of [true,false]){
  const rows=new Map(seed.map(r=>[r.id,r]));
  const index=makeIndex();let loads=0;
  const load=id=>{loads++;return rows.get(id)};
  const check=()=>{for(const query of qs)assert.deepEqual(
    index.query(query,load,mixedMatches,validateMixed,{cacheMisses}).visible,
    [...rows.values()].filter(r=>mixedMatches(r,query)).map(validateMixed)
      .sort((a,b)=>a[0]-b[0]));};
  const moved=mk(0,[1,1,9,9]);
  check();rows.set(0,moved);index.upsert(moved);check();
  const membership=()=>[index.shadow.size,index.rows.size,index.rowCount,index.cellCount];
  const initial=membership(),neighbor=index.cache.get(1);
  for(const reviewed of [false,true,false]){
    rows.set(0,{...rows.get(0),reviewed});index.cache.delete(0);check();
    assert.deepEqual(membership(),initial);assert.equal(index.cache.get(1),neighbor);
  }
  // Known limitation: rowFor is not a current full-row accessor.
  assert.notEqual(index.rowFor(0).reviewed,rows.get(0).reviewed);
  assert.equal(Object.hasOwn(index.rowFor(1),'reviewed'),false);
  for(const speedLimit of [null,30,60]){
    rows.set(0,{...rows.get(0),speedLimit});index.upsert(rows.get(0));check();
  }
  rows.set(0,{...rows.get(0),xy:[1,1,1,1,9,9]});index.upsert(rows.get(0));check();
  rows.delete(0);index.remove(0);check();
  rows.set(0,mk(0,[4,4,6,6]));index.upsert(rows.get(0));check();
  assert.equal(loads,cacheMisses?11:63);
  const negative=makeIndex(),nr=new Map(seed.map(r=>[r.id,r]));
  negative.query(q,id=>nr.get(id),mixedMatches,validateMixed);
  nr.set(0,{...nr.get(0),reviewed:false});
  assert(negative.query(qs[1],id=>nr.get(id),mixedMatches,validateMixed)
    .visible.some(x=>x[0]===0)); // stale result if invalidation is omitted
}
```

Handoff: adopt the trusted sequential reviewed-only skip for this tested query contract, keep cache invalidation mandatory, and give rowFor an explicit spatial-only return shape before exposing a general patch intent. The test's negative assertions document current behavior, not a future acceptance requirement: once rowFor is narrowed, assert the absence of nonspatial fields for both base and overlay; keep the intentional no-invalidation control to demonstrate test sensitivity. For speed/geometry, only the replacement route was checked. Neither a forged metadata hint, skipped revision, nor shared-worker attachment has been qualified by this replay. Fold the small regression into the next existing integrated gate instead of opening another CI run.

Live main remains 84ad23a76ee197f45cbc7316017f28b5bbe93d6c; #99/#100 exact-head CI/docs success, both held draft; #100 Bun evidence and automated review present, separate approval gate retained. #101 CI 46454583542 failed and is outside this lane. Serial's packed-schema note a61d13c351dca7d8f08ca7b721299caa9ef3fba4 accepts trusted sequential membership skipping only. No production code, PR, new CI, merge, deployment or publication; #96 untouched. Notes-only path previously checked against branch workflow triggers.


## Bulk spatial edit: avoid full-row hydration for index maintenance — Dec 2 SGT

Consumed completed serial [lookup-phase run 46745872680](https://github.com/natanelia/zerocopy/actions/runs/46745872680), tested head `db91b74d059b014e28ba99ce0d2042b064fb9533`, [job 142995321430](https://github.com/natanelia/zerocopy/actions/runs/46745872680/job/142995321430), [raw artifact 15541955796](https://github.com/natanelia/zerocopy/actions/runs/46745872680/artifacts/15541955796). All 50 complete measured trials verified, 600 full-root checks and 37/37 real WASM contract tests. Ten balanced fresh-process rounds, 100k real roads, two Node shared readers, sparse viewports, five arms. No new CI. The serial owner owns write-phase attribution; this note isolates reader-side cost only.

Step 7 is a dispersed 1,000-row same-length geometry edit (not the step 11 reviewed-only patch). For each trial take the slower reader's indexMs, scanMs and pointAndFullMs separately, then median across ten rounds; wall is actual owner-measured worker round trip. These maxima can be from different readers and do not add to wall.

| Step 7, ms | JSON intent | Columnar intent | Columnar identical A/A |
|---|---:|---:|---:|
| Worker index update | 20.199 | 23.210 | 22.630 |
| Worker round trip | 22.276 | 24.781 | 24.012 |
| Sparse scan | .724 | .655 | .544 |
| 65 point requests + one full read | .850 | .499 | .479 |
| Owner edit + wire + worker round trip | 29.616 | 51.160 | 52.128 |

Median of each trial's max-reader indexMs / roundTripMs = .900 JSON and .938 columnar. This is a phase-duration ratio, not exclusive CPU time or a counterfactual speedup. Paired by round, columnar/JSON index ratio 1.148 (1/10 wins), round trip 1.087 (1/10), whole event 1.718 (0/10); identical-columnar A/A ratios .987/1.000/.993. Both paths update 1,000 memberships per reader, ending at 1,003 overlay/shadow IDs. Each reader hydrates all 1,000 changed full rows even though only 18/0 results are returned at this step. Current source hardened-road.mjs:165 calls t.get(current,id) for every changed ID. ViewportIndex.upsert needs only id, left, bottom, right, top, active and kind, but retains the entire row; geometry arrays, roadName, reviewed, speedLimit and connections are not needed for membership. Query already fetches the current full row separately. This is an avoidable materialization *hypothesis*, not measured decode cost or savings.

**Handoff:** when serial integrates spatial-only rowFor semantics from the previous cache contract note, introduce a dedicated checked seven-field projection for membership maintenance (not the current five-field point projection). JSON: use getView on the same pinned control, return undefined for absent key; columnar: compile project(spatialFields) once, retain checked ID/occupancy and missing semantics. Project both arms fairly. Keep normal full row reads for validation output and invalidate content cache on every relevant edit, including unchanged bounds and metadata. Do not trust a caller-supplied hint to skip necessary membership changes. Test active/inactive, delete/restore, cross-cell/overflow movement, same-bbox geometry update, stale/repeated revision, projected ID identity, cache-enabled queries, old-root retention and full ordered tuple oracle. Start with paired sparse 1% geometry steps and later sparse queries, measure projection versus index insertion separately and sampled RSS; include unchanged full-row and A/A controls. No need to rerun the completed write attribution or browser matrix. Only if projection alone remains costly consider owner-prepared spatial delta transport, measuring its serialization and shared/copy costs; do not add duplicate persistent storage prematurely.

No new performance measurement, runtime change, PR or new CI. Main remains `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`; #99/#100 existing draft/approval/publication holds unchanged, #96 untouched. All nine workflow triggers on this note branch checked: proof pushes filter on workflow YAML, CI/docs main/PR only, diagnostics manual, npm tags/manual. Notes-only update cannot match them.


## Checked spatial equivalence after projection — Dec 2 SGT

Serial owner [85d2d85](https://github.com/natanelia/zerocopy/commit/85d2d854f266e4d1f79fe62d58231e3de1b87bd5) accepted the seven-field projection handoff. Do not duplicate its implementation or timing experiment. Distinct question: after that projection is loaded from the current snapshot, can unchanged spatial membership be recognized without a caller metadata hint? Yes in a focused component replay, with mandatory cache invalidation. This can cover geometry-only interior vertex edits too, not just reviewed-only changes.

Replayed exact index classes and fixture functions from `db91b74d059b014e28ba99ce0d2042b064fb9533` (editor-viewport-index.mjs, shared-viewport-grid.mjs, lane-fixture.mjs) in isolated V8, stripping module syntax and using ArrayBuffer as a local substitute for SharedArrayBuffer; no worker, WASM, browser or timing execution. Synthetic directed rows only. Existing real-road run 46745872680 succeeded, but is not evidence for this candidate's speed. Source inspection shows step 7 bulk geometry and step 11 reviewed-only changes in this newer trace use the identical 1,000 IDs (k=(j*97+17)%100000), unlike the earlier trace. Cache admission is disabled there, so it does not replace cache-enabled testing.

Candidate invariant (trusted sequential current snapshot, no user-supplied skip hint; absence here means no active index entry, not absence from the table):
```js
const old = index.rowFor(id);
const next = row?.active
  ? Object.fromEntries(spatialFields.map(f => [f, row[f]]))
  : undefined;
const same = old === undefined ? next === undefined
  : next !== undefined && spatialFields.every(f => old[f] === next[f]);
if (same) index.cache.delete(id);
else if (next) index.upsert(next);
else index.remove(id);
```
Use the already planned checked projection instead of constructing it from a full row in the integrated test. Verify projected id equals requested id before comparison. Do not infer equality merely from equal cell keys; actual bounds still determine inclusive intersection. Neither cache nor membership is authoritative for complete records.

Reproduction input (cell 256, all default rows active/kind 0/reviewed true/speedLimit 50/connections []/roadName 'road '+id; make recomputes bounds from xy and applies overrides):
```js
const seed = [make(0,[1,1,8,8,20,20]),make(1,[30,1,40,3]),
  make(2,[60,1,80,3],{active:false}),make(3,[-50000,0,50000,10000]),
  make(4,[255,0,257,1])];
const edits = [
  [0,make(0,[1,1,9,8,20,20],{roadName:'changed',reviewed:false})],
  [1,make(1,[31,1,40,3])],
  [0,make(0,[1,1,1,1,20,20],{speedLimit:20})],
  [0,make(0,[260,1,270,20])],
  [0,make(0,[260,1,265,9,270,20],{kind:1})],
  [0,make(0,[260,1,268,9,270,20],{kind:1,reviewed:false})],
  [3,make(3,[-50000,0,0,5,50000,10000])],
  [3,make(3,[10,0,12,3])],
  [2,make(2,[60,1,80,3],{active:false,reviewed:false})],
  [2,make(2,[60,1,80,3])],[4,undefined],[4,make(4,[255,0,257,1])],
  [5,make(5,[0,0,10,10])],[5,undefined],[5,undefined],
  [0,make(0,[260,1,268,9,270,20],{kind:1,active:false})],
  [0,make(0,[260,1,268,9,270,20],{kind:1,active:true})]];
const boxes = [[-Infinity,-Infinity,Infinity,Infinity],[0,0,30,30],
  [30,0,30,30],[255,0,255,10],[256,0,280,30],
  [-50000,0,-49999,100],[60,0,90,4]];
```
Cross boxes with kind 0/1, reviewedOnly false/true, minimumSpeed 0/40 (56 queries per state). For cacheLimit 0 and 32, compare baseline remove/upsert and candidate against current Map oracle filter mixedMatches/map validateMixed/sort id. Query before edits and after each of 17; compare candidate rowFor for IDs 0..5 against active projection and compare rowCount. Negative control follows candidate but omits cache.delete on equal projection. All 4,284 comparisons passed (4,032 query comparisons, 252 projection/count checks); 6 of 17 updates skip membership per cache configuration. Negative control produces 132 incorrect ordered results with cacheLimit 32 and none with cacheLimit 0. First same-bounds interior geometry update leaves candidate overlay/shadow 0/0 versus baseline 1/1; later true spatial edits can eliminate that difference. Counts are fixture operations, not measured latency or memory savings. No repo tests or CI executed by this lane.

Handoff: add this regression to the serial projection proof, but treat checked equivalence as an optional separately measured arm (not a prerequisite to simple projection). Count equal-projection updates versus same-cell-but-different-bounds on the actual 100k road trace outside timing; if uncommon, keep the simpler unconditional update. Keep cache invalidation, exact ordered results, negative controls, real shared readers and old-root checks. Compare incremental index cost and complete round trip against projection-only and A/A with both cache modes. No need for a separate job or competing branch. Main 84ad23a; #99/#100 remain draft with existing exact-head successful CI and independent publication gates; #101 failed CI separate. Existing notes-only branch and unchanged workflow triggers; no production changes, new CI, PR, merge or publication.


## Reclaim obsolete spatial overlay entries on undo — Dec 2 SGT

Serial projection qualification [46766335803](https://github.com/natanelia/zerocopy/actions/runs/46766335803) is still in progress at exact head `e2e38ad21399167b306b7467ded37da6934f6888`; no duplicate job or changes to its branch. Different, long-lived read-index hypothesis: the current shared-grid `remove` permanently shadows every touched identity, including restored original rows, initially inactive rows and deleted post-base insertions. Returning a row to its immutable base spatial projection (or returning an initially absent/inactive ID to no active membership) can remove the reader-local override entirely. This is not persistent storage compaction or reclaiming arena memory. Existing real-road browser [46399718997](https://github.com/natanelia/zerocopy/actions/runs/46399718997) reached 518 shadow/515 overlay entries; its undo restores moved rows, not necessarily original base, so do not predict this candidate's benefit on that trace.

Fetched the exact current serial source files editor-viewport-index.mjs, shared-viewport-grid.mjs and lane-fixture.mjs at the above SHA. Executed their unchanged index algorithms and fixture/oracle in an isolated V8 evaluator after stripping imports/exports, with ArrayBuffer substituted for unavailable shared-memory execution. Compared the same seven-field projection in both arms. Candidate (proof only, valid trusted current snapshot, not a public API):
```js
function reclaim(index,id,row){
  if(row!==undefined&&row.id!==id)throw Error("mismatched identity");
  const baseActive=index.baseActive(id),s=index.base.seed,i=id*7;
  const equivalent=baseActive?!!row?.active&&row.left===s[i+1]&&
    row.bottom===s[i+2]&&row.right===s[i+3]&&row.top===s[i+4]&&
    row.kind===s[i+6]:!row?.active;
  if(equivalent){
    ViewportIndex.prototype.remove.call(index,id);
    if(index.shadow.delete(id)&&baseActive)index.shadowActive--;
  }else if(row?.active)index.upsert(row);
  else index.remove(id);
}
```
Direct parent remove clears the cached content and old local postings without creating another shadow. Decrement shadowActive only when an active base identity really was shadowed. Base inactive/absent and current inactive/absent are equivalent **for membership**, not for full record reads. Different bounds within the same cells must not be conflated. Metadata and geometry still come from the current snapshot and the full validation cache must be invalidated even when falling back to base.

Reproduce: 128 seed rows using mixedLane(id), override active with id%8!==0, cell 16. For each cache limit 0 and 64 construct independent baseline and candidate from packSharedGrid(packSpatialSeed(seed),16) and a current Map oracle. Baseline calls upsert(project(row)) or remove(id), projection uses spatialFields in original order. Start with four permanent x+1024 geometry moves for ids 1,9,17,25. Then for i=0..63, id=32+i, r=seed[id], tmp=128+i%4: (1) translate r's x by 1024, recompute bounds, set active true and kind=(r.kind+1)%4; (2) delete id; (3) restore {...r,reviewed:!r.reviewed,roadName:"復元"+id,speedLimit:60}; (4) insert active mixedLane(tmp); (5) delete tmp. Check initial state, after four permanent edits, and after every subsequent operation. Boxes [[-10000,-10000,10000,10000],[0,0,32,24],[16,0,16,30],[200,0,400,30],[1000,0,1200,40],[-100,0,100,40]], crossed with kinds 0..3 and reviewedOnly false/true (minimumSpeed 0/40 respectively). Compare both ordered full tuple query results to Map filter mixedMatches/map validateMixed/sort id, both rowCounts, candidate rowFor for ids 0..131 against active projected oracle, and shadowActive against count of active base IDs in shadow. Finally assert only four permanent shadows/overlays remain, shadowActive=4, and a mismatched requested id throws before changing shadow size.

**148,774 assertions passed**, 324 operations per cache mode (648 total), including inactive base restore, changed metadata on base restoration, deletion, repeated temporary inserts, boundary/large-range and filtered queries. Identical counts in both modes:

| Observed entry counts (per reader model) | Baseline | Candidate |
|---|---:|---:|
| Maximum shadow IDs at checkpoints | 72 | 5 |
| Final shadow IDs | 72 | 4 |
| Final active overlay rows | 60 | 4 |

The final shadow count is 94.4% lower in this deliberately undo-heavy synthetic fixture; not a latency, heap, PSS, real-road or shared-worker measurement. Candidate cannot bound overlay growth for permanently changed base rows; do not infer general memory reclaim. No Node/WASM/browser execution, no historical persistent root qualification, no full test suite. Check source shape/contract before integration; prefer an idiomatic index method with encapsulated base equivalence and cleanup over exposing prototype calls in production. This is distinct from the prior equal-current-projection skip, which does not reclaim an already shadowed row on true undo. Combine only once simple projection results are known. Include exact real-road original-base restore and permanent-edit controls, cache enabled/disabled, 4/8 actual readers, stale/base guard, current/retained root correctness, count entries separately from sampled RSS/PSS and measure sparse/wide p95 and update cost. Only advance if the real workload warrants it; no competing benchmark now.

Main remains 84ad23a76ee197f45cbc7316017f28b5bbe93d6c. #99/#100 draft gates unchanged, #96 untouched. Verified all nine workflow trigger declarations at query branch head 5a08b7673cf1048b3c525f88836de93646f081d9: proof jobs filter on workflow YAML, main CI/docs main/PR only, diagnostics manual, npm tag/manual. This notes-only change cannot match those push filters. No new CI, production PR, merge, deployment or publication.


## Cache coverage of the accepted spatial projection — Dec 2 SGT

Consumed existing successful [46766335803](https://github.com/natanelia/zerocopy/actions/runs/46766335803), exact proof head `e2e38ad21399167b306b7467ded37da6934f6888`, job 143067914318, [raw artifact](https://github.com/natanelia/zerocopy/actions/runs/46766335803/artifacts/15548924489). All 50 unique (round,arm) records independently parsed, verified=true, 13 events, two readers per event, 12 full-root checks per trial (600 reported total). The serial owner already accepted the columnar membership projection and rejected the JSON projection for this workload; use **unprojected JSON index-intent** as the stronger control. No new CI.

**The cache-enabled qualification is not a cache-pressure or cold-selectivity qualification.** The counters for every event and reader (loaded, hits, invalidatedCached, overlayRows, shadowRows) are identical across all 50 trials. Do not pool the repeated executions as independent cache observations. Summed counters for each one 13-command trace (including initial query):

| Reader | Full-row cache admissions/loads | Cache hits | Explicit metadata invalidations | Upper bound on cache entries |
| --- | ---: | ---: | ---: | ---: |
| 0 | 178 | 62 | 1 | 178 |
| 1 | 17 | 4 | 1 | 17 |
| Both | 195 | 66 | 2 | — |

Only 25.3% of spatial candidates hit the validation cache (66/261); **47 of the 66 hits (71.2%)** occur in step 11, the intentionally repeated viewport over changed IDs from step 7, with reviewedOnly enabled. Excluding step 11: 19 hits / 212 candidates (9.0%), 193 full-row loads. At step 11 both readers return one matching row each, but admit only one uncached row each; the remaining 47 candidates are cached. Thus this step verifies targeted content invalidation but does not measure cold selective geometry avoidance. The proof uses a 4,096-entry cache per worker: the cumulative loads themselves bound occupancy below 4.35% of capacity for either reader; capacity eviction cannot be exercised by this trace. No measured byte or process-memory saving follows. The final shadow/overlay counts (1005/1004 per reader) likewise do not represent undo-heavy churn: the controlled trace restores one base deletion and deletes one temporary insertion; the synthetic 94.4% reclamation result above must not be extrapolated to this replay.

For context, the accepted columnar projection preserves the existing point/read advantage (sum of max reader pointAndFullMs over steps 1–12 median 7.034 vs 11.901 ms in unprojected JSON; median round-matched ratio .613, wins 10/10), while sparse scan phase median 6.933 vs 7.443 ms (paired .931, wins 8/10). This timing includes five projected scalar fields for 64 IDs plus miss and full target; not uncached get alone. Same independent maxima are not additive wall-clock times. Attachment remains more expensive (sum 3.998 vs 2.467 ms, paired ratio 1.601; all 10 slower), consistent with earlier query notes, not a new attribution to a particular function.

**Handoff:** retain existing projection and mandatory cache invalidation. Do not use this successful replay as a gate for large bounded-cache memory/eviction or selective-query optimization. The next distinct adaptive-query control, when serial owner has capacity, should use a real pan/zoom revisit sequence exceeding the per-reader admission limit (also test limit 0 and small limits), cold and warm reviewed/speed predicates at same geometry, stable order, exact current/retained root oracle, explicit admissions/evictions/invalidations, per-reader occupancy and sampled memory. Prefer a separate opt-in early-metadata predicate only if cold filtered loads materially dominate; preserve generic validation callback semantics. Do not launch a duplicate browser job or prioritize cache/index tuning over the serial owner's full-row planner gate. This is a coverage gap, not a measured candidate speedup.

Reproduce by parsing timestamped JSON lines starting with {"n": in the job log, assert unique round/arm and the invariants above; sum loaded, hits, invalidatedCached over events for each reader and repeat excluding event 11. Verify identical counter tuples for every trial. Source: [driver](https://github.com/natanelia/zerocopy/blob/e2e38ad21399167b306b7467ded37da6934f6888/proofs/persistent-columnar-table-20261127/hardened-road.mjs#L166-L181), [targeted revisit](https://github.com/natanelia/zerocopy/blob/e2e38ad21399167b306b7467ded37da6934f6888/proofs/persistent-columnar-table-20261127/hardened-road.mjs#L218-L225), [cache implementation](https://github.com/natanelia/zerocopy/blob/e2e38ad21399167b306b7467ded37da6934f6888/proofs/persistent-columnar-table-20261127/editor-viewport-index.mjs). Main rechecked 84ad23a76ee197f45cbc7316017f28b5bbe93d6c, active PRs and comments inspected; #99/#100 exact-head CI/docs succeeded but publication holds remain; no changes to held or retired PRs. All nine workflow triggers at query branch head rechecked; this notes-only path matches none. Analysis only, no new runtime tests, repo lint/build, CI, production change, PR, merge or publication.


## Dense edit reader cost and read regression controls — Dec 2 SGT

Consume newly completed [range-plan run 46784069580](https://github.com/natanelia/zerocopy/actions/runs/46784069580), exact head d630b446d817c2fb10989909dce4c9705383f85a, job 143129388076, [raw artifact 15558799070](https://github.com/natanelia/zerocopy/actions/runs/46784069580/artifacts/15558799070). All 36 unique arm/round records independently parsed, verified=true, 13 events, two actual shared Node readers per event, 12 full-root checks per trial (432 reported); exact-head contract tests 41 passed, 0 failed. All result-count, cache-load/hit, invalidation and overlay/shadow counters identical across all 36 runs. No new execution. This new trace differs from the preceding spatial projection experiment: 10k dispersed geometry edits at step 5, 1k at step 7, 32 length-changing edits at step 8. Compare within this run only; no claim that the range-plan candidate is accepted.

Uninstrumented arms, six fresh-process paired rounds; medians of the sum of per-event maximum reader durations over steps 1–12 (ms). Ratio column is median of round-matched candidate/baseline ratios, not ratio of marginal medians. A/A is the separate unchanged columnar control.

| Phase | Strongest unprojected JSON | Projected columnar baseline | Range-plan candidate | A/A | Candidate/base paired ratio | A/A/base |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Point + full read | 11.833 | 6.775 | 6.667 | 6.607 | .985 | .962 |
| Sparse scan | 7.572 | 7.618 | 8.122 | 7.536 | 1.091 | 1.000 |
| Attach | 2.881 | 4.813 | 4.925 | 4.979 | 1.042 | 1.035 |
| Cold startup (direct total, not phase sum) | 1117.353 | 1198.380 | 1202.060 | 1197.868 | 1.006 | .996 |

Candidate point phase beats JSON all 6 rounds (paired ratio .552); attachment remains slower all 6 (1.701). Candidate/base scan ratio ranges .895–1.289, unchanged A/A .592–1.252. No demonstrated read acceleration from the writer change, nor sufficient precision to clear a tight scan regression gate. These are combined projected point/full reads, not isolated uncached get. All viewports are sparse; no broad-query, cache pressure, browser, or 4/8-reader clearance.

**New dense-edit bottleneck:** step 5 (10k same-length geometry edits) median max-reader membership refresh is 223.109 ms JSON, 121.655 ms projected columnar baseline, 117.185 ms candidate. Candidate vs JSON paired ratio .508, 6/6 wins. For each candidate trial select the reader with the highest indexMs and report its own load and apply timers (do not sum maxima from different readers): median load 51.379 ms, apply 65.470 ms; median within-reader apply/index fraction 56.3% (range 53.6–60.9%). Thus after projection, actual index mutation is now the majority of this reader stage. The 10k command itself is still 328.844 ms median candidate versus 308.445 ms JSON, paired ratio 1.057 (candidate wins only 1/6); median paired gap +17.502 ms. A purely arithmetic target would be ~27.2% lower slow-reader apply phase to close the paired command gap if all other phases and the critical reader stay fixed. It is not a measured attainable speedup (critical reader may change). Owner writer is still the larger absolute cost (candidate median 205.569 ms); serial writer qualification takes precedence.

Source confirms refresh first stages the requested identities then unconditionally removes/upserts each projected row: [refreshSpatialMembership](https://github.com/natanelia/zerocopy/blob/d630b446d817c2fb10989909dce4c9705383f85a/proofs/persistent-columnar-table-20261127/spatial-membership.mjs), [index](https://github.com/natanelia/zerocopy/blob/d630b446d817c2fb10989909dce4c9705383f85a/proofs/persistent-columnar-table-20261127/shared-viewport-grid.mjs). Step 5 moves the first x ordinate by one unit, so the existing query lane's checked equal-bounds and original-base reclamation hypotheses may apply to some edits, but actual equal-bounds fraction is unmeasured. Do not promise the 27% target or run another competing experiment. Next integration control when serial owner has capacity: count equal-current projection, same cell range but changed bounds, actual cell transitions and base restoration separately on this exact real-road trace; keep content invalidation independent in every case. If many same-cell moves occur, test updating the row projection without deleting/reinserting unchanged cell memberships; retain inactive/overflow/boundary, cache, retained-root and sorted output controls. Charge comparison and index mutation time, paired A/A, 4/8 readers and memory; keep broad-query control distinct. No change to public API.

Reproduce from timestamped JSON lines beginning with {"n": in job 143129388076: group by arm/round, assert unique 36 and verified/fullRootChecks, use Math.max over the two readers for each phase per event, sum events 1–12, pair by round. For dense apply attribution select the reader with largest indexMs in events[5], use its membershipProfile.applyMs / indexMs and (candidate.totalMs - JSON.totalMs) / applyMs. Six samples are insufficient for robust p95. Main rechecked 84ad23a76ee197f45cbc7316017f28b5bbe93d6c, recent active PR comments and exact #99/#100 CI/docs checked, publication holds unchanged; #96 untouched. Latest 30 Actions returned no pending run. All nine workflow triggers at the existing query note branch checked; Markdown-only update matches none. No new CI, runtime changes, PR, merge or publication.


## Reuse immutable grid memberships for changed bounds within the same cells — Dec 2 SGT

Distinct follow-up to the equal-projection and undo-reclamation checks above: even when exact bounds/kind change, the base's immutable posting lists may still be valid. Reuse those postings with a current spatial projection override; a changed exact bounding box is **not** a reason to reuse the old intersection test. For genuinely changed cell ranges, retain the existing shadow/local index mechanism. This targets the dense reader refresh, not the serial owner's mutation kernel. The serial owner's newly completed captured-row validation run [46792370855](https://github.com/natanelia/zerocopy/actions/runs/46792370855), exact head d6ed5d6b1f030ecd2733ec236bd04b561c884530, changes writer validation only. No duplicate CI. All 36 log records from job 143157743948 verified, 432 retained-root checks reported, 43/43 contract tests passed. The new run's uninstrumented owned-validation candidate still has median 84.068 ms slow-reader dense index refresh versus 159.503 ms JSON and 85.813 ms projected columnar baseline; no claim that the writer change speeds reads. Warm scan sums are noisy (candidate/base paired median 1.113, A/A 1.470; six rounds), so do not assert a tight read regression gate from it.

**Component proof:** fetched exact editor-viewport-index.mjs, shared-viewport-grid.mjs and lane-fixture.mjs at d6ed5d6b1f030ecd2733ec236bd04b561c884530 (blob SHAs fde97de6adda4b09df0de50c54e59b973a316b5a, 563215ed7930604e82ce081ba50bb25dcfc9ff6f, b2a7c83e26cccb0a514d4dd81717083a85d0ae62). Ran unchanged baseline algorithms in isolated V8 by removing module syntax, evaluating the three modules separately, and substituting ArrayBuffer for SharedArrayBuffer. No local repository checkout, actual shared worker, browser, WASM, or timing measurement. Candidate, expressed here as the tested component subclass (not a production API):

```js
const range = (r, cell) => {
  const a = [Math.floor(r.left/cell),Math.floor(r.right/cell),
    Math.floor(r.bottom/cell),Math.floor(r.top/cell)];
  return a.every(Number.isSafeInteger)&&a[1]>=a[0]&&a[3]>=a[2]&&
    (a[1]-a[0]+1)*(a[3]-a[2]+1)<=4096 ? a : null;
};
const sameCells = (a,b,cell) => {
  const x=range(a,cell),y=range(b,cell);
  return x===null ? y===null : y!==null&&x.every((v,i)=>v===y[i]);
};
class ReuseBaseCells extends SharedBaseViewportIndex {
  baseOverrides=new Map(); reusedBase=0; reusedLocal=0; rebuilt=0;
  baseRow(id){
    if(!this.baseActive(id))return undefined;
    const s=this.base.seed,i=id*7;
    return {id,left:s[i+1],bottom:s[i+2],right:s[i+3],
      top:s[i+4],active:true,kind:s[i+6]};
  }
  rowFor(id){return this.baseOverrides.get(id)??super.rowFor(id);}
  remove(id){this.baseOverrides.delete(id);super.remove(id);}
  upsert(r){
    if(!r.active){this.remove(r.id);return;}
    const id=r.id,base=this.baseRow(id);
    if(base&&sameCells(base,r,this.cell)){
      this.cache.delete(id);
      if(this.shadow.has(id)){
        ViewportIndex.prototype.remove.call(this,id);
        this.shadow.delete(id);this.shadowActive--;
      }
      if(spatialFields.every(f=>base[f]===r[f]))this.baseOverrides.delete(id);
      else this.baseOverrides.set(id,r);
      this.reusedBase++;return;
    }
    const old=this.rows.get(id);
    if(old&&sameCells(old.row,r,this.cell)){
      this.cache.delete(id);this.baseOverrides.delete(id);
      old.row=r;this.reusedLocal++;return;
    }
    super.upsert(r);this.rebuilt++;
  }
  candidates(q){
    const {offsets,members,overflow}=this.base,keys=this.keys(q),ids=new Set();
    const consider=id=>{
      if(this.shadow.has(id))return;
      const r=this.rowFor(id);
      if(r&&r.kind===q.kind&&r.left<=q.right&&r.right>=q.left&&
        r.bottom<=q.top&&r.top>=q.bottom)ids.add(id);
    };
    if(keys===null){for(let i=0;i<this.count;i++)consider(i);}
    else{
      for(const id of overflow)consider(id);
      for(const k of keys){
        const [x,y]=k.split(':').map(Number),slot=this.cellSlot(x,y);
        if(slot!==-1)for(let i=offsets[slot];i<offsets[slot+1];i++)consider(members[i]);
      }
    }
    for(const id of ViewportIndex.prototype.candidates.call(this,q))ids.add(id);
    return [...ids];
  }
}
```

Reproduce directed fixture using the source's mixedLane, bounds, mixedMatches and validateMixed. Define make(id,xy,patch={}) = {...mixedLane(id),active:true,kind:0,reviewed:true,speedLimit:50,xy,...bounds(xy),...patch}; seed 64 rows with xy=[id*16+1,1,id*16+4,5], active=id%11!==0, kind=id%4. Replace seed[0] with make(0,[-50000,-50000,50000,50000]), seed[1] with make(1,[15,1,17,4]), seed[2] with make(2,[-15,-15,-10,-10]), seed[3] with make(3,[0,0,0,0]). Cell size 16. Both baseline and candidate receive the same seven-field projection only. For cache limits 0 and 32, start independent indexes from same immutable grid and current Map oracle. Compare before changes and after every step:

- ID 0: make with [-49998,-49998,49998,49998] reviewed false; [1,1,2,2]; [-50001,-50001,50001,50001]; restore seed.
- ID 1: [14,1,18,4]; same geometry kind 1 reviewed false; [15,1,15,4]; restore.
- ID 2: [-14,-14,-9,-9]; [-16,-16,0,0]; delete; restore. ID 3: [0,0,1,1]; restore.
- For id=4..63, make with [id*16+2,2,id*16+6,6], kind=(id+1)%4 and reviewed=false. Record dense checkpoint.
- For each even id=4..62, make with [id*16+32,2,id*16+35,5]; then [id*16+33,2,id*16+36,5] reviewed false; restore seed.
- ID 65: [1,1,4,4]; [2,2,5,5] kind 2; delete.

At each checkpoint compare both indexes' full ordered query tuples against Map filter/map/sort oracle for boxes [[-Infinity,-Infinity,Infinity,Infinity],[-16,-16,0,0],[0,0,0,0],[15,1,15,5],[16,1,16,5],[17,1,17,5],[0,0,64,16],[64,0,128,16],[200,0,400,16],[500,0,1024,16],[1024,0,2048,16],[-50000,-50000,-49999,-49999],[49999,49999,50000,50000]], crossed with all four kinds and reviewedOnly false/true (minimumSpeed 0/40 respectively). Check candidate rowFor for IDs 0..69 against active projection, rowCount, shadowActive count, and disjoint baseOverrides/shadow. **94,416 checks passed**, 167 operations per cache configuration, 104 queries per state. Identical operation counts for both cache modes:

| Component count per reader | Baseline | Candidate |
| --- | ---: | ---: |
| Local posting-backed rows after dense checkpoint | 64 | 5 |
| Separate base projection overrides after dense checkpoint | 0 | 55 |
| Local posting-backed rows at final checkpoint | 62 | 3 |
| Separate base projection overrides at final checkpoint | 0 | 27 |

93 base reuse, 31 local reuse and 39 rebuild calls (plus four explicit deletes). This synthetic trace intentionally stresses same-cell changes and returns to base; not a measured memory or latency gain. Base overrides still retain rows; 64→5 is a count of rows with local posting lists, not a count of all retained row objects or allocated bytes.

**Important regression guard / handoff:** do not integrate this subclass as-is. Its candidate lookup calls rowFor on every unshadowed base member, allocating a temporary object for untouched base rows where the current implementation compares raw numeric seed fields directly. Preserve the original allocation-free seed path when no override exists; only use the override's current bounds/kind when present. Measure the extra map probe on *every* visited base posting, not just rows touched by edits. Keep mandatory cache invalidation independent of membership, checked requested identity at projection staging, immutable shared base and exact sorted current/retained results. The real 100k road trace's fraction of same-cell moves remains unknown; no fixture bytes in this run's logs and no local repository network access. Count that fraction on the next serial-owned real replay before paying for a new proof. If uncommon, reject. If common, compare projection-only, equal-current projection skip, local-only same-cell update and base override strategy with A/A, sparse and broad queries, 4/8 workers, sampled RSS/PSS separately from postings, and no extra CI until the writer gate is settled. Also test invalid/forged identities at the checked staging boundary, inactive/absent IDs, overflow-to-regular transitions, inclusive boundaries, exact-base restore, no-cache and cache-pressure read costs. This focused replay does not establish retained historical root correctness or browser behavior for the new candidate.

Main rechecked 84ad23a76ee197f45cbc7316017f28b5bbe93d6c; #99/#100 still draft, exact-head CI/docs successful and independent approval/publication holds unchanged. #96 untouched. All nine workflow triggers rechecked at query branch head, no match for this Markdown-only update. No production changes, new PR, CI, merge, deployment, or publication.


## Adaptive admission for rare full-extent predicates — Dec 2 SGT

Refinement to the earlier broad-query routing recommendation: **indexed no-insert is not the best default for every low-cardinality full-extent query**. Reanalyzed the completed [dense cache run 46439109219](https://github.com/natanelia/zerocopy/actions/runs/46439109219), head `03942b53689428e2746184446d56454c4bb93ed8`, both jobs green (Chromium 141919007722 and Firefox 141919006840). This is not another benchmark or a new candidate: 32 unique measured trials, four balanced rounds per engine and arm, all verified, 88 commands per trial, eight readers, 100k public road centerlines. The serial aggregate analysis already established that indiscriminate broad cache admission hurts the common kinds. New attribution by predicate cardinality shows the opposite behavior for the rare kinds. Use existing columnar cached, no-insert and cached A/A arms; no comparison to JSON or changed storage layout in this slice.

At repeat full extent (step 86), average scanMs of the two readers with each same kind (w and w+4), then report median of four trial averages and median of round-matched ratios (no-insert / cached). Do not treat readers as independent trials. Counts below are per reader, deterministic for each cohort in the logged trace.

| Matching roads | Cached hit count | No-insert hit count | Chromium cached → no-insert scan ms (paired ratio) | Firefox cached → no-insert scan ms (paired ratio) |
| ---: | ---: | ---: | ---: | ---: |
| 91,907 | 13 | 2,788 | 724.73 → 499.78 (.675) | 2,118.76 → 585.31 (.276) |
| 7,362 | 0 | 742 | 114.32 → 95.71 (.842) | 233.88 → 98.59 (.431) |
| 229 | 229 | 71 | 10.08 → 16.07 (1.753) | 14.34 → 23.71 (1.664) |
| 502 | 502 | 9 | 14.86 → 31.03 (2.315) | 14.25 → 41.55 (2.717) |

For both rare groups no-insert loses all four rounds in both browsers; cached A/A ratios for 229/502 are .849/.945 in Chromium and .963/1.287 in Firefox. First full extent (step 84) cached vs no-insert rare-group misses are identical (158 and 493 respectively), but cached retains the newly loaded rows; occupancy goes 71→229 and 36→529, well below 4,096 capacity. Common groups instead reach 4,096 immediately, and their repeat full query hits are near zero. The eight-reader wall-clock result is dominated by the common kind and the above service improvements do not imply a faster whole command. Four rounds do not establish a p95 or a portable threshold. The cache stores validated full rows, not just row IDs; entry counts are not bytes or resident memory.

Additional coverage reconciliation: all 72 measured trials in the later matched architecture run [46468569094](https://github.com/natanelia/zerocopy/actions/runs/46468569094) at `6ac445d1cd04b77f54dfcbd88800e2ca1417fc6f` have identical viewport cache counters across arms and engines (76 viewport steps per trial, 710 loads and 4,706 hits total across eight readers, 86.9% hits); wide step 72 has 6,606 loads and 538 hits; max cache occupancy anywhere in the trace is 2,794 (68.2% of capacity). The two full extent scans in the no-insert JSON arm each return 200k tuples across readers but do not admit misses. Block/direct scan arms bypass this cache for full extent. Thus the later convergence matrix does not exercise capacity eviction, while the earlier dense cached run does. Neither tests byte-budgeted admission or long-lived realistic churn; this resolves which existing evidence to use without rerunning either matrix.

**Handoff:** preserve narrow indexed caching and existing dense block/no-insert paths. On the next coordinated adaptive routing gate, add a capacity-aware cached indexed arm for rare predicates. The existing candidates(q) returns a concrete ID array for indexed queries, so use its length and current occupancy as a conservative admission budget (or count actual absent candidates if worth the probe); no extra geometry scan or oracle knowledge needed. For example admit if all candidate misses fit free entries, otherwise bypass admissions; this is an untested policy, not a threshold recommendation. Separate dispatch cost from actual cache admission. Count occupied entries, admissions, evictions, invalidations and hit/miss bytes or sampled RSS/PSS where available; test changing kind, mixed predicates, large variable-length rows, repeated and non-repeated queries, undo/deletion and retained roots. Check that cheap estimates cannot cause an incorrect query or skip validation, preserve existing read/cache lifetime contract. Compare fixed block, fixed indexed no-insert, cached indexed and adaptive, with A/A and realistic one/four/eight-reader mixed cardinalities. Prioritize the serial writer integration and pending browser harness work; do not rerun historical CI or start a competing kernel.

Reproduce by parsing job logs after timestamp delimiter "Z ", retaining complete JSON trial records with round>=0, matching the exact arm suffixes -dense-cached, -dense-noinsert and -dense-cached-control; assert unique round/arm, verified=true, and eight readers. For each event step 84/86 and k=0..3 average readers[k] and readers[k+4]; collect queryProfile.visible, loaded, hits, queryProfile.cacheBefore and cacheSize; pair per-round scanMs averages. For the architecture run use jobs 142023879752/142023880143; sum loaded/hits over queryClass=="viewport", then inspect wide and full-extent separately; max cacheSize over all events/readers. Source: [cache limit](https://github.com/natanelia/zerocopy/blob/03942b53689428e2746184446d56454c4bb93ed8/proofs/persistent-columnar-table-20261127/shared-viewport-grid.mjs), [worker strategy](https://github.com/natanelia/zerocopy/blob/6ac445d1cd04b77f54dfcbd88800e2ca1417fc6f/proofs/persistent-columnar-table-20261127/grid-scale-worker.mjs). No new runtime tests, timings, production code or CI. Live main `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`, active PRs and recent comments checked, #99/#100 exact-head CI and docs successful but existing holds remain; #96 untouched. Latest serial captured-row run 46792370855 completed successfully and is already covered in preceding note. All nine workflow triggers checked on this query branch; this Markdown-only path matches none. No PR, merge, publication or deployment.

## Real-road geometry-window locality attribution — Dec 2 SGT

Consumed the pinned public road input artifact [15339676928](https://github.com/natanelia/zerocopy/actions/runs/46334916503/artifacts/15339676928), source artifact run 46334916503. Verified `roads-100000.json` SHA-256 `f4ea04346be80ced7957d982ee7d891c0b18284a670bfc269aa9c8feb22654c7` and `roads-10000.json` SHA-256 `ef339f140a9c8d3a3d6dc23e0a3b3856b6a78d2a3c78ff01e089899c85d90a24`. The 1k case is the first 1,000 rows of the pinned 10k file (prefix digest `8f0506d5fc9f80c7874f39cf558741ea4e0384c844373bd74ea254977f4da2ad`), not an independently acquired sample.

Added reproducible analysis-only script `window-copy-attribution.mjs`. Run from a checkout with the artifact extracted to `road-input/`:

```sh
node proofs/persistent-columnar-table-20261127/window-copy-attribution.mjs road-input/roads-100000.json
node proofs/persistent-columnar-table-20261127/window-copy-attribution.mjs road-input/roads-10000.json
node proofs/persistent-columnar-table-20261127/window-copy-attribution.mjs road-input/roads-10000.json 1000
```

The script mirrors the current `compileNumericBlockReader.arrayAt` window algorithm in slot order: copy a fixed window when a candidate range falls outside it, or copy an oversized row individually. This is exact logical copy-volume attribution for one full-extent query per kind, not an execution of WASM/SharedList, not physical DRAM traffic, and not a latency or resident-memory measurement.

At 100k rows the packed geometry has 2,356,860 Float64 values (17.981 MiB) and the largest row has 5,880 values. The current 8,192-value window compared with selected smaller windows:

| Kind | Matching rows | 8,192 window: copies / values / MiB | Smaller window: copies / values / MiB | Logical values avoided |
|---:|---:|---:|---:|---:|
| 0 | 229 | 90 / 737,280 / 5.625 | 256: 188 / 110,902 / 0.846 | 84.96% |
| 1 | 502 | 144 / 1,179,648 / 9.000 | 256: 349 / 119,270 / 0.910 | 89.89% |
| 3 | 7,362 | 273 / 2,235,410 / 17.055 | 1,024: 1,617 / 1,656,854 / 12.641 | 25.88% |
| 2 | 91,907 | 288 / 2,356,906 / 17.982 | 8,192: unchanged | 0% |

The smaller windows increase copy calls: 2.09x for kind 0, 2.42x for kind 1 and 5.92x for kind 3. At 100k, 256-value windows also take the oversized-row path for 94 kind-0 rows, 55 kind-1 rows and 22 kind-3 rows. The 1,024-value kind-3 window still has six oversized rows. These allocations and extra calls may erase the byte-copy benefit; they must be measured, not assumed away.

The 10k fixture shows the same selective opportunity for kinds 0/1 (78.58%/93.62% fewer logical values with a 256 window) and kind 3 (24.97% fewer with 1,024), while the common kind 2 remains best at 8,192. The 1k prefix is a useful counterexample: kind 2 has 709 matches but only two 8,192 windows; a 256 window copies 2.3% more values and makes 30x as many calls. Kind 3 has only 289 matches; 256 reduces values 15.77% but makes 24x as many calls. A fixed threshold on result count alone is therefore not a safe adaptive policy.

**Actionable hypothesis:** for broad full-extent validation, choose geometry coalescing from observed offset locality (or a conservative query-local estimate), not geographic area or result count alone. Keep sparse viewport queries on the indexed path. The next bounded read proof, after the serial writer gate and active worker compatibility gate clear, should sweep 256/512/1,024/2,048/4,096/8,192 windows against the unchanged 8,192 baseline, with A/A, exact output tuples, 1k/10k/100k real roads, four/eight actual readers, and matched JSON `valuesView`, native Map, numeric-list and columnar direct-scan controls. Record cold attach, first useful answer, median/p95 service and wall time, copy calls/values, scratch allocation, and sampled PSS separately. Do not promote a policy from this static analysis.

## Cross-lane fixed-arrival query responsiveness — Dec 2 SGT

Consumed completed [run 46812829775](https://github.com/natanelia/zerocopy/actions/runs/46812829775), exact proof head `d8be506b3ab7e40df683bf24b7f1b7e4822e7d21`, using [Firefox artifact 15574103016](https://github.com/natanelia/zerocopy/actions/runs/46812829775/artifacts/15574103016) and [Chromium artifact 15574510746](https://github.com/natanelia/zerocopy/actions/runs/46812829775/artifacts/15574510746). Both eight-reader browser jobs passed on the pinned 100k real-road fixture. Each engine had six balanced rounds per arm, 12 bursts of nine requests at an 8ms planned cadence, and an edit at request four. All 624 retained-snapshot checks per arm and engine reported verified.

For the deliberately obsolete broad-query burst, median first useful answer was:

| Engine | Drain | Cancel | Drain A/A |
|---|---:|---:|---:|
| Firefox | 353.26 ms | 22.60 ms | 342.77 ms |
| Chromium | 327.46 ms | 19.35 ms | 330.08 ms |

The newest request itself completed in 289.56/1.19/277.34 ms on Firefox and 262.76/1.35/263.91 ms on Chromium (drain/cancel/A/A). Cancellation acknowledgement medians were 1.98 ms and 1.71 ms; 179 Firefox and 185 Chromium obsolete queries were cancelled, with no partial results. Sparse-only controls had roughly 0.9–1.2 ms newest-query service and no cancellations. Useful dense work was not accelerated: newest useful-dense medians remained 276–367 ms across arms.

This is an application-level stale-query cancellation result, not a storage-kernel speedup or a rendering/GPU measurement. It shows that obsolete work can dominate time to the next actionable result, while a genuinely useful dense query remains expensive. The worker lane owns cancellation integration and the pending WebKit compatibility run [46821841973](https://github.com/natanelia/zerocopy/actions/runs/46821841973); do not duplicate its browser qualification.

Live main was rechecked at `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`. #99 and #100 exact-head CI/Docs remain green, but their independent proof/publication holds remain; #101's tooling CI failure is unrelated. #96 remains untouched. This update changes only the query proof note and analysis script; the existing workflow triggers only on its own YAML path, so no CI was launched.
## Newer serial layout evidence and WebKit gate correction — Dec 2 SGT

Rechecked the serial proof branch after the previous note: `proof/columnar-packed-schema-20261201` advanced to `d718af697a73b32e698c490d94aa5e706872b329`. Its grouped fixed-width screen first failed at `51f8a63` because `Arena` is not exported from `dist/shared.js`; the owner corrected construction to use the public `SharedList` default arena and reran successfully at [46824075125](https://github.com/natanelia/zerocopy/actions/runs/46824075125), with six paired rounds in both Node 22 and Bun 1.4.2.

This is a synthetic four-number fixed-width list layout, not the road schema or a worker/browser application. At 100k rows, grouped storage reduced final arena-used bytes from 8,859,264 to 7,094,720 (19.9%), and build median from 5.58 to 2.53 ms in Node and 5.26 to 2.26 ms in Bun. The read tradeoff is material:

| 100k warm query | Node grouped / split | Bun grouped / split | Paired evidence |
|---|---:|---:|---|
| One-field scan | 2.02x slower | 2.44x slower | 0/6 wins in both runtimes |
| Four-field scan | 0.80x | 0.91x by pooled medians | Node 6/6 wins (paired 0.797x); Bun only 2/6 wins (paired 1.43x) |
| 2,048 point reads | 0.46x by pooled medians | 0.60x | Bun 5/6 wins (paired 0.577x, A/A 0.963x); Node A/A itself was noisy at 0.504x |

The same single-field scan penalty appears at 1k and 10k. The grouped layout can suit point-heavy access, but it is not a general read layout: it forces a one-field scan to copy all four interleaved values. Full-scan results diverge between Node and Bun, and the Node point-read A/A noise weakens that result. Keep this as a layout tradeoff, not a production recommendation; the serial owner owns the experiment.

The WebKit compatibility run [46821841973](https://github.com/natanelia/zerocopy/actions/runs/46821841973) has now completed **red**, but the artifact and job log identify a harness assertion mismatch rather than a demonstrated browser storage failure. Build, WebKit install and 41 deterministic queue/cancellation tests passed. The replay produced six measured runs (two rounds each for drain/cancel/A/A), all with `verified: true`; the final assertion at `viewport-webkit-compat-browser.mjs:212` incorrectly expects 18 runs even though `rounds=2`, the loop has three arms, and the warmup is excluded from `report.runs`. Actual measured count is 6. The worker lane should change the assertion to `rounds * 3` or increase the measured rounds to six, then rerun before calling the compatibility gate green. No edits were made to its branch.

WebKit's two-round compatibility artifact still provides a useful but non-promotable cancellation signal: obsolete-dense first-use median was 322.10 ms drain, 12.35 ms cancel, 306.32 ms A/A; newest request was 257.56, 2.05, 242.87 ms respectively. The cancel arm cancelled 61 obsolete queries with 1,748 block visits and a 0.98 ms median acknowledgement. Sparse-only newest service stayed below 1.2 ms; useful-dense newest service was 335–383 ms, so useful dense work was not made faster. Two rounds are compatibility evidence only, not a performance claim.

Coordination decision: do not launch the geometry-window sweep yet. The serial layout experiment has just completed and the WebKit compatibility gate needs its owner-side assertion fix/rerun. The static geometry-window attribution remains a hypothesis only; no read-kernel latency or memory win has been measured. No CI was launched by this query lane.