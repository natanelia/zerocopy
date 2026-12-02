# Eight-reader sparse-tail isolation (proof only)

Pinned predecessor 1e71e9bbfd117f05a39122849ddbbe677dd10c22, whose four-reader mixed screen 46593612949 found strong cancellation gains for obsolete dense queries but sparse final-group p95 regressions. The previous sparse bursts all followed dense work, so attribution was confounded. Main checked at 84ad23a76ee197f45cbc7316017f28b5bbe93d6c. No production code changes, no new kernel or competing PR. Existing schema recovery and bounded validation runs are not repeated.

Use 100k identical real TIGER/Line roads, 8 actual readers, Chromium and Firefox, four arms (drain, drain A/A, poll-only, cancel) in 8 balanced independent browser trials each, plus excluded warmups. The first 8 sparse bursts of each fresh pool have no prior dense query. The later 4 obsolete-dense/post-dense-sparse pairs expose polling and cancellation behavior. Compare early sparse controls separately from post-dense results; phase order and different preceding work are explicit confounds, not a randomized causal estimate of dense history. This is a bounded isolation experiment, NOT continuous traffic, useful-dense qualification or a physical rendering benchmark. Bursts retain the same absolute 8 ms planned deadlines, owner edit and full drain/oracle checks as the predecessor. Verify each final group and all completed remote tuples, every retained root, publication identity, final index and pending count. Per-lane enqueue-to-send delay, round-trip and worker service are linked to exact final ordinals, including superseded execution; round-trip minus service includes browser scheduling, message transfer and clock resolution and is not a pure IPC measurement. Report negative values without clipping. Sampled whole-process PSS includes oracle/diagnostics and is not an exact peak. Per arm/engine 64 isolated and 32 post-dense sparse bursts are clustered within 8 trials: report trial medians and p95 descriptively, paired ratios, A/A drift and tail counts; do not treat the bursts as independent.

Decision gate: if sparse-only cancel and drain differ in the absence of any cancellation tokens, do not attribute that to polling. Compare drain vs poll for actual dense work and compare post-dense sparse distributions separately. Keep cancellation experimental until continuous mixed arrival and regression gates pass. Actual syntax, WASM and browser validation pending the isolated read-only public-hosted workflow; no performance claim. No secrets, release, preview or deployment.


## Verification overhead follow-up (Dec 1)

Replayed raw complete measured trial records from run 46620299542, Chromium job 142547967167 and Firefox job 142547966722 (including Firefox's incomplete matched round for work-count attribution only). Group noncancelled remoteLanes within each burst by (ordinal, revision, lane % 4). Source at cfebf32618cf376ebc32c259c052a2c6380cde72 constructs the same anchor and bounds per ordinal, with kind (anchor.kind + lane) % 4, so these groups are equal actual queries within each revision. Chromium: 11,673 completed replies, 5,998 distinct oracle scans; Firefox: 6,662 completed replies, 3,407 distinct scans. Total 18,335 replies, 9,405 distinct full scans, 8,930 redundant full scans (48.70% of scans); 128 cancelled replies excluded. At 100,000 rows this removes 893 million reference predicate evaluations for the same recorded request mix. Counts derived from actual partial run logs; not a measured time or memory improvement. Each reply must still be compared independently.

This proof-only revision groups by actual query JSON and revision, checks finite numeric and boolean inputs, scans the independent reference Map once per group using a scalar loop, sorts and compares every complete reply, and holds one expected result at a time. Cancellation, publication/sequence, all retained roots, final index, pending and newest group checks unchanged. Explicitly report oracleWallMs (includes cancellation checks/grouping/comparisons), oracleQueries, oracleReplies and retainedVerificationMs outside timed burst boundaries. The verification change may alter GC and idle intervals between bursts; do not pool timing samples with the old harness as matched trials.

Local Node 22.16.0 syntax check of viewport-oracle.mjs and four focused tests passed using copied exact fixture predicate/validation functions (not a full repository checkout). Tests exercise equivalent old filter/map/sort output, changed revision, filter differences, reordered IDs, corrupted duplicate reply, cancellation, nonfinite and unknown revision, and empty cases. Reproduce in checkout with node --test proofs/persistent-columnar-table-20261127/viewport-oracle.test.mjs. Full runner/browser execution, actual runtime savings, and overall CI remain unverified. Git checkout unavailable in local runtime (DNS); no new CI triggered: workflow watches its own YAML only. Next gate: run the focused tests in checkout, then one bounded position-balanced group per engine with these separate phase timings and full checks; only expand if the cost is known. Do not rerun the previous timed-out workflow unchanged or infer clearance. No production or PR changes.


## Local real-road oracle replay (Dec 1)

Recovered the original [road fixture artifact](https://github.com/natanelia/zerocopy/actions/runs/46334916503/artifacts/15339676928) locally; roads-100000.json SHA-256 f4ea04346be80ced7957d982ee7d891c0b18284a670bfc269aa9c8feb22654c7 matches the CI input. Exact Git blob hashes verified for lane-fixture.mjs (b2a7c83e26cccb0a514d4dd81717083a85d0ae62), viewport-oracle.mjs (528965b6e3d8a1d0d18ab37a167f4f9c151baed6), and viewport-oracle.test.mjs (6d7bdaaa880fdd978805dfe0647748a65854b089); node --test viewport-oracle.test.mjs passed all four tests. No full checkout (GitHub DNS unavailable), browser or WASM execution.

The local replay uses exact completed-request masks for drain and cancel arms, Chromium round 0 from [job 142547967167](https://github.com/natanelia/zerocopy/actions/runs/46620299542/job/142547967167). Verified all logged revisions match the reconstruction; 933 drain replies / 481 distinct queries and 1085 cancel replies / 553 distinct queries, excluding 32 cancelled replies. Reconstruct edits, actual query bounds and metadata filters, then generate independent cloned reply arrays from the old reference outside the measured region. These are **reconstructed reference replies**, not real remote output replay; no runtime correctness or production speedup inferred. Both variants check all replies, same exact records, identical expected semantics. Alternating paired order, one excluded first pair per burst, four measured pairs per burst, 128 measured pairs total, 160 including warmups. Timings include oracle creation and equality checks but exclude setup, reply generation, cancellation bookkeeping and retained-root verification. Node 22.16.0, Linux x64 Xeon Platinum 8573C, cgroup quota four CPUs. No forced GC or process memory measurement. Repetitions within bursts and arms are clustered, not independent browser trials.

| Phase / arm | Old median / p95 ms | Grouped median / p95 ms | Median paired ratio | Wins |
|---|---:|---:|---:|---:|
| Drain isolated sparse | 181.21 / 243.95 | 58.12 / 78.17 | .318 | 32/32 |
| Drain post-dense sparse | 152.19 / 222.26 | 50.37 / 66.47 | .332 | 16/16 |
| Drain obsolete dense | 925.34 / 1620.78 | 881.83 / 1706.99 | 1.037 | 7/16 |
| Cancel isolated sparse | 152.22 / 276.40 | 59.27 / 131.55 | .449 | 32/32 |
| Cancel post-dense sparse | 124.69 / 207.12 | 53.62 / 101.98 | .448 | 16/16 |
| Cancel obsolete dense (dense replies actually cancelled) | 112.36 / 164.75 | 54.97 / 83.75 | .479 | 16/16 |

Four drain summed per-burst repeat totals old/grouped ms: 6261.95/4538.81, 5419.02/4800.49, 5622.67/4160.76, 5468.23/4848.60. Cancel: 2239.27/1008.43, 2283.97/1015.64, 2359.89/1120.55, 2334.77/1082.39. These are sums of separately timed bursts, not continuous wall-clock times. Sparse checks improve substantially, but full dense output equality serialization remains expensive and noisy; drain dense p95 worsens. Next qualification: independently time reference generation versus reply serialization and compare reuse of the expected serialized result (still serialize and check each reply separately); keep exact correctness and all retained-root checks. Then do a bounded four-position balanced browser screen, with separate oracle/retained verification times; do not assume the old 35-minute run now fits. No CI initiated.

Reproduce: put the verified roads-100000.json in working directory, run node <path-to-proof>/viewport-oracle-replay.mjs. Companion script exact local blob f0093e4317d9358885a60768a54fe3ef86609f10. Raw per-burst trial timings to 0.001 ms in viewport-oracle-replay-20261201.json, first pair excluded, ordered [old,grouped]. This proof is separate from runtime and has no publication gate effect. Main unchanged; exact-head #99/#100 CI and docs green, existing gates remain; #101 normal CI failed, tooling lane owns it.


## Dense oracle serialized-reference reuse — Dec 1 SGT

Follow-up to the dense-tail caveat, not another runtime optimization. Main still 84ad23a76ee197f45cbc7316017f28b5bbe93d6c. Inspected live main, open PRs/recent discussion, proof branches and latest Actions. No pending overlapping job. Recovery CI [46578127834](https://github.com/natanelia/zerocopy/actions/runs/46578127834) exact head 0403bf7d4d69f007c640ed5fd9bd51df24a9482f is green; both logs contain all six passing scenarios (12 total, 4/8 readers, shared/copy/non-isolated). These are 1,024 real rows and deterministic failure barriers, NOT a large-road latency or memory measurement. Browser recovery tests failure during a query and one edited checkpoint; concurrent second owner edit during partial recovery was exercised in the separate Node proof, not the browser. Do not infer grouped historical backing has been qualified.

Locally reproduced the four drain dense bursts 8/10/12/14 from the prior replay using the same verified real-road artifact and request masks. Node 22.16.0, Linux x64 AMD EPYC 9V74, four CPU cgroup quota. The companion standalone script mirrors the grouped oracle logic with inline copies of fixture predicate/projection; candidate serializes the expected result once per query/revision group rather than again for every reply. Every independently cloned reconstructed reply is still serialized and compared in full, same equality semantics as the original JSON comparison. No change to what tuples are validated. Neither real browser replies nor WASM are being replayed. All setup, reconstruction, retained-root checks, and cancellation bookkeeping are outside measurement. Timings include reference scan/sort, equality, and grouping; phase timing instrumentation identical in both arms. Six alternating pairs per burst, one excluded warmup pair per burst, 24 measured pairs; 1,272 successful reply comparisons across both arms in measured pairs, 16 negative assertions (corrupted later duplicate and wrong revision, both arms). Each burst contains 200,000 dense result tuples across eight replies plus its sparse followups. Repeated measurements of four bursts are clustered and not independent browser samples.

| Phase | Grouped baseline median / p95 ms | Cached expected median / p95 ms | Median paired ratio | Wins |
|---|---:|---:|---:|---:|
| Whole verification | 366.028 / 499.519 | 277.552 / 305.880 | .771 | 24/24 |
| Reference scan + sort | 50.937 / 152.105 | 48.077 / 60.328 | .957 | 14/24 |
| Equality + serialization | 311.951 / 401.450 | 229.486 / 247.879 | .741 | 24/24 |

Nearest-rank p95 (n=24), descriptive only. No new resident memory measurement; cached string is retained only within a group. Difference in reference p95 may be allocation/GC noise, not a reference scan optimization. The cached equality path is promising: about 24% lower median total verification time in this local replay, but no production, actual browser or end-to-end runtime improvement claimed.

Reproduce with verified roads-100000.json in working directory: node --check <proof>/viewport-dense-oracle-replay.mjs; node <proof>/viewport-dense-oracle-replay.mjs. Exact locally executed script blob 1b3c11ca112064e66b8ef2435d3a4dc124814313; raw trial CSV is rounded to 0.001 ms (pair -1 is warmup). The previous exact grouped oracle file remains unmodified. Next integration step: in viewport-oracle.mjs, serialize the expected oracle once outside the inner reply loop, compare each JSON.stringify(reply.visible) with it using the same mismatch message, then run the existing focused tests and add explicit wrong-revision and late duplicate cases; only then conduct a bounded position-balanced browser screen, preserving all retained-root, cancellation and per-reply verification. No new CI initiated; all nine workflows on this branch inspected, proof push filters are YAML-only, and this change touches only standalone proof evidence. #99/#100 remain subject to independent gates; no production merge or publication.


## Integrate locally qualified oracle reuse — Dec 1 SGT

Integrated the previous measured expected-serialization reuse in the actual sparse-isolation verifier, not the timed worker runtime. One expected JSON string per revision/query group; still serialize and compare every reply, with identical equality semantics and mismatch error. No changes to runner scheduling, cancellation, retained-root checks, or production source. Added regression tests for stale-revision output, corrupted late duplicate metadata, row order and nested metadata. Node 22.16.0: baseline 4/4 and updated 6/6 tests passed; syntax checks passed for both updated modules. Local copies of the three baseline files match Git blobs b2a7c83e26cccb0a514d4dd81717083a85d0ae62 (fixture), 528965b6e3d8a1d0d18ab37a167f4f9c151baed6 (oracle), 6d7bdaaa880fdd978805dfe0647748a65854b089 (tests). Updated tested blob hashes: 5922a4375632dc0536e56a842043aa18623125c9 (oracle), 27693a73cfe4f8384ddb181738ffc89e683a206e (tests). Reproduce: node --check proofs/persistent-columnar-table-20261127/viewport-oracle.mjs; node --check proofs/persistent-columnar-table-20261127/viewport-oracle.test.mjs; node --test proofs/persistent-columnar-table-20261127/viewport-oracle.test.mjs. Local repository clone remains DNS-blocked; no full lint/typecheck/build/browser/WASM suite or fresh timings executed. Existing 24-pair replay is the performance evidence, not browser qualification. Before any expanded run, use a bounded position-balanced browser group per engine with retained checks and separate verification times. Do not rerun cancelled 46620299542 unchanged. All nine branch workflow triggers inspected, none match these proof-only files on this branch; no new CI. Main 84ad23a76ee197f45cbc7316017f28b5bbe93d6c; exact-head #99 and #100 CI/docs still green and independent gates unchanged; #101 CI failed and tooling lane owns it. No merges, deployment or publication.


## Hardened road worker round-trip attribution — Dec 1 SGT

Consumed serial maintainer's [hardened real-road run 46674523516](https://github.com/natanelia/zerocopy/actions/runs/46674523516), exact tested head 9a90a847d6a08f115c6185feacb82dee6e83de6b. All four jobs succeeded: 142738558264 (100k sparse), 142738558774 (10k sparse), 142738558845 (10k validation), 142738558925 (100k validation). Parsed 72 complete verified JSONL trials, six matched rounds per cell and arm, 864 reported full-root checks. Actual two Node shared-memory readers; independent full-output oracle. This analysis is separate from the read/mutation lanes' index-refresh and scalar-patch findings: focus on delivery/whole-command costs and next browser qualification.

For each event define measured worker critical service as max over readers of (attachMs + indexMs + scanMs + pointAndFullMs). Define residual as parent roundTripMs minus that maximum; worker phases terminate before postMessage, parent timing starts before both sends. Residual includes startup/scheduling, message cloning and delivery and other uninstrumented costs, not pure IPC or CPU time. Both workers can overlap. Sum over the three broad events per trial, then take medians across six trials. Do not subtract marginal medians to calculate a paired difference.

| 100k validation, median per trial | JSON | JSON A/A | Hardened |
|---|---:|---:|---:|
| Broad round trips (ms) | 2124.207 | 2120.096 | 493.583 |
| Broad critical service (ms) | 1920.029 | 1914.378 | 330.981 |
| Broad residual (ms) | 206.003 | 205.718 | 159.648 |
| Residual share (median of trial shares) | 9.7% | 9.7% | 32.4% |
| First worker round trip (ms) | 46.202 | 46.676 | 43.293 |
| Instrumented cold app subtotal (ms) | 785.929 | 799.329 | 861.349 |
| Sampled process RSS (MiB) | 594.840 | 593.387 | 652.584 |

Broad round trips improved in 6/6 pairs; median paired reduction 1627.796 ms, residual reduction 44.245 ms (6/6), critical service reduction 1589.172 ms (6/6). Cold first round trip improved 2.751 ms paired (6/6), but cold subtotal worsened 62.724 ms (0/6 wins). At 10k validation, residual share rises 6.6% to 12.4%, broad round trips 205.710 to 87.190 ms. In the independent 100k sparse-only replay, post-start sum for 12 sparse commands 50.537 -> 72.919 ms (A/A 50.168; 0/6 wins); nearest-rank per-trial p95 is the maximum and mostly reflects the bulk metadata step, not robust interaction tail: median 24.751 -> 47.936 ms. Sampled process RSS 406.365 -> 352.959 MiB (6/6 paired wins) in sparse-only, but 594.840 -> 652.584 MiB (0/6 wins) in validation. These are observed per-process RSS samples including independent oracle and retained reply effects, not exact peak, and not a universal memory regression or improvement. No browser or GPU results inferred.

**Handoff:** qualify delivery boundary next in a distinct, bounded browser screen after the existing cancelled eight-reader harness is recovered. The same broad result is a nested tuple array returned in both arms; storage service now accounts for less of the total. Instrument worker pre-send and parent receive separately, estimate actual result payload bytes and sender/receiver allocation, compare current full tuples against a packed transferable representation with equivalent complete result semantics, including strings, nullable fields and variable arrays. Count pack/unpack/materialization, transfer ownership and consumer-ready latency; don't compare count-only against full results, or call residual pure serialization. Keep broad and sparse controls, fixed arrivals and generation/revision guard, retained-root/negative checks; use sampled PSS with clear sampling intervals. This is a proposed distinct result-transport hypothesis, not an implemented speedup, and should not displace the bounded sparse harness run or duplicate existing output-lifetime/capture experiment (which was rejected for active-edit PSS/time). No new code or CI started. Reproducible calculation: parse verified JSON records in the four linked jobs, group by scenario/size/arm/round; for broad events sum roundTripMs and max reader phase sum, compute per-trial residual/share, then match by round before taking median differences. No timing claim from local execution; Git clone still DNS-blocked.

Main unchanged 84ad23a76ee197f45cbc7316017f28b5bbe93d6c; #99 and #100 exact-head CI/Docs rechecked green (45941945962/45941945916 and 45965538073/45965538048), separate gates intact. #101 exact-head CI 46454583542 failed, docs 46454583383 succeeded, tooling owner scope. Existing proof branches/notes and latest runs inspected; no pending duplicate worker CI. No production changes, PR, merge, release or publication.


## Consume existing packed result proof before proposing another — Dec 2 SGT

Correction to the previous transport handoff: the earlier central proof already implemented complete-tuple transferable numeric result delivery at 1747689349cc3d176948fd69b0c42acd842bc83f, [run 46457857919](https://github.com/natanelia/zerocopy/actions/runs/46457857919). Both browser jobs succeeded. Do not start a duplicate codec experiment. Independently parsed all 32 complete verified measured records (excluded 8 warmups) from jobs 141985646228 and 141985646754: four balanced rounds per engine/arm including separate A/A controls for both transports, 100k real roads, eight actual browser workers, 88 commands each, 768 reported retained-snapshot checks. This is the earlier private blockscan runtime, not the later hardened owner. Compare within engine and matching round.

| Median per trial, ms except PSS | Chromium clone / packed | Firefox clone / packed |
|---|---:|---:|
| First full extent (step 84) | 459.58 / 455.76 | 249.08 / 179.82 |
| Repeated full extent (86) | 316.31 / 350.71 | 235.37 / 167.56 |
| Sum of both full commands | 777.01 / 806.47 | 485.76 / 347.48 |
| All 88 commands | 1402.16 / 1408.41 | 816.59 / 680.54 |
| Active edit sampled PSS MiB | 556.47 / 588.65 | 867.14 / 882.87 |

Median paired packed/clone full-command sum ratio 1.045 Chromium (0/4 wins), .720 Firefox (4/4); clone A/A .987 / 1.016 and packed A/A 1.015 / .975. All-command ratios 1.014 (1/4) / .833 (4/4). Packed sum of per-command maximum reader decode time 109.53ms Chromium / 24.07ms Firefox, corresponding pack maxima 13.99 / 11.47ms. These maxima may be on different readers; neither sum is an isolated critical-path attribution. Each trial transfers 24.414 MiB numeric payload across both full commands and eight readers (not total wire bytes: strings/metadata still cloned). PSS includes all sampled processes and diagnostics, not exact peak. Four fresh rounds are too few for population p95. Reproduction: group verified log records by engine/arm/round; sum events whose queryClass is full-extent, max reader decodeMs and queryProfile.packMs per event, sum transferredNumericBytes across readers, then median trials and paired ratios.

**Decision:** no default packed result wire; Firefox benefit, Chromium repeat regression. For a future distinct transport gate, reuse this exact codec/control and qualify a consumer that actually operates on packed columns without rebuilding equivalent nested JS arrays, only if the application contract genuinely permits it. Include complete semantic checks and materialization control; do not infer the old results on the new hardened owner. First finish bounded sparse browser qualification; no duplicate CI.

Separately consumed [latest patch-intent run 46685976662](https://github.com/natanelia/zerocopy/actions/runs/46685976662), exact head aa395863696320b0be7ab86b1b5f184acd9a39ee, successful job 142779934182. 50 verified trials, 600 retained-root checks; two Node shared readers, 100k real roads. For bulk step 11, medians full-row schema / patch schema: owner write 32.811 / 9.565ms; complete command 70.114 / 43.530ms; max reader index time 34.748 / 32.640ms; round trip 37.192 / 33.990ms. The median of per-trial max-index/total fractions rises from 49.1% to 73.9%. Median paired complete-command ratio .636 (10/10 wins). Against equivalent JSON patch intent, complete bulk command 53.049 -> 43.530ms (10/10), but cold+all 12 subsequent commands 1217.554 -> 1307.779ms (0/10 wins, paired median ratio 1.069). This subtotal excludes oracle and fixture parsing; cold already includes first result. No extrapolation to broad-query or eight-worker browser cases. Query lane already owns the non-spatial invalidation hypothesis; prioritize that integration ahead of another writer kernel or result-transport rerun. Computation: parse verified JSONL, step 11 totalMs, max readers.indexMs, ratio per trial, sum events.slice(1).totalMs plus coldMs, match rounds. No fresh execution, no production changes.

Live main 84ad23a76ee197f45cbc7316017f28b5bbe93d6c; #99/#100 exact-head normal CI and docs green, independent gates unchanged. #101 CI failure is tooling scope. Sparse eight-reader run 46620299542 remains cancelled, no final artifact; do not claim tail clearance. Inspected all nine workflows on this branch; none trigger on this Markdown-only update. No new CI, PR, merge, publication or deployment.


## Eight-reader partial-run latency attribution — Dec 2 SGT

Consume the existing cancelled [46620299542](https://github.com/natanelia/zerocopy/actions/runs/46620299542) instead of rerunning it. Source head cfebf32618cf376ebc32c259c052a2c6380cde72, real 100k road fixture, eight actual browser readers. Parsed complete JSON trial rows with verified=true, round>=0, all four distinct arms present per matched round. Chromium job 142547967167 rounds 0–2 (12 trials); Firefox job 142547966722 round 0 (4 trials); excluded warmups and incomplete Firefox round 1. Each row reports 136 verified snapshots (2,176 total). All final ordinals in these rows have eight noncancelled remote lanes. Jobs were cancelled, not green; this is an exploratory partial cohort, not completion of the planned 8-round gate. No new execution or CI.

Final useful group latency from dispatch (newestMs), pooled within engine/arm, median / nearest-rank p95 ms:

| Phase | Chromium drain / drain A/A / poll / cancel | Firefox drain / drain A/A / poll / cancel |
|---|---|---|
| Isolated sparse | .605/1.215 ; .757/6.540 ; .640/1.240 ; .732/2.275 | 1.90/2.88 ; 2.07/11.82 ; 2.13/5.40 ; 1.80/9.14 |
| Obsolete dense | 202.218/313.045 ; 203.568/348.765 ; 197.415/330.710 ; .645/2.975 | 372.51/403.82 ; 390.14/411.32 ; 375.76/396.12 ; 2.07/4.56 |
| Post-dense sparse | .677/1.235 ; .777/2.175 ; .778/4.205 ; .910/2.860 | 1.67/2.38 ; 1.68/12.14 ; 1.55/1.78 ; 1.49/10.62 |

Per arm Chromium n=24 isolated and 12 each other phase; Firefox n=8 and 4 respectively (one independent trial per arm; Firefox p95 is maximum). Bursts are clustered by trial, phase order confounded. Median paired trial-median cancel/drain ratios for isolated, obsolete, post-dense: Chromium 1.055/.003/1.133, Firefox .947/.006/.892. A/A ratios 1.295/1.014/1.243 and 1.089/1.047/1.006 respectively. No cancelled remote replies in either sparse phase; obsolete cancel had 96 Chromium and 32 Firefox. Poll alone is not a substitute for cancellation (obsolete paired .988 and 1.009).

Mechanism attribution: select the final ordinal 8 noncancelled lane with largest queueDelayMs + roundTripMs for EACH burst, then inspect that SAME lane's queue, service and nonServiceMs (round trip minus worker service). Median selected-lane queue delay in obsolete drain was 197.977 ms Chromium and 371.86 ms Firefox, versus .060/.410 in cancel; median selected-lane service was .415/.490 in drain. This is measured queue waiting, not a claim that scanning itself sped up. In isolated sparse, Chromium cancel's worst two bursts (2.955/2.275 ms) had selected lane service .040/.055 ms and nonservice 1.625/1.725 ms; identical drain A/A worst two (9.380/6.540 ms) had queue delay 8.410/6.270 ms. Firefox cancel worst isolated (9.14 ms) had 3.60 queue, .34 service, 5.18 nonservice; identical A/A worst (11.82 ms) had 1.32 queue, .08 service, 10.42 nonservice. Nonservice includes scheduling/transport/timer effects, not pure IPC; slowest-lane selection uses the measured components, not an assertion of complete causal critical path. No fresh PSS analysis here.

Decision: retain cooperative cancellation as an experimental scheduler policy for obsolete broad work only. The sparse tail is not established as a storage or atomic-polling regression; similar or worse outliers occur with identical drain code, no cancellation exercised in sparse phases, and paired median changes are within/below A/A drift in this small cohort. Do not infer absence of a regression either. The next bounded paired browser screen should keep final-lane queue/service/nonservice attribution, separate isolated and post-dense cohorts, record owner main-thread delivery lag, and preserve full oracle/retained-root checks with the already integrated verification reuse. Useful broad scans and uninterrupted mixed arrivals remain separate gates. Do not rerun the full cancelled job unchanged or use partial cohort to clear publication.

Reproduce from logs: split lines at first {"round":, JSON.parse, filter above; group by kind/arm/round, median over newestMs; p95 nearest rank ceil(.95*n); paired ratios take median of per-round median ratios. For attribution use b.remoteLanes.filter(l=>l.ordinal===8&&!l.cancelled), max by queueDelayMs+roundTripMs, report fields from that one row. Raw sources are the two linked job logs, not reconstructed output. Main still 84ad23a76ee197f45cbc7316017f28b5bbe93d6c; exact-head #99/#100 CI/docs green (45941945962/45941945916, 45965538073/45965538048), separate holds unchanged; #101 CI failed (46454583542), tooling lane scope. All nine workflow triggers checked; this evidence-only Markdown update does not trigger CI. No production, PR, merge, deployment or publication.


## Recovery result identity negative-control gap — Dec 2 SGT

Reviewed the existing successful Chromium/Firefox recovery proof [46578127834](https://github.com/natanelia/zerocopy/actions/runs/46578127834), exact head 0403bf7d4d69f007c640ed5fd9bd51df24a9482f. The browser runner (schema-worker-browser-recovery.mjs, blob 208169e7f5d4e1e6b42b86208026aaa088a8eb38) tests old token rejection, mixed completion, terminal failure, historical digests and a recovered checkpoint. Its local group commit predicate checks token identity, owner revision, lane count/order, applied status and wire revision. It does not bind the supplied reply group to the token's originating request or epoch. Wire revision resets to 0 after recovery, and different viewports can also have the same revision.

Executed an isolated JS predicate replay, copying the exact begin/commit functions from that pinned file (not a browser or WASM run). For both 4 and 8 readers, construct complete lane-ordered applied groups with answer {lane, revision:0, step:2, current:"original"}; install epoch A at confirmed=0, begin A twice, reject the first token, then submit the first group's replies under the second token. Both accepted the stale group and rejected a repeat (consumed token). Install epoch B at confirmed=1, begin B at wireRevision=0, reject the old token, then submit the old epoch's complete replies using B's current token. Both accepted; the subsequent fresh group with step:1 and current:"edited" was rejected because B's token was consumed. Exact reproduction: copy begin and commit from the pinned source, set epoch and confirmed before each begin; construct replies with Array.from({length:readers},(_,lane)=>({status:"applied",answer:{lane,revision:0,step,current}})); exercise the calls in the order above. All six expected observations held at each reader count (old token rejected, stale same-epoch group accepted, duplicate rejected, old epoch token rejected, stale cross-epoch group accepted, fresh group rejected after stale acceptance).

**Scope and decision:** this demonstrates a gap in the proof's group-commit predicate, not a demonstrated stale browser result or production defect. The underlying single-flight queue already checks step/revision against its request and each transport has a worker-specific lifetime; the browser runner binds its actual Promise.all calls lexically to their tokens and independently checks digests before commit. Existing successful scenarios remain valid within those assumptions. Do not claim the predicate alone proves cross-epoch or same-revision result provenance. Before promoting any group publication coordinator, bind the exact originating promise/group to its generation/epoch (or stamp and validate explicit request identity per lane); avoid a caller-supplied token plus independent reply array as the sole guard. Add negative controls for complete old group under a new token, mixed same-revision groups, wire revision reset, delayed old epoch, duplicate and missing lane; require rejection without consuming the current token, then accept the correct group exactly once. Keep independent full-root/digest checks. The browser recovery proof is deterministic 1,024-row correctness, not large-data latency. No new browser run or production change, no claim of performance gain.

Live main 84ad23a76ee197f45cbc7316017f28b5bbe93d6c, #99/#100 exact-head CI/docs still succeeded (45941945962/45941945916, 45965538073/45965538048), independent holds remain. #101 CI 46454583542 failed (tooling lane). Latest serial diagnostic 46710114917 succeeded; storage/query lanes own its mutation/index findings. All nine workflows on this branch inspected; this Markdown-only change does not match any push trigger. No new CI or publication.


## Closure-owned group qualification — Dec 2 SGT

Follow-up to the identity counterexample above. Main remains `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`; recovery branch still `0403bf7d4d69f007c640ed5fd9bd51df24a9482f` and no newer browser recovery job in latest 30 runs. The serial metadata index-intent Node run [46721119792](https://github.com/natanelia/zerocopy/actions/runs/46721119792) succeeded; browser qualification remains a distinct gate. Do not duplicate it. #99/#100 remain draft at prior exact heads and formal reviews remain empty; separate holds intact.

The candidate below removes the independent `commit(token,replies)` entry point entirely. Install the pool once per epoch; capture its immutable-by-replacement identity and private request token; await only the originating lane promises inside the request; apply synchronously only while both identities still match. This avoids caller-side recombination of old group results with a new token and old pool selection during a current request. It assumes trusted installed lane endpoints and their existing per-lane step/revision validation (see pinned `recovery-pinned-viewport-queue.mjs`), not a Byzantine or malicious worker protocol. It does not replace cancellation, queue draining, transport cleanup, or snapshot digest checking. Confirm only after every publication succeeds. The real coordinator should additionally enforce the confirmed wire revision at submission, bind viewport payload to the closure, and integrate existing terminal invalidation.

Executed this deterministic JS candidate and mock-promise test (no browser, actual worker, WASM, or performance measurement). Results: `[{"readers":4,"checks":14,"applied":3},{"readers":8,"checks":14,"applied":3}]`. 14 assertions per reader count, only three legitimate groups applied each, covering same-revision overlap, epoch/wire-reset, late invalidation, old epoch submit, duplicate lane, wrong revision, superseded/rejected lane, missing/duplicate pool, owner revision advance, and successful recovery. Duplicate resolution of the same promise cannot cause another commit. Source is reproducible as a Node .mjs file by replacing the final `return` with `console.log(await ...)` (or running the body through an async function):

```js
function coordinator(readers, apply) {
  let current, latest;
  return {
    install(epoch, revision, lanes) {
      if (!epoch || lanes.length !== readers || new Set(lanes).size !== readers)
        throw Error('invalid pool');
      current = {epoch, revision, lanes: lanes.slice()}; latest = undefined;
    },
    invalidate(epoch) {
      if (current?.epoch === epoch) { current = undefined; latest = undefined; }
    },
    confirm(epoch, revision) {
      if (!current || current.epoch !== epoch) throw Error('wrong epoch');
      current = {...current, revision}; latest = undefined;
    },
    async request(epoch, wireRevision) {
      const pool = current;
      if (!pool || pool.epoch !== epoch) return false;
      const token = {}; latest = token;
      const replies = await Promise.all(pool.lanes.map(lane =>
        lane.viewport({revision: wireRevision})));
      if (latest !== token || current !== pool ||
          !replies.every((r,i) => r?.status === 'applied' &&
            r.answer?.lane === i && r.answer.revision === wireRevision)) return false;
      latest = undefined;
      apply(replies);
      return true;
    }
  };
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes,no) => {resolve=yes; reject=no;});
  return {promise,resolve,reject};
}
function mockPool(readers) {
  const pending = Array.from({length:readers},()=>[]);
  return {
    lanes: pending.map(q=>({viewport:()=>q.shift().promise})),
    group(revision,value) {
      const d = pending.map(q=>{const x=deferred();q.push(x);return x;});
      const reply = (i,lane=i,rev=revision,status='applied') =>
        ({status,answer:{lane,revision:rev,value}});
      return {d,reply,complete(){d.forEach((x,i)=>x.resolve(reply(i)));}};
    }
  };
}
function eq(a,b,label) {
  if(JSON.stringify(a)!==JSON.stringify(b))throw Error(label+': '+JSON.stringify(a));
}
async function qualify(readers) {
  const applied=[], a={}, b={}, pa=mockPool(readers), pb=mockPool(readers);
  const c=coordinator(readers,r=>applied.push(r.map(x=>x.answer.value)));
  c.install(a,0,pa.lanes);
  let old=pa.group(0,'old'), fresh=pa.group(0,'fresh');
  let op=c.request(a,0), fp=c.request(a,0);
  old.complete(); eq(await op,false,'superseded complete group');
  fresh.complete(); fresh.complete(); eq(await fp,true,'latest complete group');
  old=pa.group(0,'old epoch'); op=c.request(a,0);
  c.invalidate(a); c.install(b,1,pb.lanes);
  fresh=pb.group(0,'recovered'); fp=c.request(b,0);
  old.complete(); eq(await op,false,'old epoch at reset wire revision');
  c.invalidate(a);
  fresh.complete(); eq(await fp,true,'recovered epoch survives late invalidation');
  eq(await c.request(a,0),false,'old epoch cannot submit');
  for(const kind of ['duplicate lane','wrong revision','superseded lane','rejected lane']) {
    const g=pb.group(0,kind), p=c.request(b,0);
    g.d.slice(1).forEach((x,i)=>x.resolve(g.reply(i+1)));
    if(kind==='rejected lane') {
      g.d[0].reject(Error('injected'));
      let rejected=false;try{await p;}catch(e){rejected=e.message==='injected';}
      eq(rejected,true,kind);
    }else {
      g.d[0].resolve(kind==='duplicate lane'?g.reply(0,1):
        kind==='wrong revision'?g.reply(0,0,1):g.reply(0,0,0,'superseded'));
      eq(await p,false,kind);
    }
  }
  for (const lanes of [[],Array(readers).fill(pb.lanes[0])]) {
    let rejected=false;
    try{c.install({},2,lanes);}catch(e){rejected=e.message==='invalid pool';}
    eq(rejected,true,'invalid pool');
  }
  old=pb.group(0,'stale after confirmation');op=c.request(b,0);
  c.confirm(b,2);old.complete();eq(await op,false,'owner revision advance');
  fresh=pb.group(1,'after confirmation');fp=c.request(b,1);
  fresh.complete();eq(await fp,true,'valid after failures');
  eq(applied,['fresh','recovered','after confirmation'].map(x=>Array(readers).fill(x)),
    'only valid groups applied exactly once');
  return {readers,checks:14,applied:applied.length};
}
console.log(await Promise.all([4,8].map(qualify)));
```

Decision: use this minimal closure pattern in the next existing recovery qualification, not a separate production API or a new benchmark. Add negative controls using real workers and preserve the independent historical/current digest verification before applying. No production readiness claim. Local git access remains blocked by DNS; full repo checks and browser requalification not executed. All nine workflow triggers at the pinned worker branch inspected: this Markdown-only edit matches none, and branch is not an open PR. No new CI, production, PR, merge, deployment or publication.


## Queued request ownership negative controls — Dec 2 SGT

The pinned queue in both the sparse branch and successful browser recovery branch has identical blob `36db36a07ae749b5c579ac3cac5931f4e64c9fb5` (viewport-queue.mjs / recovery-pinned-viewport-queue.mjs). It validates the input in submit(), but queues the caller's original object and shallow-spreads it only when pump() dispatches. A queued request can therefore change after validation. The closure-owned result guard from the prior note cannot by itself prevent this: the reply can correctly identify a different dispatched payload. This is a proof-adapter contract gap; existing callers construct trusted messages and no production bug is established.

Executed the exact fetched queue source as JS with deterministic mock transport, holding the first publication until all later submissions were queued. Four scenarios: mutate scalar query bounds and requested IDs, substitute a publication's wire reference and changed IDs, add forbidden hold/wire/changedIds to a previously pure viewport, and replace the validated revision. Each was run with 4 and 8 simulated readers under both FIFO and latest policies. In every lane the baseline dispatched the mutated values (even the formerly forbidden side-effect fields). The mock intentionally echoes the dispatched step and revision; this demonstrates what leaves the queue, NOT that a real reader accepts an invalid revision or applies an unauthorized mutation. Real receivers may reject and force recovery.

Candidate: capture the known small message envelope at submission, before validation, with a shallow query copy and copies of the numeric ID lists. Do not clone entire wire buffers or shared grids. It preserves the original wire object reference if the caller later replaces its property; does not protect mutation inside wire/grid descriptors or backing bytes. Those must be privately owned immutable descriptors, or explicitly captured with the correct transport ownership semantics. The candidate is specific to the trusted flat proof message shape, not a public arbitrary-object API.

| Simulated readers / policy | Baseline assertions | Candidate assertions |
|---|---:|---:|
| 4 FIFO | 32/64 | 64/64 |
| 4 latest | 32/64 | 64/64 |
| 8 FIFO | 64/128 | 128/128 |
| 8 latest | 64/128 | 128/128 |

Assertions check dispatch payload, status and fully drained queue. Total 192/384 baseline, 384/384 candidate. No timing, actual browser, WASM, storage or memory measurement. Exact repro: run the following in a Node .mjs file in the sparse proof directory; it dynamically loads the exact module and a source-patched candidate solely for this deterministic replay. The actual execution used the exact fetched source in a JS isolate; no full local checkout (GitHub DNS still unavailable).

```js
import {readFileSync} from 'node:fs';
import {createViewportQueue as baseline} from './viewport-queue.mjs';
const source=readFileSync(new URL('./viewport-queue.mjs',import.meta.url),'utf8');
const needle='    if(closed)return Promise.reject(closed);\n    if(message.verify';
if(!source.includes(needle))throw Error('patch mismatch');
const patched=source.replace(needle,
  '    if(closed)return Promise.reject(closed);\n'+
  '    message={...message,query:message.query==null?message.query:{...message.query},ids:message.ids?.slice(),changedIds:message.changedIds?.slice()};\n'+
  '    if(message.verify');
const {createViewportQueue:candidate}=await import('data:text/javascript;base64,'+
  Buffer.from(patched).toString('base64'));
async function test(create,policy,readers){
  let checks=0,passed=0; const failures={};
  const eq=(a,b,label)=>{
    checks++;
    if(JSON.stringify(a)===JSON.stringify(b))passed++;
    else failures[label]=(failures[label]??0)+1;
  };
  for(const scenario of ['query','publication','sideEffect','revision']){
    const pipes=Array.from({length:readers},()=>{
      const sent=[];let release;
      const queue=create({policy,terminate:()=>{},send:m=>{
        sent.push({revision:m.revision,wire:m.wire?.root,
          query:m.query?{...m.query}:null,ids:m.ids?.slice(),
          changedIds:m.changedIds?.slice(),hold:m.hold});
        const reply={step:m.step,revision:m.revision};
        if(m.step===0)return new Promise(r=>release=()=>r(reply));
        return Promise.resolve(reply);
      }});
      return {queue,sent,release:()=>release()};
    });
    const first=pipes.map(p=>p.queue.publish({revision:0,wire:{root:'initial'}}));
    const m=scenario==='publication'?
      {revision:1,wire:{root:'correct'},changedIds:[7],hold:true}:
      {revision:0,query:{left:1,right:2,kind:3},ids:[7],changedIds:[],hold:false};
    const pending=pipes.map(p=>scenario==='publication'?p.queue.publish(m):p.queue.viewport(m));
    if(scenario==='query'){m.query.left=99;m.ids[0]=99;}
    if(scenario==='publication'){m.wire={root:'wrong'};m.changedIds[0]=99;}
    if(scenario==='sideEffect'){m.changedIds.push(99);m.hold=true;m.wire={root:'wrong'};}
    if(scenario==='revision')m.revision=9;
    for(const p of pipes)p.release();
    await Promise.all(first);
    const replies=await Promise.all(pending);
    for(let i=0;i<readers;i++){
      const x=pipes[i].sent[1];
      eq(replies[i].status,scenario==='publication'?'published':'applied','status');
      if(scenario==='query'){eq(x.query.left,1,'query');eq(x.ids,[7],'ids');}
      if(scenario==='publication'){eq(x.wire,'correct','wire ref');eq(x.changedIds,[7],'publication changedIds');}
      if(scenario==='sideEffect'){
        eq(x.changedIds,[],'viewport changedIds');eq(x.hold,false,'viewport hold');eq(x.wire,undefined,'viewport wire');
      }
      if(scenario==='revision')eq(x.revision,0,'revision');
      eq(pipes[i].queue.pending,0,'drained');pipes[i].queue.close();
    }
  }
  return {policy,readers,checks,passed,failures};
}
for(const n of [4,8])for(const p of ['fifo','latest'])
  console.log({baseline:await test(baseline,p,n),candidate:await test(candidate,p,n)});
```

Handoff: when integrating the existing closure-owned group coordinator and metadata-only membership intent, capture the admitted command and bind exact generation/revision to it. The newest sequential road proof uses `changed` and `metadataOnly`, while this older queue validates `changedIds`; do not pass that new payload through unchanged without a typed/explicit adapter and rejection of publication fields on pure viewports. For metadata-only publications after a skipped geometry edit, require a contiguous base revision or rebuild/replay before applying intent; current serial proof explicitly requires step=revision+1. Include actual worker tests for mutable queued payload, skipped/incorrect base, copied/shared descriptors and prior retained roots in the existing browser gate, not another competing benchmark. Preserve no-copy semantics for the shared arena and do not add whole-wire structuredClone on the hot path without measuring it.

Consumed the serial bounded immutable delta-pages run 46642949159 (exact head 1d35f527177e7d008ef58dc0f549e34e680a4cf4); all four Node/Bun 10k/100k jobs succeeded and artifacts exist. Serial README already records rejection (all 24 paired command sums lost); no reason to repeat the architecture. Latest real-road metadata membership intent 46721119792 is green but only two Node readers, cache admission disabled and sequential publication; no inference for browser/coalesced delivery. Main 84ad23a76ee197f45cbc7316017f28b5bbe93d6c, #99/#100 exact-head CI/docs green (45941945962/45941945916, 45965538073/45965538048), separate holds intact; #101 exact-head CI failure 46454583542 remains tooling scope. No newer worker job or competing production PR. All nine branch workflow triggers inspected; Markdown-only change on non-PR proof branch triggers none. No new CI, code, merge or publication.


## Publication acknowledgement barrier — Dec 2 SGT

A distinct follow-up to request ownership and closure-bound reply provenance. The existing successful Chromium/Firefox recovery runner at `0403bf7d4d69f007c640ed5fd9bd51df24a9482f` sets `confirmed=ownerRevision` in install(), before any worker publication acknowledgement. Its begin(e,wireRevision) accepts a caller-selected wire revision; commit() checks that the replies match this selected revision, not that the revision is the acknowledged representation of the owner root. Its actual scripted execution awaits all publications and independently checks digests, so this is a limitation of the isolated guard, not evidence of a stale browser frame or production failure.

Executed the exact begin/commit source extracted from schema-worker-browser-recovery.mjs (blob 208169e7f5d4e1e6b42b86208026aaa088a8eb38) in JS with four/eight lanes: both accepted a group at wire revision 0 when confirmed owner revision was 1. This same counterexample models either a stale caller-selected wire revision or premature confirmation of a checkpoint; it is not two independent failure mechanisms. The mock groups are fabricated protocol tuples, not actual worker results.

Candidate barrier: maintain a private mapping of owner revision to acknowledged wire revision and root digest per pool. No viewport submission while publication is incomplete or after an owner advance. Only confirm after every originating publication promise returns the expected identity and digest. If owner advances while a publication is in flight, drain its acknowledgements and advance the transport sequence without making that obsolete owner root actionable. A fresh pool starts unconfirmed, with wire revision reset to zero. Any invalid publication acknowledgement invalidates that pool, not the replacement pool. Derive viewport revision internally, not from the caller. The existing terminal invalidation, queue ownership, root wire payload validation, history digests and cancellation must still be integrated; the candidate is a state-machine test, not a public API or complete pool lifecycle implementation.

Actual deterministic JS results: `{"baseline":[{"readers":4,"staleWireAccepted":true,"unconfirmedCheckpointAccepted":true},{"readers":8,"staleWireAccepted":true,"unconfirmedCheckpointAccepted":true}],"candidate":[{"readers":4,"checks":21,"applied":4},{"readers":8,"checks":21,"applied":4}]}`. All 42 candidate assertions passed. Four legitimate groups per reader count, covering initial/partial checkpoint, owner advance, partial update, overlapping publication, owner advancement during publication, contiguous wire progression, late old-pool acknowledgement, wrong digest, fresh checkpoint recovery and exact applied sequence. No browser, WASM, repository suite, latency or memory measurement.

Repro as standalone Node .mjs in a checkout of the pinned recovery branch (or supply the exact fetched browser source). This is the code executed, with the source read and console output substituted for connector retrieval:

```js
import {readFileSync} from 'node:fs';
const src=readFileSync('proofs/persistent-columnar-table-20261127/schema-worker-browser-recovery.mjs','utf8');
function baselineChecks(src, readers) {
  const code=src.slice(src.indexOf("  const begin="),src.indexOf("  function verify("));
  if(!code.includes("function commit")||!code.includes("ownerRevision:confirmed"))throw Error("source mismatch");
  const make=new Function("readers",`let epoch={},token,confirmed=1,commits=0;${code} return {epoch,begin,commit};`);
  const reply=(revision)=>Array.from({length:readers},(_,lane)=>({status:"applied",answer:{lane,revision}}));
  const a=make(readers),b=make(readers);
  return {readers,staleWireAccepted:a.commit(a.begin(a.epoch,0),reply(0)),unconfirmedCheckpointAccepted:b.commit(b.begin(b.epoch,0),reply(0))};
}
function coordinator(count, apply) {
  let pool;
  const install=(epoch,owner,lanes)=>{
    if(lanes.length!==count||new Set(lanes).size!==count)throw Error("invalid lanes");
    pool={epoch,owner,lanes:lanes.slice(),wire:-1,ready:null,pending:false,request:null};
  };
  function advance(epoch,owner){
    if(!pool||pool.epoch!==epoch||owner<=pool.owner)throw Error("invalid owner revision");
    pool.owner=owner;pool.ready=null;pool.request=null;
  }
  function valid(replies,status,wire,expected){
    return replies.length===count&&replies.every((r,i)=>r?.status===status&&r.answer?.lane===i&&r.answer.revision===wire&&r.answer.digest===expected);
  }
  async function publish(epoch,owner,digest) {
    const p=pool;
    if(!p||p.epoch!==epoch||p.owner!==owner||p.pending) return false;
    p.pending=true;p.ready=null;p.request=null;
    const wire=p.wire+1;
    try {
      const replies=await Promise.all(p.lanes.map(l=>l.publish({revision:wire,digest})));
      if(pool!==p)return false;
      if(!valid(replies,"published",wire,digest))throw Error("publication identity/digest");
      p.wire=wire;
      if(p.owner!==owner)return false;
      p.ready={owner,wire,digest};return true;
    }catch(e){if(pool===p)pool=undefined;throw e;}
    finally{p.pending=false;}
  }
  async function request(epoch) {
    const p=pool,r=p?.ready;
    if(!p||p.epoch!==epoch||!r||p.pending||r.owner!==p.owner)return false;
    const ticket={};p.request=ticket;
    const replies=await Promise.all(p.lanes.map(l=>l.viewport({revision:r.wire})));
    if(pool!==p||p.ready!==r||p.request!==ticket||!valid(replies,"applied",r.wire,r.digest))return false;
    p.request=null;apply(replies);return true;
  }
  return {install,advance,publish,request};
}
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}
function mocks(count){
  const pending=Array.from({length:count},()=>[]), queries=[];
  let wire=-1,digest;
  const lanes=pending.map((q,lane)=>({publish:m=>{const d=deferred();q.push({d,m});return d.promise;},
    viewport:m=>{queries.push({lane,wire:m.revision});return Promise.resolve({status:"applied",answer:{lane,revision:wire,digest}});}}));
  function ack(lane,override={}){const {d,m}=pending[lane].shift();d.resolve({status:"published",answer:{lane,revision:m.revision,digest:m.digest,...override}});}
  function all(w,d){wire=w;digest=d;for(let i=0;i<count;i++)if(pending[i].length)ack(i);}
  return {lanes,ack,all,queries};
}
async function qualify(count){
  const a={},b={},c={},m=mocks(count),n=mocks(count),z=mocks(count),applied=[];
  const g=coordinator(count,r=>applied.push(r[0].answer.digest));
  let checks=0;
  function eq(a,b,label){checks++;if(JSON.stringify(a)!==JSON.stringify(b))throw Error(label+": "+JSON.stringify(a));}
  g.install(a,0,m.lanes);
  eq(await g.request(a),false,"before checkpoint");
  let p=g.publish(a,0,"r0");
  m.ack(0);eq(await g.request(a),false,"partial checkpoint");
  eq(m.queries.length,0,"no query dispatch while partial");
  m.all(0,"r0");eq(await p,true,"all checkpoint acknowledgements");
  eq(await g.request(a),true,"first actionable result");
  g.advance(a,1);eq(await g.request(a),false,"owner advance invalidates old wire");
  p=g.publish(a,1,"r1");m.ack(0);
  eq(await g.request(a),false,"partial update");
  eq(await g.publish(a,1,"r1"),false,"overlapping publication rejected");
  g.advance(a,2);m.all(1,"r1");eq(await p,false,"owner advanced during publication");
  eq(await g.request(a),false,"superseded publication never confirmed");
  p=g.publish(a,2,"r2");m.all(2,"r2");eq(await p,true,"next contiguous wire accepted");
  eq(await g.request(a),true,"latest owner result");
  g.advance(a,3);p=g.publish(a,3,"r3");m.ack(0);
  g.install(b,3,n.lanes);m.all(3,"r3");eq(await p,false,"old pool late acknowledgement");
  eq(await g.request(b),false,"new epoch not confirmed by old pool");
  p=g.publish(b,3,"r3");n.all(0,"r3");eq(await p,true,"reset wire checkpoint");
  eq(await g.request(b),true,"new epoch result");
  g.advance(b,4);p=g.publish(b,4,"r4");n.ack(0,{digest:"wrong"});n.all(1,"r4");
  let failed=false;try{await p;}catch(e){failed=e.message==="publication identity/digest";}
  eq(failed,true,"bad acknowledgement invalidates pool");
  eq(await g.request(b),false,"failed pool cannot query");
  g.install(c,4,z.lanes);p=g.publish(c,4,"r4");z.all(0,"r4");eq(await p,true,"recover from invalid ack");
  eq(await g.request(c),true,"recovered result");
  eq(applied,["r0","r2","r3","r4"],"only confirmed owner roots");
  return {readers:count,checks,applied:applied.length};
}
console.log(JSON.stringify({baseline:[4,8].map(n=>baselineChecks(src,n)),candidate:await Promise.all([4,8].map(qualify))}));
```

Handoff: integrate this acknowledgement barrier with the earlier request-capture and closure-owned group qualification in the existing recovery branch. In actual browser tests use MessageChannel barriers to hold one publication, advance the owner again, check no obsolete group becomes actionable, then finish a contiguous publication or full checkpoint. Verify current and historical root digests independently in every worker; add appended IDs to the browser oracle (the existing browser proof deletes/edits only; Node proof already includes append). The candidate's conservative pause of all viewport submissions while unconfirmed is a correctness policy for latest-owner results; a separately labelled last-confirmed preview can be allowed if it is explicitly stale. Do not impose this barrier on unrelated readers or claim a latency improvement. Measure time to first *confirmed* answer, not first lane acknowledgement, and count any deferred/coalesced publications separately.

Coordination: live main 84ad23a76ee197f45cbc7316017f28b5bbe93d6c unchanged; latest serial Node road phase attribution 46745872680 succeeded, artifact 15541955796 exists; storage/read lanes already own its mutation and spatial index findings. Existing bounded pages proof rejected as recorded above; no duplicate experiment. Recovery browser run 46578127834 still exact-head green (two jobs); sparse 46620299542 remains cancelled. #99/#100 remain draft; exact-head CI/docs succeeded (45941945962/45941945916 and 45965538073/45965538048), existing independent gates unchanged. #101 remains tooling scope. Local git ls-remote failed DNS; no local full checkout. All nine workflows on this exact sparse branch inspected; none triggers on this Markdown-only update, branch is not an open PR. No new CI, production changes, merge or publication.


## Fail-fast invalid publication acknowledgement — Dec 2 SGT

Follow-up to the acknowledgement barrier immediately above, not a production failure or a new storage experiment. That model checks reply identities only *after* Promise.all resolves, so a definitively malformed acknowledgement from one lane waits for all other lanes, potentially until their transport timeout. A successful partial acknowledgement must still wait; a failed acknowledgement must not. Validate each response inside the originating promise, before joining the group. Existing epoch comparison in the catch must remain; a delayed failure from an old pool cannot invalidate a replacement. The transport integration must then close the failed originating pool and settle its outstanding jobs, preserving the earlier terminal cleanup contract. Promise.all alone does not cancel underlying work.

Executed the exact prior coordinator source from 3fc24e00b2d103219262043036938786c11f53a6, extracting it from this Markdown, and a one-expression candidate (below) in a JS isolate. For both four and eight readers, five distinct malformed responses (wrong status, lane, wire revision, digest, missing answer) were injected into lane zero while all other lanes remained unresolved. Baseline: 0/10 rejected before the other replies; candidate: 10/10. All ten eventually rejected in both arms after draining the other mock replies. 42 assertions per arm passed, covering non-actionability during partial/failed publication, correct full acknowledgement, and protection of a newly installed pool from old-pool failure. A bounded microtask drain was used to observe promise settlement, not a clock measurement. No browser or performance claim.

Reproducible standalone Node .mjs from the exact pinned Markdown (the preceding coordinator is the source under test):
```js
import {readFileSync} from 'node:fs';
const doc=readFileSync('proofs/persistent-columnar-table-20261127/WORKER-SPARSE-ISOLATION-20261201.md','utf8');
const start=doc.indexOf("function coordinator(count, apply) {");
const src=doc.slice(start,doc.indexOf("function deferred(){",start));
const before='const replies=await Promise.all(p.lanes.map(l=>l.publish({revision:wire,digest})));';
const after=`const replies=await Promise.all(p.lanes.map(async (l,i)=>{
        const r=await l.publish({revision:wire,digest});
        if(r?.status!=="published"||r.answer?.lane!==i||r.answer.revision!==wire||r.answer.digest!==digest)
          throw Error("publication identity/digest");
        return r;
      }));`;
if(src.split(before).length!==2)throw Error("source mismatch");
const baseline=new Function(src+";return coordinator;")(),candidate=new Function(src.replace(before,after)+";return coordinator;")();
async function test(make,count){
  let checks=0;function eq(a,b,label){checks++;if(a!==b)throw Error(label+": "+a+" != "+b);}
  function mock(){const pending=[];const lanes=Array.from({length:count},(_,lane)=>({publish:({revision,digest})=>new Promise((resolve,reject)=>pending.push({resolve,reject,lane,revision,digest})),viewport:({revision})=>Promise.resolve({status:"applied",answer:{lane,revision,digest:"ok"}})}));
    function ack(i,override={}){const p=pending[i];p.resolve({status:"published",answer:{lane:p.lane,revision:p.revision,digest:p.digest},...override});}
    return {lanes,pending,ack,all:()=>pending.forEach((_,i)=>ack(i))};}
  const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
  const defects=[p=>({status:"applied"}),p=>({answer:{lane:1,revision:p.revision,digest:p.digest}}),p=>({answer:{lane:0,revision:p.revision+1,digest:p.digest}}),p=>({answer:{lane:0,revision:p.revision,digest:"wrong"}}),p=>({answer:null})];
  let immediate=0,eventual=0;
  for(const fault of defects){
    const m=mock(),g=make(count,()=>{}),e={};g.install(e,0,m.lanes);
    let outcome="pending";const p=g.publish(e,0,"ok").then(v=>outcome=v,e=>outcome=e.message);
    m.ack(0,fault(m.pending[0]));await flush();
    if(outcome==="publication identity/digest")immediate++;
    eq(await g.request(e),false,"partial or invalid publication never actionable");
    for(let i=1;i<count;i++)m.ack(i);await p;
    eq(outcome,"publication identity/digest","invalid group rejected");eventual++;
    eq(await g.request(e),false,"invalidated pool");
  }
  const m=mock(),g=make(count,()=>{}),e={};g.install(e,0,m.lanes);
  let outcome="pending";const p=g.publish(e,0,"ok").then(v=>outcome=v,e=>outcome=e.message);
  m.ack(0);await flush();eq(outcome,"pending","valid partial publication must wait");
  eq(await g.request(e),false,"valid partial not actionable");
  m.all();await p;eq(outcome,true,"all valid acknowledgements");eq(await g.request(e),true,"valid group actionable");
  const a=mock(),b=mock(),h=make(count,()=>{}),old={},next={};h.install(old,0,a.lanes);
  const oldResult=h.publish(old,0,"ok").then(v=>v,e=>e.message);h.install(next,1,b.lanes);
  const newResult=h.publish(next,1,"ok");b.all();eq(await newResult,true,"replacement checkpoint");
  a.ack(0,{status:"wrong"});for(let i=1;i<count;i++)a.ack(i);
  await oldResult;eq(await h.request(next),true,"old failure cannot invalidate replacement");
  return {count,checks,immediate,eventual};
}
const result={baseline:[],candidate:[]};
for(const n of [4,8]){result.baseline.push(await test(baseline,n));result.candidate.push(await test(candidate,n));}
console.log(JSON.stringify(result));
```
Actual output: `{"baseline":[{"count":4,"checks":21,"immediate":0,"eventual":5},{"count":8,"checks":21,"immediate":0,"eventual":5}],"candidate":[{"count":4,"checks":21,"immediate":5,"eventual":5},{"count":8,"checks":21,"immediate":5,"eventual":5}]}`.

Browser integration acceptance: hold all but one publication response using MessageChannel, inject a wrong digest on the released lane, require rejection and exactly-once termination of every old worker before releasing the other gates; then establish a new checkpoint and compare both current and retained root digests. Keep the positive partial-ack control. Use the existing recovery gate rather than another job. Measure failure-to-recovery only with a real browser execution, not this microtask screen.

Rechecked existing browser recovery 46578127834 at 0403bf7d4d69f007c640ed5fd9bd51df24a9482f: both Chromium and Firefox job logs contain all six passing cases each (four/eight workers; isolated shared, isolated copied, non-isolated copied; 1,024 real roads); no new evidence for the later coordinator candidate. Sparse 46620299542 remains cancelled at paired workload step, no uploaded artifacts. Latest road phase run 46745872680 green; no overlapping storage experiment. Main 84ad23a76ee197f45cbc7316017f28b5bbe93d6c unchanged, #99/#100 gated drafts unchanged. Rechecked all nine workflow trigger definitions; Markdown-only change on this non-PR proof branch triggers none. No production files, CI dispatch, merge or publication.


## Cold grid seed and first confirmed answer — Dec 2 SGT

Consumed the serial maintainer's [spatial membership projection run 46766335803](https://github.com/natanelia/zerocopy/actions/runs/46766335803), exact tested head e2e38ad21399167b306b7467ded37da6934f6888, job 143067914318, [raw artifact 15548924489](https://github.com/natanelia/zerocopy/actions/runs/46766335803/artifacts/15548924489). All job steps succeeded (WASM/browser build, contract regressions and replay); independently parsed 50 verified JSONL trials, ten balanced fresh processes per arm, 600 reported full-root checks. Two actual Node shared workers, 100k real public roads, simulated sparse edits. This is startup/delivery attribution, not the other lanes' mutation or projection analysis.

| Phase (median ms) | Projected JSON | Projected hardened columnar |
|---|---:|---:|
| Owner build | 660.231 | 640.349 |
| Shared grid seed | 278.552 | 374.341 |
| Worker constructors + first round trip | 61.421 | 57.152 |
| First round trip less slowest measured worker service | 53.830 | 49.412 |
| Cold subtotal | 1000.702 | 1077.101 |
| Later command sum | 90.214 | 80.096 |
| In-loop oracle/retained-check time sum | 1518.770 | 1513.974 |

Pair by round before subtracting: columnar build median difference -21.587 ms (10/10 wins), shared grid seed +95.385 ms (10/10 losses, range +86.092 to +111.942), constructor+first round trip -4.036 ms (10/10 wins), cold subtotal +68.767 ms (10/10 losses), cold+later +57.987 ms (10/10 losses). Identical nonprojected hardened A/A grid-seed median paired ratio 1.012 and cold 1.008; this is an A/A for hardened nonprojected, not JSON. First-round residual definition: roundTripMs - max across readers of attachMs+indexMs+scanMs+pointAndFullMs. It includes worker module/runtime startup, scheduling and transport; not an isolated IPC or initialization measurement. The same grid construction expression packSharedGrid(packSpatialSeed(rows),256) and same input are used immediately after each format's build, before any worker is constructed. The seed penalty is an observed phase difference, not proof that columnar affects the grid algorithm; heap/GC/cache state after build could matter. Do not attribute it to WASM or copy overhead without evidence.

Actionable handoff: prioritize phase-separated grid construction and cold startup measurement over optimizing worker constructors alone. In the next coordinated browser gate, compare existing sequential ordering with early worker initialization concurrent with owner build/seed (without early snapshot attachment); use an explicit ready handshake separating worker construction, module/WASM ready, snapshot+grid attachment and first verified answer. Keep the same fixture and grid implementation symmetrically, measure actual wall time from before owner build through all required answers (not sum of overlapping phases), sampled process/PSS and failures/cleanup; include an A/A and both formats. Overlap may contend for CPU/memory, so there is no assumed gain. Separately instrument seed extraction and packing and collect GC diagnostics in a diagnostic arm only. Avoid a competing grid kernel or changing production lifecycle. Use existing bounded browser proof after recovery guards and sparse-tail oracle changes are integrated; no duplicate job.

Important workload limitation: source hardened-road.mjs awaits both replies, runs independent oracle and periodically full digest verification synchronously before issuing the next command. In-loop verification sum alone is ~1.5 s in each projected arm versus ~80–90 ms for later measured commands, excluding final retained/fork validation. This is deliberately sequential correctness qualification, not continuously changing traffic or end-to-end interactive p95. Preserve exact checking but use separately recorded fixed-arrival schedules and report actual lateness, pending work, and first confirmed answer for the browser gate. Do not extrapolate two-worker cold timing to eight workers. No renderer, browser runtime, or new performance measurements in this analysis.

Reproduce by parsing lines with verified JSON following the timestamp delimiter in job 143067914318; group by arm/round, sum events.slice(1).totalMs and all events.verifiedMs separately, compute coldMs+later per trial. Use spawnMs+events[0].roundTripMs and the residual definition above. Compute medians within each arm, then median of matched differences separately. All ten paired rounds present. Main 84ad23a76ee197f45cbc7316017f28b5bbe93d6c; #99/#100 exact-head CI/Docs green, draft publication/proof gates unchanged; #101 tooling scope; retired #96 untouched. Browser recovery exact head 0403bf7d4d69f007c640ed5fd9bd51df24a9482f remains green but does not cover later coordinator candidates. No competing run, no new CI, production changes, release or merge. All nine branch workflow triggers inspected; this Markdown-only update on a non-PR proof branch matches none.


## Reduce verification overhead without skipping any worker output — Dec 2 SGT

The eight-reader sparse qualification timed out in both engines (run [46620299542](https://github.com/natanelia/zerocopy/actions/runs/46620299542), original exact proof head cfebf32618cf376ebc32c259c052a2c6380cde72); do not rerun the same expensive harness. The original `viewport-sparse-isolation-browser.mjs` constructs a query for each lane with kind=(anchor.kind+w)%4; its bounds and other predicates are identical for that ordinal and revision, so lanes w and w+4 share an independent reference answer. It currently scans all 100k reference rows separately for every completed reply. Group only identical reference queries in each burst, compute the oracle once, and still compare every individual worker's entire ordered tuple result. This is harness work, not a production read optimization.

Reparsed raw job logs (not artifact ZIPs), all completed measured trials including Firefox's unmatched partial round for operation counts only:

| Engine | Completed measured trials | Noncancelled remote replies (current oracle scans) | Distinct burst/revision/ordinal/kind groups | Redundant scans |
| --- | ---: | ---: | ---: | ---: |
| Chromium (job 142547967167) | 12 | 11,673 | 5,998 | 5,675 |
| Firefox (job 142547966722) | 7 | 6,662 | 3,407 | 3,255 |
| Total | 19 | 18,335 | 9,405 | 8,930 (48.7%) |

All 18,335 full output comparisons remain mandatory. This would reduce full reference-row predicate visits from 1,833,500,000 to 940,500,000 for the completed cohort, assuming the pinned 100k rows per reference and existing query generator; it is a count derived from exact trace identity, NOT measured elapsed time, browser memory, or completed CI. No inference about p95 from incomplete cohorts. For reproduction parse each job's lines containing `Z {"round":`, retain round>=0 and verified===true, for each burst filter remoteLanes on !cancelled and count both rows and unique JSON.stringify([revision,ordinal,lane%4]); never pool across bursts. For productionizing the harness, group by all actual query fields as below rather than relying on lane arithmetic. This is valid only for the present finite, plain numeric/Boolean query shape, not a general cache for arbitrary queries. No result is shared with the tested worker.

Proof-only candidate (use the existing independent lane-fixture.mjs mixedMatches, validateMixed, equal). Keep all original cancellation status/token/receipt checks, block counters, reply revision checks, final group/index/retained digest checks, and timing code; collect only completed remote queries after those checks. Do not retain full oracle results for all groups. Compare all replies in a group before moving to the next to bound diagnostic memory. Keep exact old/current reference maps.

```js
function checkCompleted(queries, oldRevision, revision, oldRows, expected) {
  const groups = new Map();
  for (const {m, reply} of queries) {
    if (reply.revision !== m.revision) throw Error('remote revision');
    if (m.revision !== oldRevision && m.revision !== revision)
      throw Error('unknown revision');
    if (reply.cancelled) continue; // original cancellation assertions run separately
    const q = m.query;
    const key = JSON.stringify([m.revision, m.proofOrdinal, q.left, q.bottom,
      q.right, q.top, q.kind, q.reviewedOnly, q.minimumSpeed]);
    let group = groups.get(key);
    if (!group) {
      group = {m, replies: []};
      groups.set(key, group);
    }
    group.replies.push(reply);
  }
  let comparisons = 0;
  for (const {m, replies} of groups.values()) {
    const rows = m.revision === oldRevision ? oldRows : expected;
    const oracle = [];
    for (const r of rows.values())
      if (mixedMatches(r, m.query)) oracle.push(validateMixed(r));
    oracle.sort((a, b) => a[0] - b[0]);
    for (const reply of replies) {
      equal(reply.visible, oracle, 'all visible tuples');
      comparisons++;
    }
  }
  return {scans: groups.size, comparisons};
}
```

Executed an isolated deterministic JS component screen using the pinned fixture predicate, geometry validator and JSON equality semantics (no repo build or browser execution). Fixture: 1,024 synthetic records, IDs 0..1023; x=i%64, y=floor(i/64), xy=[x,y,x+1,y+1,x+1,y+1], kind=i%4, active=i%13!==0, roadName=i%5===0?null:'道路'+i, speedLimit=i%6===0?null:30+i%50, reviewed=i%3===0, connections=i%3===0?null:i%3===1?[]:[i+1]. Across 32 bursts b=0..31, copy reference map, modify id=b*7+5 first x by b+1, recompute bounds, roadName='changed', active=b%2===0; delete id=b*7+6 when b%5===0. For ordinal 0..8 and lane 0..7, revision=b for ordinal<3 else b+1; query left/right -100/200 for even ordinal else 10+b%12/20+b%12, bottom/top -100/200, kind=(ordinal+lane)%4, reviewedOnly=ordinal%3===0, minimumSpeed=ordinal%4===0?40:0. Cancel ordinal=0/lane=0 on even b. Build expected visible with original spread/filter/map/sort independently for each completed reply; invoke candidate above, then mutate a nonempty completed reply at index>=4 by removing first tuple and require rejection; restore, assign an unknown revision b+2 to both request/reply and require rejection. Actual result: {"syntheticBursts":32,"comparisons":2288,"scans":1152,"negativeChecks":64,"passed":true}. No weakening of output equality or cancellation controls authorized. This screen does not prove actual browser integration, memory, or runtime.

Next gate: integrate the proof-only grouping in the existing sparse branch, verify exact baseline/candidate oracle equivalence on pinned real-road records, log per-burst oracle wall time and per-worker retained-root verification separately, and measure process PSS with diagnostic lifetime noted. Keep grouping outside timed burst; reduced inter-burst allocation/GC can still affect subsequent workload, so rerun all matched arms symmetrically before comparing. Do not reduce oracle to checksums or sample rows. The remaining retained digest cost can dominate: 17 roots x 100k rows x 8 workers = 13.6m row reads per completed trial, irrespective of oracle grouping. Compact contiguous-ID verification messages only after explicitly verifying fixture ID ordering and retained exact semantics; preserve general sparse/deleted-ID verification. Measure wall-time savings before determining whether a 35-minute job can accommodate full balanced rounds. No new job or PR initiated.

Main remains 84ad23a76ee197f45cbc7316017f28b5bbe93d6c; #99 head 768d9f059648a83e54fe9851a9f962fb17d45baa CI/Docs 45941945962/45941945916 and #100 head 172839f20b24392d96ba21723fd300efa2e5ee8b CI/Docs 45965538073/45965538048 remain green drafts under separate gates (Bun and automated review evidence on #100 comment 7215920958 is already recorded). Latest existing columnar run 46766335803 succeeded; schema recovery 46578127834 succeeded at older exact head; no duplicate benchmark. All nine workflow triggers on this proof branch checked, Markdown-only change matches none. No production changes, merge, release, or publication.


## Browser qualification wall-clock budget — Dec 2 SGT

This is a separate analysis of the **job completion budget**, not a repeated query-oracle optimization or an application performance result. The prior eight-reader real-road browser run [46620299542](https://github.com/natanelia/zerocopy/actions/runs/46620299542), pinned head `cfebf32618cf376ebc32c259c052a2c6380cde72`, timed out in both browsers at the 35-minute job limit. The current proof head already incorporates grouped/serialized oracle reuse; there is no completed browser run at this newer head. Do not rerun the old matrix or assume a smaller round count alone fixes the timeout.

Parsed the UTC timestamps and verified trial JSON in Chromium job [142547967167](https://github.com/natanelia/zerocopy/actions/runs/46620299542/job/142547967167) and Firefox job [142547966722](https://github.com/natanelia/zerocopy/actions/runs/46620299542/job/142547966722). Each interval is between the previous completed trial log and this completed trial log; measured trials only, including Firefox's incomplete final round for job-budget estimation **only**. In each interval the application subtotal is this trial's coldMs plus sum of its 16 burst settledMs. The remainder includes browser close/launch, setup, reference queries, per-burst full-reference digests, final retained-worker digests/index checks, memory sampling and log/report writes. It is **not** an isolated retained-verification measurement, nor an exact profiling trace. The old head did not log oracleWallMs or retainedVerificationMs. The new head logs those separately.

| Budget metric | Chromium 8 | Firefox 8 |
|---|---:|---:|
| Completed measured trials | 12 | 7 |
| Verified retained roots in those trials | 1,632 | 952 |
| Median inter-completion interval, seconds | 123.171 | 186.831 |
| Observed range, seconds | 119.675–128.187 | 186.323–190.588 |
| Median cold + burst settlement subtotal, seconds | 2.474 | 3.496 |
| Median residual, seconds | 121.057 | 183.718 |
| Median residual fraction (per-trial), % | 97.990 | 98.133 |
| Projected four balanced measured rounds + one warmup round (20 trials), minutes | 41.057 | 62.277 |
| Projected original eight measured rounds + one warmup (36 trials), minutes | 73.902 | 112.099 |

The projected durations multiply the old per-engine median completion interval by the trial count, excluding job setup and teardown; they are not new candidate measurements. Even a four-round qualification on the original harness exceeds the current limit in both engines. For Firefox, fitting 20 trials into 35 minutes **before** setup needs average inter-completion time at most 105 seconds, about 44% below the old median. The previous oracle operation-count and local replay improvements do not establish that reduction in total browser job time. Nor does 98% residual prove a worker algorithm is slow: verification deliberately sits outside the timed application path. The 19 measured trials above report 2,584 retained roots (136 per trial); at 100k rows per root, 258.4 million worker retained row reads are required by the existing checks. Do not sample roots or trust an owner hash in lieu of independently reading them in each worker.

**Next gate / handoff:** first collect the new oracleWallMs, retainedVerificationMs, browser launch/setup and total per-trial wall time on the existing proof branch using a bounded, non-production pilot only when CI resources are explicitly available; preserve full output and every retained-root check. A single complete four-arm measured order with a separate warmup round is eight trials, estimated 16.4 / 24.9 minutes on the old trace (not a balanced performance verdict). For a full four-position balanced screen under the same job limit, consider one independently seeded order per shard, with one excluded full warmup round and one measured order per shard, balanced Williams orders across the four shards; all four arms within a shard use the same runner and fixture. Aggregate matched ratios only within the shard, never pair independent runners; report all raw samples, warmups separately, and exploratory p95 limitations. More shards repeat setup/warmups and could consume more CI minutes, so do not initiate them without coordinating with the serial maintainer and checking resource limits. If the pilot demonstrates enough wall-time reduction, prefer fewer shards. Time the final retained digest phase per reader, including message construction/clone, receipt and independent full verification, before targeting its largest cost. Do not parallelize all retained reads or remove checks merely to fit the job: concurrency may increase memory pressure and CPU contention. No new CI, settings, or publication action in this run.

Reproduction: for each log line with `{"round":`, parse JSON starting there and retain rows with `verified===true` and `bursts`. Parse the preceding ISO timestamp after trimming BOM/whitespace and reducing fractional seconds to three digits. Keep warmups for interval boundaries, exclude them from measured summaries. For each measured row i: interval=(timestamp[i]-timestamp[i-1])/1000; subtotal=(coldMs+sum(bursts.settledMs))/1000; residual=interval-subtotal. Take medians of per-row values and per-row residual/interval, rather than dividing separate medians. Measured interval arrays in completion order, seconds: Chromium [123.505,124.145,122.725,125.059,122.836,120.878,121.461,119.675,121.715,124.042,126.753,128.187]; Firefox [186.831,186.681,186.323,186.760,190.588,187.214,187.868]. No completed-job artifacts (both cancelled); source is the surviving job logs, not a completed qualification.

Coordination: live main `84ad23a76ee197f45cbc7316017f28b5bbe93d6c` unchanged; latest serial mutation proof [46784069580](https://github.com/natanelia/zerocopy/actions/runs/46784069580) passed at `d630b446d817c2fb10989909dce4c9705383f85a` (job 143129388076; artifact 15558799070); the mutation/read lanes own those results. Bounded block eight-reader run 46442779083 succeeded; its completed artifacts and findings already consumed in this branch; do not duplicate. #99 and #100 exact-head CI/docs green (45941945962/45941945916 and 45965538073/45965538048), still gated drafts. #101 exact head `5e19feaa9b596f86e7e46351fbdacfa90a519387` has CI failure 46454583542 and successful docs 46454583383, separate tooling scope. Local git ls-remote failed DNS; no new browser or full repo test executed. All nine workflow trigger definitions on this exact branch inspected: main-only or PR, manual/tag, or proof YAML-only; this Markdown-only change on a non-PR branch triggers none. No production changes or merge.


## Owner reference digest reuse (replacement-only eight-reader trace) — Dec 2 SGT

A distinct harness improvement, not a worker/storage optimization. At pinned worker proof head b1c5282602ec6aedc23ebb150647702e822fee7e, viewport-sparse-isolation-browser.mjs hashes the entire independent reference dataset initially and after each of 16 single-row geometry edits. The existing lane-fixture.mjs digest already hashes 512-row chunks and then the ordered fixed-width chunk digests. The independent owner reference can maintain those exact chunk digests, updating only the chunk containing the edited row; **each of the eight actual workers must still independently read and hash every field of every row of every retained root**, including final full index checks, with the existing unmodified digest function. Never use worker/storage data to construct the reference hash, or cache worker hashes based on presumed unchanged storage blocks.

The existing trace uses IDs 5+burst*1024 for burst 0..15, so none of these edits reaches the partial last chunk. For 100k contiguous IDs, owner-side serialization row visits fall from 1,700,000 to 108,192 per trial (93.64% fewer); the 13,600,000 independent worker retained row visits remain identical. Across those two phases alone this removes 10.40% of row visits, not a predicted wall-time reduction; query/index checking is additional. Chunk hash payload is 196*32 = 6,272 bytes, excluding Set/Map/object/runtime overhead. No process-memory savings claimed.

Executed standalone Node v22.16.0 component replay using the exact pinned digest algorithm as control, 100k synthetic mixed records, 16 exact trace edit IDs, plus a 1,025-row fixture for block boundaries, partial final block, duplicate edits to one block, no-op, restoration and negative checks. Raw result:
```json
{"node":"v22.16.0","syntheticRows":100000,"matchedDigests":25,"negativeChecks":9,"distinctTraceRoots":17,"baselineOwnerRowReads":1700000,"candidateOwnerRowReads":108192,"workerRowReadsUnchanged":13600000}
```
Negative controls: noncontiguous initial IDs, negative/out-of-range/fractional or mismatched replacement ID, replacement during hash, overlapping hash, altered worker-side full digest for geometry/metadata at two IDs not touched by the edit trace. All passed. No real-road or browser execution in this component test, no measured latency claim. Reproduce by importing the pinned lane-fixture.mjs digest and comparing each candidate hash to the full digest over an independently updated control array; use the candidate below:

```js
function referenceDigest(rows){
  const n=rows.length,block=512,blocks=Math.ceil(n/block),encoder=new TextEncoder();
  const expected=new Map();
  for(let i=0;i<n;i++){if(rows[i]?.id!==i)throw Error('noncontiguous reference');expected.set(i,rows[i]);}
  const hashes=new Uint8Array(blocks*32),dirty=new Set(Array.from({length:blocks},(_,i)=>i));
  let busy=false,reads=0;
  return {
    get:id=>expected.get(id),snapshot:()=>new Map(expected),
    replace(id,row){
      if(busy||!Number.isSafeInteger(id)||!expected.has(id)||row?.id!==id)throw Error('invalid reference replacement');
      expected.set(id,row);dirty.add(Math.floor(id/block));
    },
    async hash(){
      if(busy)throw Error('reference hash in progress');busy=true;
      try{
        for(const b of dirty){
          const chunks=[];
          for(let i=b*block;i<Math.min(n,(b+1)*block);i++){
            const r=expected.get(i);reads++;
            chunks.push(JSON.stringify([r.id,r.kind,r.active,r.left,r.bottom,r.right,r.top,r.xy,...(Object.hasOwn(r,'roadName')?[r.roadName,r.speedLimit,r.reviewed,r.connections]:[])]));
          }
          hashes.set(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(chunks.join('\n')))),b*32);
        }
        const result=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',hashes)),x=>x.toString(16).padStart(2,'0')).join('');
        dirty.clear();return result;
      }finally{busy=false;}
    },
    reads:()=>reads
  };
}
```

Integration guard: this is strictly for a private, replacement-only independent oracle with contiguous ordered IDs and immutable-by-replacement row/array ownership. It must not be used for arbitrary inserts/deletes, reordering, direct mutation of borrowed rows, or a different digest serialization. Keep the original full reference digest for other traces. In the existing browser runner replace expected.set with the single replace method, use snapshot() for the old oracle map, and give the grouped query oracle a current independent reference map after the burst. Verify exact original and incremental hashes on **every** root of the pinned real-road trace in a separate correctness preflight before adopting; then measure owner reference hash wall time independently from final per-worker full verification. Preserve all per-worker checks, cancellation checks, matched arms and final index checks. Do not parallelize final worker verification merely to meet a time limit. If a bounded pilot is authorized, apply the same reference change to all arms and keep diagnostics outside timed bursts; no new CI requested here.

Live coordination: main 84ad23a76ee197f45cbc7316017f28b5bbe93d6c unchanged, #99/#100 draft heads unchanged, #101 tooling only. Latest completed serial columnar run [46792370855](https://github.com/natanelia/zerocopy/actions/runs/46792370855) exact head d6ed5d6b1f030ecd2733ec236bd04b561c884530: inspected job 143157743948 logs; 36 verified measured Node two-reader trials, 43/43 contract tests, WASM/browser builds succeeded, [artifact 15561353916](https://github.com/natanelia/zerocopy/actions/runs/46792370855/artifacts/15561353916) uploaded. It is not the eight-reader browser qualification. Browser proof remains unqualified. No overlap with owner-write validation work. Local clone blocked by DNS; standalone Node component only, full repository checks not run here. All nine workflows at this branch inspected; this Markdown-only update on a non-PR branch matches none. No new CI, production changes, PR, merge or publication.
