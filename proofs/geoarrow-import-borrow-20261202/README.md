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

Borrowing offsets and validity changes aliasing: mutating the source Arrow metadata buffers after import changes the borrowed result, whereas the current importer returns detached normalized metadata arrays. The proof includes a test that demonstrates this difference. This is safe only under an explicit read-only source-buffer lifetime contract (or a future explicit opt-in). The current public `docs/geometry.md` also explicitly says the importer rebuilds row offsets and the validity bitmap for each batch, so making these buffers borrowed by default would change a documented behavior, not just an internal detail. Do not port the candidate as a default behavior without resolving that API contract.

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

## Completed qualification — Dec 2 SGT

[Read-only run 46859983011](https://github.com/natanelia/zerocopy/actions/runs/46859983011) passed at exact proof head `7c7e4bfaea0f9ba04b0ac138ce265671bd0be514`. It starts from the exact draft #99 runtime head `768d9f059648a83e54fe9851a9f962fb17d45baa`; the proof changes no runtime files. The workflow built WASM and browser bundles, ran the existing `geoarrow.test.ts` contract suite, ran the proof-specific guard/alias tests, then ran the 4/8-reader qualification. The raw artifact is [15592629523](https://github.com/natanelia/zerocopy/actions/runs/46859983011/artifacts/15592629523); its embedded commit file matches the tested head and its source hashes were retained.

Pinned input: 100,000 Los Angeles County roads, 1,178,430 vertices, 67,003,317 JSON bytes, 400,004 offset bytes and 18,854,880 coordinate bytes. The fixture has no null rows, so the worker timing/memory comparison covers offsets only. Packing the roads once took 101.64 ms. Each of four/eight actual Node worker threads built its own Arrow table over the same shared input, then alternated the existing importer against the proof-only canonical borrower for 20 measured rounds with baseline/candidate A/A arms (80/160 worker samples per arm).

| Readers | Worker import median, baseline → candidate | Worker import p95 | Paired candidate/baseline | Concurrent group wall median | Group wall p95 |
|---:|---:|---:|---:|---:|---:|
| 4 | 1.107 → 0.728 ms | 1.144 → 0.746 ms | 0.652 (20/20 wins) | 1.610 → 1.233 ms | 1.809 → 1.766 ms |
| 8 | 1.119 → 0.729 ms | 2.654 → 1.868 ms | 0.651 (20/20 wins) | 3.246 → 2.465 ms | 4.519 → 3.521 ms |

The A/A paired ratios were 0.999 (baseline) and 1.002 (candidate) with four readers, and 0.998/0.998 with eight. The median worker-import improvement is well outside the observed A/A drift. The group-wall improvement is smaller but also won 18/20 and 20/20 paired rounds respectively. These are importer timings, not application first-query or frame latency. Worker startup/table construction was 169.82/352.35 ms group wall and 3.46/5.27 ms table-build median for four/eight readers; those common setup costs are not attributed to the candidate.

**Exact retained backing-byte result:** each baseline import retains one detached 400,004-byte offsets buffer per worker. The candidate's offsets alias the canonical shared input and add zero offset backing bytes. With four/eight readers that is 1,600,016/3,200,032 bytes avoided across retained imports. The test retains both baseline and candidate roots per reader and verifies every offset; the extra bytes reported are the baseline copy only. The main road fixture has no validity bitmap. Separate proof tests exercise canonical nullable validity borrowing, and verify fallback for slices, hidden null child spans, ordinary ArrayBuffer inputs and explicit `copy:true`.

No process-memory saving is inferred. The Node `memoryUsage()` before/after values are context only, not paired RSS/PSS or a peak measurement. This job used Node worker_threads, not browser DedicatedWorkers; the WASM/browser bundles built, but this was not a browser runtime test or full repository suite.

## Decision and handoff

**Promising, narrowly qualified opportunity; not production-ready.** Canonical offset borrowing removes one deterministic 400,004-byte metadata allocation per worker and improves this import micro-workflow with stable A/A controls. However, it changes observable aliasing: mutating the source offsets or validity bitmap after import changes the borrowed result, while the existing importer returns detached normalized metadata arrays. The proof explicitly demonstrates that difference. The current `copy:false` behavior should not silently acquire a broader aliasing contract.

Do not port this as the default importer behavior. Chromium and Firefox DedicatedWorker qualification now passes with retained old/current roots, but this is still a proof-only candidate. The serial maintainer can consider an explicit opt-in or a separately approved read-only source-lifetime contract, while preserving the existing normalization path for slices, IPC buffers, separated axes, hidden null spans and `copy:true`. Remaining production gates are: a deliberate API/lifetime contract (the proof currently demonstrates source-mutation aliasing rather than rejecting it), an actual Arrow IPC fallback test, Node and Bun runtime contract coverage, full application attach plus first-actionable-query latency, process-tree PSS/peak-memory measurement, and WebKit/Safari qualification if a compatible worker harness becomes feasible. No production PR or runtime change is proposed by this evidence lane.

The proof workflow is read-only (`contents: read`, `actions: read`), has no secrets or publication/deployment steps, and browser qualification runs only when `browser-trigger.txt` is deliberately changed. README updates do not trigger CI.


## Browser DedicatedWorker qualification — Dec 2 SGT

[Read-only run 46874677865](https://github.com/natanelia/zerocopy/actions/runs/46874677865) passed at exact proof head `d2f0fa2a066b5a7d087c2fd236b91ada4e709fdd`. It built the WASM and browser bundles, then served the proof through Vite with COOP/COEP headers and `crossOriginIsolated === true`. Playwright ran Chromium 153.0.8010.12 and Firefox 155.0 on Linux, each with four and eight actual DedicatedWorkers. The workers shared the same pinned road buffers; each built its own Arrow table and alternated the production importer against the proof-only canonical borrower for 20 measured rounds, with separate baseline/candidate A/A arms. The test also retained both old roots, published a new immutable road revision, imported the new root, and rechecked all old offsets and coordinate identity.

The fixture is unchanged: 100,000 Los Angeles County roads, 1,178,430 vertices, 67,003,317 JSON bytes, 400,004 offset bytes and 18,854,880 coordinate bytes. It has no null geometries, so the browser allocation comparison covers offsets only.

| Browser | Readers | Worker import median, baseline → candidate | Worker import p95 | Paired candidate/baseline (wins) | Concurrent group wall median | Group wall p95 | Paired group ratio (wins) |
|---|---:|---:|---:|---:|---:|---:|---:|
| Chromium | 4 | 0.583 → 0.285 ms | 1.170 → 0.310 ms | 0.477 (20/20) | 1.375 → 0.912 ms | 1.815 → 1.080 ms | 0.623 (20/20) |
| Chromium | 8 | 0.605 → 0.275 ms | 2.925 → 0.320 ms | 0.308 (20/20) | 2.565 → 1.717 ms | 6.540 → 3.630 ms | 0.660 (20/20) |
| Firefox | 4 | 2.100 → 1.700 ms | 2.960 → 2.700 ms | 0.808 (17/20) | 2.550 → 2.150 ms | 3.740 → 3.420 ms | 0.838 (18/20) |
| Firefox | 8 | 2.080 → 1.700 ms | 4.720 → 4.180 ms | 0.827 (18/20) | 5.100 → 4.190 ms | 6.880 → 5.680 ms | 0.831 (18/20) |

The A/A paired worker-import ratios were 0.996/1.004 and 0.995/1.004 for Chromium at four/eight readers, and 0.983/1.000 and 1.002/1.000 for Firefox. The candidate's median improvement is materially larger than the observed A/A drift. Group-wall medians also improved in most or all paired rounds. The p95 figures above are the observed tails, not confidence intervals.

Worker startup and per-worker Arrow table construction are separate costs: Chromium startup wall was 151/252 ms and table-build median 3.53/6.05 ms for four/eight readers; Firefox was 180/329 ms and 2.97/3.54 ms. These setup costs are not attributed to metadata borrowing. The measured gains apply to the importer stage, not total application first-preview latency.

**First useful read:** after each import the worker calls `lineStringViewXY` for a selected road and verifies the returned view points into the correct coordinate buffer. The individual call is below the timer's useful resolution (median 0 ms, p95 0.005 ms in Chromium and 0.020 ms in Firefox). It is a functional check only; no query-latency improvement is claimed.

**Retained backing bytes:** the baseline retains one detached 400,004-byte offsets buffer per reader; the candidate's offsets alias the shared source and add zero offset backing bytes. That is 1,600,016 bytes with four readers and 3,200,032 bytes with eight. After publishing the new revision, each worker retained three roots (old baseline, old candidate, new candidate); every old offset was rechecked and the old/new first coordinate values remained distinct. These are exact typed-array backing-byte counts, not resident memory. No process RSS/PSS or peak-memory measurement was made.

Raw artifacts: [Chromium 15600555704](https://github.com/natanelia/zerocopy/actions/runs/46874677865/artifacts/15600555704) · [Firefox 15600441539](https://github.com/natanelia/zerocopy/actions/runs/46874677865/artifacts/15600441539). Each contains the raw paired samples, commit, source hashes, browser/runtime versions, startup and retained-root checks.

WebKit was attempted twice, including a direct same-origin module-worker URL, but Playwright WebKit failed to load the worker with an access-control error before candidate execution. No WebKit/Safari compatibility conclusion is possible. The bounded workflow is now limited to Chromium and Firefox; it is read-only, has no secrets, and runs only when the dedicated browser trigger file is intentionally changed.
