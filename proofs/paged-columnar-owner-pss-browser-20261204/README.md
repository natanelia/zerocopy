# Owner-inclusive PSS browser sampler diagnostics — 4 December 2026

**Proof only.** This is a diagnostic follow-up to the corrected owner-inclusive browser qualification. It changes only the isolated proof harness and does not change the shared sampler, storage implementation, worker protocol, or PR #99.

## Hypothesis

The earlier run had incomplete samples, but the aggregate count could not distinguish process-exit races from procfs permission/read/parse failures or process-table collection failures. This revision records a bounded reason histogram, per-sample duration and completeness while retaining every sample. It does not filter trials, impute missing values, or claim that missingness is random.

## Workload and controls

The pinned 100k TIGER/Line workload, SharedList control, 256-row paged table, Chromium/Firefox × four/eight DedicatedWorkers, six alternating pairs, warmups, seven retained roots, correctness checks and 100 ms sampling interval are unchanged. The four configurations are rerun together at one exact commit. No old descendant-only PSS result is pooled with this owner-inclusive run.

## Diagnostics

Each incomplete process read is classified as:
- `process-exited-or-missing` — procfs returned ENOENT.
- `inaccessible` — EACCES or EPERM.
- `invalid-read` — invalid read argument.
- `read-error` — other read failures, including malformed/missing PSS fields.
- `owner-not-in-process-table` — root PID was absent from the sampled process table.
- `process-table-error` — `ps` collection failed.

Per sample, retain monotonic elapsed time, wall-clock bounds, sampler duration, discovered process count, incomplete count, bounded failure categories and PSS only when every discovered PID was readable. Per arm, aggregate total/complete/incomplete sample counts, completeness fractions, reason counts and maximum sampler duration. Raw artifacts retain bounded per-sample PID, category, and OS error-code details for failed reads; arm summaries aggregate by category only. Error codes are restricted to short uppercase identifier strings, and process command lines or paths are never recorded.

Completeness is reported, not used as a post-hoc exclusion threshold. Any comparison must show missingness by arm and configuration. If missingness remains asymmetric or concentrated in a trial, memory conclusions remain inconclusive; do not drop that pair after seeing results.

## Reproduction and limits

The workflow pins main and the existing browser proof base, verifies the isolated path inventory and fixture hash, runs the sampler unit/live test, rebuilds WASM/browser outputs, and executes all four configurations. Read-only permissions, no secrets, no deployment or publication.

PSS remains a 100 ms sampled owner-inclusive process-tree attribution from Linux `smaps_rollup`, not an exact peak, not production-only memory, and not allocator reclamation. Sampling itself adds overhead; the recorded duration makes that overhead visible but does not subtract it from PSS. The browser launch and all trial work remain inside the sampling window. The result is diagnostic evidence, not a storage performance promotion.
