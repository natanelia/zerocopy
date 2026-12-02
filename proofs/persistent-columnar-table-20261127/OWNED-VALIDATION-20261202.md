# Owned row validation gate — Dec 2 SGT

Parent d630b446d817c2fb10989909dce4c9705383f85a. Single-pass range planning did not demonstrate a standalone end-to-end win; see RANGE-PLAN-20261202.md. Keep its switch off. Dense instrumented capture/owned validation/upsert lookup medians approximately 75/15/31 ms, actual column application ~15.5 ms. Test only redundant internal field validation of boundary-owned copies, not external input validation. Capture still checks every descriptor, exact shape, type, finite numbers, Unicode and canonical zero; private WeakSet membership recorded after capture, no caller-provided trust flag or raw handle. Storage still checks row identity, duplicate operations, deletion existence, key validity, index lookup and capacity; unknown/raw rows take the original full checks. No public API or wire change. WeakSet registration is included in paid time. Proof-only option, not default or general hostile-Proxy security claim.

Same pinned 100k-road trace and projected columnar baseline, same stronger unprojected JSON, six balanced fresh rounds across six arms, baseline A/A, separate instrumented baseline/candidate. Compare full owner/reader latency, capture+validation sum, memory and exact used prefix; preserve 10k/1k geometry, changed length, metadata and singleton controls. New contracts test invalid values, accessors, holes, typed arrays, custom iterator, identity mismatch, duplicates, foreign/read-only handles, retained roots/fork, and raw compiler fallback. Existing tests unchanged. Do not promote on reduced validation alone; require end-to-end improvement above A/A noise without regression. No runtime changes, production PR, merge, deployment or publication. Bounded read-only CI; results pending.

## Completed paired result — Dec 2 SGT

[Run 46792370855](https://github.com/natanelia/zerocopy/actions/runs/46792370855), exact tested head `d6ed5d6b1f030ecd2733ec236bd04b561c884530`, artifact `15561353916`. Node 22, pinned 100k public Los Angeles TIGER/Line roads, two actual worker readers, six balanced fresh rounds per arm, 13 ordered commands, full row/result and retained-root checks. All 36 records were verified; contract suite passed 43 tests. Raw JSONL and input/hash manifest were downloaded and independently summarized.

The important comparison is the captured-validation candidate against the existing columnar implementation, not against JSON:

| 100k road metric | Columnar baseline | Captured validation | Paired result |
|---|---:|---:|---:|
| Full 13-command sequence median | 335.011 ms | 322.195 ms | 0.956×; 6/6 wins |
| 10k equal-length geometry update | 244.953 ms | 231.012 ms | 0.945×; 6/6 wins |
| Sparse 1/32/1k edit subtotal | 45.743 ms | 47.352 ms | 1.016×; 0/6 wins |
| Cold build/seed/worker/first reply | 846.561 ms | 848.085 ms | 0.998×; 3/6 wins |
| Final arena used bytes | 40,280,708 | 40,280,708 | unchanged |

The sequence win is almost entirely the 10k dense update. The 1k geometry, 32 changed-length and 1k metadata steps were respectively 2.4%, 6.5% and 5.5% slower by paired medians. The A/A full-sequence ratio was 0.999×, so the dense 5.5% effect clears the observed A/A drift, but it does not establish a sparse-edit gain. Instrumented phase medians for the 10k update show redundant owned-row validation falling from 10.942 to 3.679 ms; capture, lookup and planning remain substantial. The instrumented values are diagnostic, not the uninstrumented timing result.

Against the JSON control, the overall columnar path still has a separate tradeoff: cold setup 770.017 ms JSON vs 846.561 ms columnar, full edit sequence 322.171 vs 335.011 ms, and final arena prefix 80,841,716 vs 40,280,708 bytes. The roughly 50% smaller arena does not erase the cold-start cost or establish a general latency win. Do not attribute those JSON-vs-columnar differences to the captured-validation switch.

Follow-up [direct-row-capture run 46812421298](https://github.com/natanelia/zerocopy/actions/runs/46812421298) compared a null-prototype/own-property capture variant with the captured-validation baseline. Paired full-sequence ratio was 0.990× but only 3/6 wins; its A/A was 1.000× with 3/6 wins. No repeatable incremental benefit; reject that capture rewrite.

**Decision:** keep captured validation as a proof-only dense-batch optimization; do not make it the default or open a production PR. The current workload shows a dense 10k win but no sparse win and small-batch regressions. The table itself remains an opt-in proof, not a production-ready public storage contract.

**Next serial gate:** run the already-authored per-root revision-3 allocation diagnostic once. It separates scalar-only, same-length array, changed-length array and combined mutations against identical 10k/100k starting roots and checks old/new readers. The workflow was extended to the active branch in commit `e0b950ece92ced9349ae33a6b194e8b1edcd3244`; run `46817092697` is in progress on that exact head. Consume its artifact before selecting a planner change. No production runtime changes, PR, merge, release, deployment or publication.


## Per-root revision-3 allocation attribution — Dec 2 SGT

Consumed [bounded run 46817092697](https://github.com/natanelia/zerocopy/actions/runs/46817092697), exact tested head `e0b950ece92ced9349ae33a6b194e8b1edcd3244`. Both matrix jobs completed successfully: 10k rows (job 143241333903) and 100k rows (job 143241333480). The workflow checked out the exact #100 JSON control `172839f20b24392d96ba21723fd300efa2e5ee8b`, rebuilt WASM/browser, and ran all four independent revision-3 scenarios. It has `contents: read`, no secrets, and only triggers when its own workflow file changes.

Raw artifacts were downloaded and their ZIP SHA-256 digests independently matched GitHub:
- [10k artifact 15573986902](https://github.com/natanelia/zerocopy/actions/runs/46817092697/artifacts/15573986902): `63879bcdc15beb9a21fa6769e5e1a0e5c2c8c97c6cfaaf4ff7ca40633bd009c4`.
- [100k artifact 15573714767](https://github.com/natanelia/zerocopy/actions/runs/46817092697/artifacts/15573714767): `2fded570eb38954570aa8cbbe4e9ed7d262bdd3a970c3dc3f1411e0821f33cb6`.

Each artifact contains the exact tested commit, source/build input hashes and four raw JSONL records. All eight records reported `verified: true` and eight full-root checks. Across the eight size/scenario cases, 64 old/new root digest checks passed, covering owner and attached readers for both schema and JSON snapshots.

### Cumulative arena used-prefix growth

The table reports bytes appended to the arena used prefix for one revision-3 update. Each size changes 1% of its rows (100/10,000 or 1,000/100,000). The JSON arm uses the pinned `SharedMap.setMany` full-row update; the schema arm records allocations by column root.

| Rows | Scenario | Schema bytes | JSON bytes | Schema / JSON | Extra bytes |
|---:|---|---:|---:|---:|---:|
| 10k | Scalar fields | 85,824 | 27,000 | 3.18× | 58,824 |
| 10k | Same-length arrays | 37,632 | 26,868 | 1.40× | 10,764 |
| 10k | Changed-length arrays | 61,496 | 23,032 | 2.67× | 38,464 |
| 10k | Combined | 147,320 | 23,180 | 6.36× | 124,140 |
| 100k | Scalar fields | 852,096 | 284,564 | 2.99× | 567,532 |
| 100k | Same-length arrays | 488,864 | 283,272 | 1.73× | 205,592 |
| 100k | Changed-length arrays | 601,240 | 243,224 | 2.47× | 358,016 |
| 100k | Combined | 1,453,336 | 245,004 | 5.93× | 1,208,332 |

For the 100k combined case, the schema allocation is dominated by independent column/root updates: `quantity` 268,800 B, `active` 268,800 B, `note` 284,800 B, `samples` 255,232 B and `samples.count` 255,232 B, plus presence and values roots. Only 30,304 B is appended numeric payload for 3,788 new values. This points to path/directory copy amplification across columns and variable-length metadata, rather than the numeric payload itself.

**Decision:** this is useful allocation attribution, not a performance win. Every tested schema update appends more arena bytes than the equivalent JSON full-row update, with the gap widening when multiple columns change together. It does not measure update latency, live/reclaimable bytes, RSS, physical memory traffic or whole-application memory. The fixture is deterministic synthetic inventory data (including generated SKU keys), not the real road replay; use the road/browser qualification before drawing application conclusions. The result does not invalidate the separate whole-table footprint result above, which measures a different workload and scope.

The remaining high-value storage question is whether a single mutation transaction can share directory/path work across changed columns without weakening old-root isolation or failure atomicity. Existing packed-range, bounded-patch and leaf-address proofs already show that local metadata packing/staging can save prefix bytes while regressing edit latency; do not repeat those mechanisms or start another CI matrix. Hand this per-root attribution to the serial maintainer as a planner/directory investigation target, then require the real-road mixed trace and retained-root checks before considering integration. No runtime change, PR, merge, release or publication.
