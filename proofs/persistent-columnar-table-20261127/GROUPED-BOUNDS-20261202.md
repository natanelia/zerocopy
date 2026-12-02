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
