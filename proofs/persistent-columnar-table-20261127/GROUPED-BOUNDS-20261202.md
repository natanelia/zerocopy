# Grouped road bounds qualification — Dec 2 SGT

## Status

Proof-only candidate, not yet benchmarked. Exact baseline is `6508e2a759923ded158389aa032e20bbf256c64a`; the current branch adds only the grouped-bounds adapter, tests, and replay selection on top of that baseline. The baseline metadata in `road-grid-scale-browser.mjs` is pinned to this commit.

The implementation stores `left/bottom/right/top` as four adjacent Float64 values per row in one private `SharedList`, instead of four independent persistent numeric roots. Other columns, public row objects, query results, schema API, and released runtime remain unchanged. The candidate's block reader copies the grouped bounds into bounded query-local scratch; it does not expose a borrowed view.

## Why test it

Geometry edits co-update all four bounds. One interleaved root may reduce persistent path-copy and root/descriptor overhead for dispersed edits, while potentially making point reads, broad scans, publication, or reader attachment slower. The full application replay must decide; allocation reduction alone is not sufficient.

## Qualification

The dedicated read-only workflow runs the existing real-road browser replay with:

- Pinned 100k 2025 TIGER/Line Los Angeles County input (SHA-256 checked before use).
- Chromium and Firefox, four actual browser workers, six balanced measured rounds plus a warmup.
- Baseline, baseline A/A, grouped bounds, and grouped-bounds A/A arms.
- The complete 88-command edit/viewport trace, two full-extent scans, retained revisions, 48 churn commands, and old/current/late-reader checks.
- Independent complete ordered output checks, owner and worker retained-root digests, publication/revision guards, and both shared and copied attachment behavior.
- Cold build/first answer, owner write, publication, reader attach/index/point/scan, complete command latency, bounds-copy counts, used arena prefix, and sampled process-tree PSS reported separately.

The run is a simulated editor replay on real public road geometry, not a renderer or customer trace. PSS samples are not exact peak or physical shared-memory attribution. Six paired rounds support a bounded screen, not a strong population p95 claim.

## Acceptance and rejection

Accept only if all output/root checks pass, both A/A arms are stable, and grouped bounds gives a repeatable useful end-to-end improvement without material cold, ordinary viewport, dense scan, churn, or memory regressions. Keep the existing separate-root layout if the candidate only improves a component timer or allocation count while hurting the full trace.

Before any production PR, the exact candidate must still pass the full repository CI, cross-runtime contract tests (including Bun), and broader lifecycle/failure/retention checks. No public format/API change, default switch, merge, release, deployment, or publication is authorized by this proof.

## Correctness coverage and known limits

`grouped-bounds.test.mjs` covers row shape, bounds validation, old/forked snapshots, shared/copied attachments, read-only rejection, scalar patching, scan equality, delete/restore, schema signature, and row identity mismatch. The browser replay independently checks complete ordered outputs and retained roots during the larger edit sequence. A dedicated allocator-failure injection test is not yet present; do not claim exhaustive multi-root failure atomicity.

The separate query specialist's selective-geometry-range proof is a different read-scratch hypothesis. Do not duplicate its run; consume its result separately. This candidate is the serial storage-layout experiment.


## Completed browser decision — Dec 2 SGT

[Read-only run 46848585731](https://github.com/natanelia/zerocopy/actions/runs/46848585731), exact tested head `d0a3dff9622d8ac7a083142ff0a0b9b62c2741be`. Both [Chromium job 143347106918](https://github.com/natanelia/zerocopy/actions/runs/46848585731/job/143347106918) and [Firefox job 143347106134](https://github.com/natanelia/zerocopy/actions/runs/46848585731/job/143347106134) succeeded. Raw artifacts: [Chromium 15588720717](https://github.com/natanelia/zerocopy/actions/runs/46848585731/artifacts/15588720717) and [Firefox 15587563740](https://github.com/natanelia/zerocopy/actions/runs/46848585731/artifacts/15587563740). Each engine ran six balanced measured rounds plus one excluded warmup for baseline, baseline A/A, grouped bounds, and grouped-bounds A/A. All 48 measured trials (24 per engine) verified the complete 88-command output and 12 retained roots; the 40-test Node contract suite and both focused grouped-bounds tests passed in each job.

Paired candidate/baseline median ratios (lower is better):

| Metric | Chromium | Firefox |
|---|---:|---:|
| Cold application-to-first result | 0.995 (3/6 wins) | 1.004 (2/6) |
| First reader answer | 1.045 (2/6) | 0.991 (4/6) |
| Sum of all 88 command latencies | 0.997 (3/6) | 0.982 (4/6) |
| Median within-trial command p95 | 1.026 (3/6) | 1.077 (2/6) |
| Sum of owner write phases | 0.858 (4/6) | 1.046 (2/6) |
| Final arena used-prefix growth | 1.000 | 1.000 |
| Sampled edit-phase process-tree PSS | 1.000 | 0.984 |

The full-trace differences are within the same run's A/A drift (baseline A/A ratios 0.992 Chromium and 0.986 Firefox); command-p95 A/A variation is at least as large as the candidate difference. The writer phase improves in Chromium but regresses in Firefox, while first-answer and p95 directions are inconsistent. Arena used bytes are identical. PSS is sampled process-tree memory, not exact peak or production-only memory.

**Decision: reject grouped bounds as a performance optimization.** Correctness passed, but there is no repeatable whole-trace latency or memory gain beyond A/A variation. Do not port this layout into production or repeat this browser matrix. Keep the existing separate bounds roots. This supersedes the pending status above; the earlier failed run 46835431610 remains a fixture-only failure and is not pooled with these results.

No runtime/API/format change, production PR, merge, release, deployment, or publication.
