# Query-lane evidence and handoff — Nov 30, 2026

Independent read-only audit of [bounded block validation run 46442779083](https://github.com/natanelia/zerocopy/actions/runs/46442779083) at `c344802941b696f3e064e0a4f2f14502df412801`. Both jobs passed. Recomputed from complete per-trial JSON in jobs [Chromium 141931994407](https://github.com/natanelia/zerocopy/actions/runs/46442779083/job/141931994407) and [Firefox 141931993898](https://github.com/natanelia/zerocopy/actions/runs/46442779083/job/141931993898), excluding four warmups per engine. Raw ZIPs: [Chromium](https://github.com/natanelia/zerocopy/actions/runs/46442779083/artifacts/15391686179), [Firefox](https://github.com/natanelia/zerocopy/actions/runs/46442779083/artifacts/15390559674). 100k public roads, eight readers, 16 measured trials per engine, four balanced paired rounds, 2,816 commands and 768 primary retained-root checks. All verified. Eight separate late replays verified 89 requests and three retained snapshots each, rejecting both mismatches.

## Decision

Advance block validation as an opt-in broad-query proof, not a production API or an automatic threshold. Existing direct column scan → bounded block scan:

| Metric (median trial) | Chromium | Firefox |
|---|---:|---:|
| First full extent, step 84 (ms) | 827.61 → 406.70 | 840.24 → 446.89 |
| Repeated full extent, step 86 (ms) | 646.98 → 307.41 | 842.22 → 396.45 |
| Total 88 command time (ms) | 2073.86 → 1313.22 | 2218.73 → 1365.63 |
| Maximum reader scan, first full (ms) | 702.54 → 293.69 | 633.20 → 189.84 |
| Sampled active edit PSS (MiB) | 625.63 → 584.16 | 963.64 → 881.97 |
| Worst of three post-dense viewport commands (ms) | 21.31 → 24.48 | 4.15 → 3.77 |

Paired candidate/baseline median ratios: first full .491/.526, repeat .472/.479, sum of both full commands .492/.499, all commands .635/.622, active sampled PSS .918/.916 (4/4 wins in each engine for all these measures). Direct scan A/A full-pair ratio .981/.981, all-command .985/.986. Indexed no-insert full-pair ratios 1.035/.967, not a compelling gain over direct scan. The block path explicitly copies into query-local scratch (131,072 bytes in observed full queries; median of maximum reader counters 2,369,682 coordinate values copied); it is not zero-copy and PSS is not exact peak memory. The full query delivers complete validation tuples, not just counts.

**Tail guard:** paired worst-of-three post-dense viewport ratios 1.160/1.224 (only 1/4 wins in each engine), even though the Firefox ratio of medians looks favorable. Median of those three commands has paired ratios .990/.881; individual commands are noisy. All viewport commands' p95 (nearest rank per trial, then paired median ratio) .905/.924; this includes late return commands, not just the pre-dense portion. Chromium wide-query ratio 1.023, Firefox 1.010 with 2/4 wins each. Cold app ratios 1.015/1.029, no startup claim. Do not declare a tail fix or a universal read improvement. The sum of separately measured max-reader phase medians is not a critical-path attribution.

## Query lane next independent hypothesis (not measured)

Do not duplicate the completed block-scan workflow or the serial maintainer's next broad-query/geometry optimization. The prior [proof README](./README.md) already rejects a universal point-read win: scalar-only selective projection was still worse than JSON getView on actual worker replies, and full-row decoder tuning was rejected. Current `pointMetadata` resolves five fields with one key-to-slot lookup per request, and the eight-reader driver also calls it for each requested ID individually. Investigate an explicitly batched point metadata API for selection/inspection (not replacing normal get): retain input order, duplicate IDs and misses, decode fields once for repeated requested slots within a single immutable snapshot, optionally group large unique batches by nearby slots only if measured. This hypothesis is distinct from wide spatial validation. Start with attribution/real selection batch-size distribution, then compare a no-op batched loop and existing individual selective calls versus a genuinely distinct candidate, plus pinned #100 getView and native Map with equivalent snapshot/read semantics. Test 1/8/32/128 requests, clustered and dispersed unique keys, repeats/misses, Unicode/nulls, changed and retained snapshots, cold first reply and warm replies. Use real road records at 1k/10k/100k, Node and browser workers, matched payload, order, correctness, A/A and separate local point service vs round trip. Do not claim a win from duplicate-heavy artificial fixtures, or optimize when dispatch dominates. If the serial maintainer has started an equivalent point-read experiment, consume its evidence instead.

This note changes no runtime, workflow or shared README; its distinct path avoids overlapping edits. Existing proof workflow triggers only changes to its workflow YAML on this branch; main CI and docs publish are gated on main/PRs. No new CI, PR, merge, publication or release initiated. Main remains `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`; #100 exact draft head unchanged; #99 and retired #96 untouched.


## Batch point-read attribution — Dec 1 SGT

Audited [run 46457857919](https://github.com/natanelia/zerocopy/actions/runs/46457857919), exact head `1747689349cc3d176948fd69b0c42acd842bc83f`. Both eight-reader jobs succeeded; parsed 20 complete JSON trials per engine from [Chromium](https://github.com/natanelia/zerocopy/actions/runs/46457857919/job/141985646228) and [Firefox](https://github.com/natanelia/zerocopy/actions/runs/46457857919/job/141985646754), excluding four warmups each. All 32 measured trials verified (2,816 commands, 768 retained-root checks). Transport belongs to the serial lane.

The current grid-scale driver requests 11 metadata IDs per reader per command (target, optional second target or repeated target, miss probe, eight generated IDs), not an observed production selection distribution. Exclude the 18 commands with geometry selection (select, drag, insert-vertex, undo-delete, insert-lane, restore) because pointMs includes that full row read. For the 70 remaining events, sum maximum pointMs across eight readers per event, divide by totalMs summed over all 88 events; take median of four plain block-scan baseline trials per engine. p95 is nearest-rank within trial then median across trials.

| Metric | Chromium | Firefox |
|---|---:|---:|
| Entire command trace, ms | 1402.162 | 816.590 |
| Sum of max metadata-only point phase, ms | 17.098 | 20.770 |
| Median within-trial share of entire trace | 1.232% | 2.548% |
| Median / p95 metadata-only max phase, ms | 0.089 / 1.123 | 0.070 / 0.870 |
| Share including selected geometry phases | 2.572% | 4.331% |
| Cold max point phase / app startup | 0.427% | 0.918% |

Metadata-only share range 0.865–2.366% Chromium / 2.114–3.114% Firefox. Max phases need not be on critical path; these are generous direct-phase opportunity estimates, not predicted speedups or bounds on indirect allocation/GC effects. The excluded commands also perform metadata reads. Prior 128-ID point-heavy replay remains a distinct workload.

**Decision:** defer request-local deduplication for this trace. Removing the entire measured metadata-only phase affects only a small fraction of summed command time; deduplication saves a subset and can add allocation/lookup costs. Returning the same mutable projection object for repeated IDs changes aliasing semantics. Preserve independent results, order, misses, slot identity/occupancy and historical roots. Do not cache across revisions by key alone. Reopen for a justified larger selection/inspection workload, with unique and realistic repeated keys, matched JSON getView and native controls. First attribute lookup, projection and dispatch; consider validated slot resolution followed by column gathers rather than adding a Map for 11 keys. No new runtime code, CI, PR, merge or publication.
