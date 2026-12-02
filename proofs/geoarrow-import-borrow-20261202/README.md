# GeoArrow canonical metadata borrowing proof — Dec 2 SGT

## Scope

This proof starts from the exact draft #99 head `768d9f059648a83e54fe9851a9f962fb17d45baa`. It does not modify #99 or production runtime code.

The current importer can borrow a contiguous shared XY coordinate buffer, but always allocates normalized Int32 offsets and, when present, a normalized validity bitmap. The proof-only candidate borrows those metadata views only when all of the following hold:

- One unsliced record batch, with row offset zero.
- Exact Int32 offsets of length rows + 1, backed by SharedArrayBuffer, byte offset zero, and starting at zero.
- Interleaved Float64 coordinates backed by SharedArrayBuffer, with no coordinate slice.
- Null rows, if any, own no hidden child span; the existing validity bitmap is already row-aligned and canonical.
- The caller did not request `copy: true`.

The candidate repeats the importer's schema, metadata, offset, validity, and coordinate-range checks. It creates the same coordinate view as the baseline. Only the offsets and optional validity backing allocations are removed. Slices, LargeList, separated axes, ordinary ArrayBuffer inputs, hidden null spans, empty batches, and explicit copies fall back to the existing importer.

## Important compatibility constraint

Borrowing offsets and validity changes aliasing: mutating the source Arrow metadata buffers after import changes the borrowed result, whereas the current importer returns detached normalized metadata arrays. The proof includes a test that demonstrates this difference. This is safe only under an explicit read-only source-buffer lifetime contract (or a future explicit opt-in); the current `copy: false` comment primarily describes shared coordinate borrowing. Do not port the candidate as a default behavior without resolving that API contract.

## Workload and measurements

The proof packs the pinned 100k Los Angeles County TIGER/Line road fixture through `packLineStringsXY`, then starts four and eight actual Node worker threads. Each worker constructs its own Arrow table over the same SharedArrayBuffer-backed input, then alternates baseline and candidate imports for 20 measured rounds with A/A arms. It reports:

- Cold worker startup and per-worker Arrow table construction.
- First import and warm import times.
- Per-worker import median/p95 and concurrent group wall median/p95.
- Paired candidate/baseline ratios and baseline/candidate A/A drift.
- Exact newly retained output backing bytes, counted by unique ArrayBuffer identity.
- Node process memory usage before/after as context only; it is not peak RSS/PSS.

The real road fixture has no null geometries, so the main memory comparison measures offsets only: 400,004 bytes per reader per attachment. The small correctness tests separately exercise validity borrowing with null rows. No RSS or PSS savings are inferred from arena/backing-byte counts.

## Validation

The bounded proof workflow is read-only (`contents: read`, `actions: read`), uses the existing pinned public-road artifact, and has no secrets, Pages preview, release, or deployment steps. It runs the focused GeoArrow contract tests plus the proof-specific guard/alias tests and worker qualification.

## Decision

Pending exact-head CI. A useful result requires the candidate latency difference to exceed A/A drift, all retained roots and complete offset values to match, and the measured backing-byte reduction to justify the read-only aliasing constraint. If the latency result is within noise, treat this only as a precise allocation bound and do not propose a production change.
