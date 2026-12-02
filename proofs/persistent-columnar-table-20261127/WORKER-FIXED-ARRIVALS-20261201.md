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
