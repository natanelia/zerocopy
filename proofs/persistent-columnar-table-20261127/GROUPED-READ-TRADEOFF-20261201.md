# Query qualification handoff: grouped fixed-width layout (Dec 1 SGT)

Live main 84ad23a76ee197f45cbc7316017f28b5bbe93d6c; serial packed branch head 477b6a36bc4f3cd8610469fe1f11b09019d94aac. Consume serial lane's completed [grouped screen 46623328334](https://github.com/natanelia/zerocopy/actions/runs/46623328334), not a new experiment. #100 remains draft at 172839f20b24392d96ba21723fd300efa2e5ee8b (exact-head CI/docs 45965538073/45965538048 green; independent gates unchanged), #99 unchanged, #101 tooling separate. Eight-reader sparse isolation 46620299542 still in progress, worker lane owns it. No work on retired PR, no production change.

## Read tradeoff from all four raw job logs

Parsed every JSON trial in jobs 142558476424 (Bun 100k), 142558476979 (Node 100k), 142558477015 (Bun 10k), 142558477385 (Node 10k). All 72 trials verified (18 per cell), 1,440 full-root checks; six matched rounds per layout per cell, no exclusions. Raw artifacts 15472719838, 15473552351, 15474021485, 15474011431 respectively. [Exact source](https://github.com/natanelia/zerocopy/blob/477b6a36bc4f3cd8610469fe1f11b09019d94aac/proofs/persistent-columnar-table-20261127/grouped-fixed-width.mjs).

Median of six grouped/split paired ratios by round, lower is better. First = first observation in pre-edit query series; later = median of five post-edit observations within each trial. A/A shown in parentheses; do not call the first series cold worker startup, because a complete verification traversal occurs before it. Full scan follows single scan; point loop follows both. Point reads are 2,048 numeric row offsets x four fields, no keyed lookup or object materialization.

| Runtime/size | First single-field scan | Later single-field scan | First four-field scan | Later four-field scan | Later four-field point reads |
|---|---:|---:|---:|---:|---:|
| Node 10k | 1.596 (1.094) | 11.751 (1.235) | 1.442 (.899) | 1.214 (1.512) | .375 (.980) |
| Node 100k | 2.521 (1.052) | 2.334 (.890) | .249 (1.001) | 1.216 (1.077) | .734 (1.441) |
| Bun 10k | 1.706 (1.135) | 2.615 (.809) | .740 (.896) | .936 (1.024) | .519 (1.032) |
| Bun 100k | 1.332 (.967) | 1.708 (.845) | .284 (1.050) | .836 (1.072) | .636 (.898) |

Every first single-field scan lost (0/24 grouped wins), later single scans 2/24 wins. At 100k median later single-field scan in ms split → grouped: Node .893 → 1.711, Bun .653 → 1.128. Later four-field point read medians Node 1.322 → .852, Bun .307 → .185; note wide Node A/A and warmup variance. First four-field scan improves in both 100k cells but later Node full scan regresses. No population p95 estimate, no worker or application latency inference.

Allocation benefit is deterministic at 100k: seven-edit arena growth 5,540,992 → 3,777,344 bytes (-31.83%), dispersed 1% coupled edit 806,784 → 306,432 (-62.02%), single-field dispersed edit 268,928 → 306,432 (+13.95%). Dispersed coupled edit apply ratio 1.186 Node vs .469 Bun; allocation savings do not imply lower write latency. No RSS collected. Synthetic numeric component screen, no real road workload or optimized JSON control.

## Engineering decision

Do not adopt universal row interleaving. The single-field scan always exports four values per row in grouped mode (400k vs 100k values for 100k rows; 3.2 MB vs .8 MB cumulative scratch writes per scan), independent of which field is selected. Full scans export equivalent counts. These are exact counts from loop bounds, not measured bus traffic or retained memory. Thus a selective-scan penalty is consistent with the layout and the current export implementation, not necessarily inherent to all grouped storage. Current single-field scan also traverses a nested JS loop; no causal attribution to copying alone.

If the serial maintainer chooses a grouped layout for frequently co-mutated fields, keep independent hot predicate/flag columns where scans dominate; test a block-local or stride-aware export only as a separate hypothesis, against split and existing grouped controls. Preserve slot/revision checks, same output, and all retained roots. Compare first useful answer and p95 in the real-road query mix (rare/dense kind, extent, speed, reviewed), varied projected field sets, keyed lookup/full reads and single/coupled edits. Include 1k/10k/100k and optimized JSON, real workers and actual copied-value counters; count any extra index/duplicated bytes if proposed. No artificial warm-up or knowledge of future query selectivity, no default change or broad new schema API based on this component screen. Existing serial lane owns decision and any further implementation; query lane does not start a competing screen. Notes-only path outside all nine existing workflow triggers on this branch. No merge, release, deployment, new CI or PR.
