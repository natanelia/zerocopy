# Persistent range metadata component screen — Dec 1

Pinned parent 1768a79b00cbb12357a2897cd912e1f40573b149; shared proof observed at 5fc00d44c4053c3a7e671d0b72cfd65fb535498d. The serial lane's packed-schema cold-build phase diagnostic is complete, and no distinct active range metadata experiment was found. This lane owns this component only; no runtime/schema changes or production PR. No competition with cold-build, keyed query or worker recovery.

Hypothesis: replacing two independent persistent numeric offset/count lists with one bounded exact numeric word per row may reduce path copies. An interleaved two-value list is the unbounded control. Packed range uses a 32-bit start and a 21-bit length, exact up to 2^53-1. It rejects overflow; it is NOT a general schema contract. An integrated design needs an explicit schema bound or transparent overflow representation and distinct format identity before adoption. Null/presence and slot occupancy are outside this component.

Both arms keep the same numeric payload semantics: equal-length edits patch existing values, length changes append new values; old roots remain unchanged. Real road geometry is from the pinned existing acquisition artifact (same rows for all arms), with simulated insert/move/empty operations. Two separate arenas per arm isolate metadata prefix accounting. Includes 1, 32, 1%, 10% edits and zero-length ranges. Eight balanced fresh-process rounds per arm/size plus discarded warmup, plain A/A. Verify all owner and two real worker attachments (one shared, one copied) against full content digests. The copied reader intentionally retains six independent publications; this is correctness stress, not equivalent transport performance. Timings include metadata/data staging and mutation; exclude verification and worker handoff. RSS is discrete process samples before worker handoff, not peak or physical backing attribution. No exact app p95 or production readiness claim.

Local repository execution blocked by DNS; bounded read-only proof CI uses existing verified road artifact and existing build commands. Results completed below. Do not repeat this CI or promote without full integration and sparse edit/overflow/nullability/lifecycle qualification.

## Completed component qualification — Dec 1 SGT

[Run 46569683292](https://github.com/natanelia/zerocopy/actions/runs/46569683292), exact tested head `6890efabf3a757e6e1545b935adade9beaf21a53`, Node v22.23.5, both jobs green. Pinned input checks, frozen install, WASM/browser bundle build, syntax and packed arithmetic boundary checks, and both component runs passed. Raw results: [10k](https://github.com/natanelia/zerocopy/actions/runs/46569683292/artifacts/15449546791), [100k](https://github.com/natanelia/zerocopy/actions/runs/46569683292/artifacts/15450045895). Recomputed from all 72 logged trials, excluding eight warmups: 64 unique size/arm/round observations, 18 retained root comparisons each (1,152 total), verified true throughout. Initial and final payload bytes and every payload allocation delta identical across all arms and rounds within each size. No new execution required. No actual browser runtime, full schema, long-lived churn, repository lint/typecheck/full suite or production readiness claimed.

Median ms for construction, sum of five edit timings, and their within-trial subtotal (not end-to-end; excludes oracle, reader verification and publication). Arena prefix MiB (both arenas, not live bytes); sampled process RSS before worker handoff includes owner and oracle, not exact peak. Eight fresh-process pairs per size/arm, descriptive medians only.

| Rows | Layout | Build ms | Edit sum ms | Subtotal ms | Final metadata MiB | Final total MiB | Sampled RSS MiB |
|---:|---|---:|---:|---:|---:|---:|---:|
| 10k | split | 4.382 | 5.332 | 10.029 | .442 | 2.526 | 102.70 |
| 10k | A/A | 4.191 | 5.249 | 9.432 | .442 | 2.526 | 101.94 |
| 10k | packed | 5.895 | 4.506 | 10.542 | .252 | 2.336 | 101.17 |
| 10k | interleaved | 4.943 | 5.130 | 10.188 | .405 | 2.488 | 101.70 |
| 100k | split | 26.706 | 25.683 | 52.570 | 3.861 | 24.404 | 229.41 |
| 100k | A/A | 29.794 | 26.209 | 55.049 | 3.861 | 24.404 | 228.94 |
| 100k | packed | 33.507 | 23.701 | 57.331 | 1.962 | 22.505 | 260.39 |
| 100k | interleaved | 28.743 | 26.790 | 55.977 | 3.354 | 23.898 | 246.13 |

At 100k packed saves exactly 1,991,488 bytes (49.19% metadata, 7.78% total final used prefixes), interleaved 531,072 bytes (13.12% metadata, 2.08% total). Packed halves metadata allocation at each range-changing revision, e.g. 10k edited rows 1,799,808 → 899,904 bytes. For equal-length moves neither changes metadata. At 10k packed saves 199,168 bytes (42.94% metadata, 7.52% total). No demonstrated resident memory benefit at scale: 100k packed sampled RSS median +13.5%, paired split/packed ratio .882 (2/8 wins); interleaved .931 (1/8).

| 100k edit | Split ms | Packed ms | Interleaved ms |
|---|---:|---:|---:|
| 1 length change | .502 | .586 | .567 |
| 32 same-length moves | .311 | .354 | .265 |
| 1k length changes | 2.412 | 2.864 | 2.270 |
| 10k length changes | 22.407 | 19.441 | 22.908 |
| 32 empty ranges | .126 | .148 | .144 |

Median paired split/candidate edit-sum ratios (higher better) 10k: packed 1.265 (6/8), interleaved 1.020 (5/8), A/A 1.049; 100k: packed 1.099 (5/8), interleaved 1.011 (4/8), A/A .980. Packed dense 10k-edit ratio 1.166 (5/8), but 1-row .853 (0/8), 1k-row .899 (3/8). At 10k same-length moves ratio .705 (0/8), indicating overhead even without metadata writes. Build+edit subtotal paired ratios packed .942/.936 (2/8 each), interleaved .938/.987 (3/8 each), A/A 1.064/.972. Packed construction loses 8/8 at both sizes. No robust tail conclusion from eight repetitions; no steady-state or integrated latency claim.

**Decision / serial handoff:** keep split layout as the default. Do not integrate the bounded packed format merely for arena savings: cold construction, sparse edits and sampled resident memory regress at 100k; interleaved saves too little overall to justify an extra format with no clear mixed latency gain. The dense-only opportunity is real at the allocation level, not a universal performance win. If cold construction and sparse regressions can be resolved, reconsider only an explicitly bounded or lossless overflow-aware format with nullable/presence, delete/reuse, full geometry reads, worker handoff and long-lived churn tests. Prefer the serial lane's already active dense-ingress work before further format experiments. No competing production PR, no new CI. Preserve #99/#100 gates.
