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
