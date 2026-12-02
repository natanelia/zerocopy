# Fixed-arrival mixed viewport qualification — Dec 1 SGT

Proof only, not a production change or a replacement for the hardened schema. Pinned base 64084bcaefea7e143cda4f9a718ca595c6162640 (actual 8-reader atomic screen 46510567105), main inspected at 84ad23a76ee197f45cbc7316017f28b5bbe93d6c. The separate mixed browser recovery run 46578127834 passed, but its MessageChannel gates were not real dense scan preemption. This experiment changes only the browser harness and its workflow, keeping the already verified road storage, worker, block scanner and queue unchanged. No competing storage/read kernel or PR.

Four actual browser readers in Chromium and Firefox (8-reader follow-up only if this adds useful evidence). Same 100k pinned TIGER/Line roads and immutable roots. Six fresh measured rounds, three position-balanced arms (latest-drain, identical A/A, cooperative cancellation), plus one warmup per arm. Twelve nine-query bursts per trial: four with an obsolete broad scan, four sparse-only, four with a useful broad scan as the final request. Each has one real edit/publication. The intended deadlines are absolute within each burst, 8 ms apart; actual input and dispatch lag are recorded, including owner edit time, because a browser main thread cannot guarantee fixed arrival timing. Each burst drains and validates before the next, so this is a bounded burst test, not uninterrupted long-lived arrival traffic.

Accept a complete group only at the current generation and owner revision, immediately on receipt; no renderer or physical GPU. Verify all completed remote tuples against the independent JSON oracle, each final group is actually accepted, useful broad scans complete on all four readers, no cancellation in sparse/useful controls, all publication revisions, no pending work, all retained roots and final index. Record first useful group, final group latency from dispatch and planned deadline, dispatch lag, publication and edit latency, accepted/mixed groups, all remote service and round trips, cancel-to-ack and sampled PSS. Memory includes the oracle and retained diagnostic replies, not exact peak. Twenty-four measured bursts per arm/type/engine, clustered by six independent trials; p95 is descriptive, not a robust population tail estimate. Analyze paired per-trial medians and separate sparse-only/needed-broad regressions; never aggregate away the controls. No claim from test duration.

Existing no-SAB and failure/recovery tests remain separate; this isolated shared-memory performance gate deliberately does not rerun those. Local repository clone failed DNS, so no local WASM/browser run. The generated harness parsed as JavaScript in a nonexecuting syntax check; exact Node syntax and actual WASM/browser qualification are pending the new bounded read-only workflow. No release/deploy, no production PR or merge. #99/#100 hold unchanged; #101 separate tooling lane.

## Completed mixed-arrival browser results — Dec 2 SGT

Exact proof head `1e71e9bbfd117f05a39122849ddbbe677dd10c22`; [workflow run 46593612949](https://github.com/natanelia/zerocopy/actions/runs/46593612949) succeeded in both [Firefox job](https://github.com/natanelia/zerocopy/actions/runs/46593612949/job/142457204184) and [Chromium job](https://github.com/natanelia/zerocopy/actions/runs/46593612949/job/142457204435). Raw artifacts: [Firefox 15462495834](https://github.com/natanelia/zerocopy/actions/runs/46593612949/artifacts/15462495834), [Chromium 15460843925](https://github.com/natanelia/zerocopy/actions/runs/46593612949/artifacts/15460843925).

The run used the pinned 100k TIGER/Line road fixture, four actual browser readers, three arms (drain, identical drain A/A, cooperative cancellation), six measured fresh-browser rounds per arm/engine plus warmup, and 12 bursts per trial: four obsolete-dense, four sparse-only, four useful-dense. Each burst included one real edit/publication. All 18 measured records per engine passed the independent full-result and retained-root checks; each arm completed 288 publications and 312 retained-snapshot checks. The planned 8 ms arrivals and actual dispatch lag were recorded.

**Newest complete group latency / burst settlement (median / nearest-rank p95, ms; 24 bursts per kind):**

| Engine / burst | Drain newest | Cancel newest | Drain settled | Cancel settled |
|---|---:|---:|---:|---:|
| Firefox obsolete dense | 225.62 / 243.26 | **0.98 / 13.98** | 289.62 / 309.18 | **64.85 / 78.24** |
| Chromium obsolete dense | 91.29 / 155.11 | **0.51 / 6.33** | 156.36 / 219.28 | **64.17 / 81.16** |
| Firefox sparse only | 0.79 / 1.14 | 0.90 / 8.82 | 64.39 / 65.26 | 64.60 / 72.12 |
| Chromium sparse only | 0.39 / 1.11 | 0.45 / 3.76 | 63.94 / 65.04 | 64.09 / 67.46 |
| Firefox useful dense | 304.85 / 324.84 | 293.79 / 323.02 | 368.53 / 388.22 | 357.11 / 386.60 |
| Chromium useful dense | 142.02 / 166.58 | 134.85 / 190.16 | 205.60 / 230.01 | 198.39 / 253.73 |

The paired per-round median ratios (cancel/drain) for obsolete-dense newest latency were 0.0048 Firefox and 0.0062 Chromium (6/6 rounds lower); settled ratios were 0.224 and 0.408 (6/6 lower). The A/A ratios were approximately 1.007/0.966 for newest and 1.006/0.978 for settlement, so the dense cancellation effect is well beyond observed A/A drift.

Sparse-only settlement stayed essentially flat (paired ratios 1.001/1.002). Sparse newest medians were 17.6%/15.1% higher in cancel, but A/A drift was already 13.6%/1.2%; absolute medians stayed below 1 ms. The nearest-rank p95 is descriptive at n=24 and exposes occasional scheduling tails, not a stable population p95. Useful-dense work still completed on all readers; paired settlement ratios were 0.966 Firefox and 0.962 Chromium. Chromium useful-dense p95 was higher in cancel (253.73 vs 230.01 ms), so keep that tail regression visible rather than claiming a universal improvement.

Cancellation aborted 89 Firefox and 86 Chromium obsolete replies, with 2,759 and 2,713 dense blocks visited. It also allowed more later requests to execute: 2,553 vs 2,224 Firefox and 2,542 vs 2,243 Chromium. This is stale-work suppression and latest-result responsiveness, not proof of lower total CPU work. Median cold-to-first-result was 735 vs 741 ms Firefox and 497 vs 489 ms Chromium (no meaningful change). Median sampled process-tree PSS was 1,052 vs 1,092 MiB Firefox and 935 vs 994 MiB Chromium; samples include the independent oracle/diagnostics and are not exact peak or production-only memory.

**Decision:** cooperative cancellation is promising for obsolete broad queries and preserves useful dense completion in this four-reader trace. It does not materially improve sparse-only burst settlement. Do not promote as a universal worker policy from this run.

Remaining gates: eight-reader cancellation under the same mixed trace (the earlier eight-reader sparse-isolation run 46620299542 was cancelled); actual partial-publication failure/reconnect and generation fencing; non-isolated copied fallback; WebKit feasibility. The separate 100k adaptive-cache run 46809873152 now covers 1/4/8 Chromium and 8 Firefox regular editor replay, but it is not cancellation/recovery evidence. No physical GPU/frame timing was measured. No production change, PR, merge, release or deployment.


## Eight-reader follow-up launched — Dec 2 SGT

The four-reader result above left the eight-reader cancellation interaction unqualified. The separate 100k regular editor replay has completed at eight readers, but does not inject cancellation. A bounded two-engine follow-up now reuses this exact fixed-arrival driver and the same three arms (drain, A/A, cancel) with eight actual readers.

[Workflow 46812829775](https://github.com/natanelia/zerocopy/actions/runs/46812829775), exact head `d8be506b3ab7e40df683bf24b7f1b7e4822e7d21`. Chromium job 143227072309 and Firefox job 143227072646 were both running at note time. Each keeps six measured rounds plus warmup, 12 mixed bursts per trial, the pinned 100k road input, full result/retained-root checks and sampled process-tree PSS. Workflow permissions are read-only (`contents: read`, `actions: read`), checkout credentials are disabled, and no secrets or deployment steps are used. This is a proof-only workflow with a 45-minute per-job bound. No result is claimed until both jobs and artifacts complete.


Progress check for workflow 46812829775: both Chromium 8-reader and Firefox 8-reader jobs completed dependency setup, WASM/browser builds, Playwright installation, and deterministic queue identity/transport tests successfully. Both are currently in the paired browser replay step. No browser result or memory claim yet.


## Eight-reader fixed-arrival results — Dec 2 SGT

[Read-only workflow 46812829775](https://github.com/natanelia/zerocopy/actions/runs/46812829775) completed successfully in [Chromium job 143227072309](https://github.com/natanelia/zerocopy/actions/runs/46812829775/job/143227072309) and [Firefox job 143227072646](https://github.com/natanelia/zerocopy/actions/runs/46812829775/job/143227072646). The measured runtime source was exact head `d8be506b3ab7e40df683bf24b7f1b7e4822e7d21`; the current branch head `494b40b38110071c8e22d29f6ee4d317c76a50b5` adds documentation only. Main remains `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`.

Raw reproducible outputs: [Chromium artifact 15574510746](https://github.com/natanelia/zerocopy/actions/runs/46812829775/artifacts/15574510746), SHA-256 `903d87bcfc2c900effc369b95004f89b974acfe7a43e620fc0c57313c22c9518`; [Firefox artifact 15574103016](https://github.com/natanelia/zerocopy/actions/runs/46812829775/artifacts/15574103016), SHA-256 `6bbae99e1216770da0877e3b78b29cedd1413414a1b9b7eb758d58148be683f0`. Both archives retain `results.json`, line-oriented raw browser records, input manifest, tested commit and source/build hashes. The pinned input is 100,000 TIGER/Line 2025 Los Angeles road parts (1,178,430 vertices); source and projected-fixture hashes are checked by the workflow.

Six fresh measured browser rounds per arm and engine, one warmup, three position-balanced arms (drain, drain A/A, cooperative cancellation), eight actual readers, 12 bursts per trial and 24 bursts per arm/kind/engine. Each burst submits nine queries at 8 ms planned intervals and performs one real geometry edit/publication. Every measured record reports `verified=true`; per arm/engine, 5,184 requests were submitted, 576 publications completed, and 624 retained-snapshot checks passed. Every burst drained to zero pending work. The owner accepts a group only when its generation and revision are current and all eight replies are applied. All completed non-cancelled query tuples are compared with the independent JSON oracle; cancelled replies must retain revision identity, have the cancellation flag set and expose no partial result. All 24 useful-dense control bursts completed on all eight readers; sparse-only and useful-dense controls had no cancelled replies.

### Obsolete broad query: cancellation is a strong responsiveness win

Values below are medians across six within-run medians; p95 is nearest-rank over 24 bursts and is descriptive only. Arms are drain / A/A / cancel.

| Engine | Final newest group median / p95 (ms) | Full burst settlement median / p95 (ms) | First useful group median (ms) |
|---|---:|---:|---:|
| Chromium | 264.69 / 369.55 · 264.74 / 359.92 · **2.39 / 17.53** | 329.45 / 436.99 · 329.10 / 424.30 · **66.17 / 86.65** | 329.44 · 329.08 · **30.96** |
| Firefox | 287.62 / 312.28 · 268.08 / 322.54 · **1.13 / 2.70** | 353.24 / 375.98 · 333.02 / 390.80 · **64.82 / 67.40** | 353.15 · 332.95 · **26.00** |

The paired cancel/drain ratios of per-round medians for newest latency were 0.009 Chromium and 0.004 Firefox; settlement ratios were 0.203 and 0.184. All six rounds improved for both metrics in both engines. The corresponding A/A ratios were 0.997/0.995 Chromium and 0.934/0.957 Firefox, so the dense effect is much larger than observed same-build drift. Cancel-to-ack median / p95 was 1.71 / 15.22 ms Chromium and 1.98 / 8.28 ms Firefox.

### Controls and tradeoffs

- Sparse-only settlement medians (drain / A/A / cancel) were 69.19 / 65.43 / 64.58 ms Chromium and 64.75 / 64.65 / 64.89 ms Firefox. Paired cancel/drain ratios were 0.934 and 1.004, while A/A ratios were 0.939 and 0.999. There is no repeatable cancellation-specific sparse-settlement effect.
- Useful-dense newest / settlement medians were 275.62 / 339.11 ms drain, 290.17 / 353.85 A/A, 275.44 / 338.95 cancel in Chromium; Firefox was 362.59 / 426.40, 368.86 / 432.68, 337.21 / 401.40. All eight readers completed the final broad scan; no useful-dense reply was cancelled. The cancel/drain paired settlement ratio was 1.029 Chromium (3/6 rounds lower) and 0.946 Firefox (6/6 lower); A/A ratios were 1.028 and 1.016. Useful-dense settlement p95 was 409.22 / 392.38 / **463.74 ms** Chromium, versus 457.44 / 469.80 / 438.12 ms Firefox. Keep the Chromium tail regression visible; do not claim a universal useful-query improvement.
- Cancellation aborted 185 Chromium and 179 Firefox obsolete replies after 2,834 and 3,818 block-loop visits. This counter records progress before the flag was observed, not CPU time saved. The cancel arm also executed more total queries than drain (4,710 vs 3,766 Chromium; 4,988 vs 4,285 Firefox) and had fewer superseded replies (976 vs 1,890; 536 vs 1,258). It shifts capacity from stale broad work to newer requests; it is not evidence of lower total CPU work.
- Cold app-to-first-result medians were 718.0 / 698.8 / 716.1 ms Chromium and 685.3 / 688.5 / 678.1 ms Firefox. No meaningful startup change.
- Per-run peak sampled process-tree PSS medians were 1,142.3 / 1,151.2 / 948.7 MiB Chromium and 1,233.8 / 1,214.6 / 1,145.1 MiB Firefox. Paired cancel/drain ratios were 0.831 and 0.931. Samples are taken every 100 ms, include browser, oracle and retained diagnostics, and are not exact peaks or production-only memory. Do not turn this into a product memory claim.
- Absolute dispatch-lag median / p95 was 0.43 / 7.59 ms Chromium and 0.41 / 3.22 ms Firefox; maxima were 54.73 and 14.14 ms. Planned 8 ms arrivals are not guaranteed browser deadlines; actual dispatch times are retained and used for dispatch-relative latency.

**Decision:** cooperative cancellation is now qualified at eight readers in Chromium and Firefox for superseded broad scans. It substantially improves the first useful/newest response and drains obsolete bursts much sooner, while preserving all useful-dense completions and revision/root checks. Keep it opt-in and scoped to superseded broad block scans. Do not promote a universal worker policy: sparse-only benefit is indistinguishable from A/A, and Chromium useful-dense p95 is worse in this small clustered sample. No total CPU reduction is established.

The earlier [four-reader run 46593612949](https://github.com/natanelia/zerocopy/actions/runs/46593612949) shows the same obsolete-dense effect. Separate [browser recovery run 46578127834](https://github.com/natanelia/zerocopy/actions/runs/46578127834) already covers four/eight readers, shared and copied attachments, isolated and non-isolated browser contexts, worker termination, partial publication, generation invalidation and checkpoint replay on 1,024 rows. It is correctness evidence, not a 100k copied-fallback performance test. The [output-lifetime run 46496934380](https://github.com/natanelia/zerocopy/actions/runs/46496934380) separately tested eight readers and 100k roads; compact digest capture was rejected because its capture cost outweighed later-phase PSS reductions.

Remaining distinct qualification: WebKit feasibility, and 100k copied/non-isolated fallback latency and memory. Do not repeat Chromium/Firefox shared-memory cancellation or the output-lifetime experiment. No renderer/frame or physical GPU timing was measured. This proof branch changes no production runtime or public API; the workflow is read-only (`contents: read`, `actions: read`), uses no secrets, disables checkout credentials and has a 45-minute job bound. No PR, merge, release, deployment or publication.


## WebKit eight-reader compatibility — Dec 2 SGT

The first WebKit replay, [workflow 46821841973](https://github.com/natanelia/zerocopy/actions/runs/46821841973), ran on proof head `4109aa634cf86bd6a6eda410f55e656c2ee54e3a` with Playwright WebKit 26.6, eight real workers, 100,000 pinned 2025 TIGER/Line Los Angeles roads, two measured rounds plus one warmup, and drain / identical drain A/A / cooperative-cancel arms. The acquired road input and build/source hashes are retained in [artifact 15576317977](https://github.com/natanelia/zerocopy/actions/runs/46821841973/artifacts/15576317977), SHA-256 `552315c6c392c573c52a602b82ac2a7f4786808aec25ff80b554341209e1f2a9`.

**All six measured browser trials completed and reported verified=true.** Each trial completed 864 submitted reader requests, 96 publications and 104 retained-root checks. Across the six trials: 5,184 requests, 576 publications and 624 retained-root checks. All 12 bursts per trial settled with no pending queue entries; all useful-dense queries completed on all eight readers. The cancel arm observed 61 cancellation replies across its eight obsolete-dense bursts, and none in sparse-only or useful-dense controls.

Compatibility-only descriptive medians (8 bursts per kind/arm across two rounds; clustered, not independent performance samples):

| WebKit arm | Obsolete-dense newest / settled (ms) | Sparse-only settled (ms) | Useful-dense settled (ms) |
|---|---:|---:|---:|
| Drain | 257.56 / 322.11 | 64.79 | 398.64 |
| Drain A/A | 242.87 / 306.34 | 64.48 | 411.42 |
| Cancel | 2.05 / 65.57 | 64.40 | 446.88 |

Do not claim a WebKit speedup from two rounds. This run's job status is **failure only because the final harness assertion expected 18 measured runs, while the configured two rounds × three arms correctly produced six**; the failure occurred after all trial-level correctness checks and artifact upload. The assertion did not indicate a browser compatibility failure.

Fixed the harness to assert `rounds * arms.length` and verify exact per-arm round coverage. Also made the workflow rerun when this harness changes. Corrected exact-head run [46827882891](https://github.com/natanelia/zerocopy/actions/runs/46827882891) is in progress on `c453fecaf8faa454da3a66a63776109bf2d0d4dd`; do not aggregate it until it completes and its artifact is independently checked.

Sampled process-tree PSS peaks were 2.43–2.58 GiB across five processes, sampled at 100 ms with no missing samples. The browser, oracle and retained diagnostics are included; this is neither exact peak nor production-only memory. No renderer/frame or physical GPU measurement.

