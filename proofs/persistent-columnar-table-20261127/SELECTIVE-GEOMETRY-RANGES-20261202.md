# Selective geometry range reads — Dec 2 SGT

Isolated read/query proof branch from packed-schema evidence head `6508e2a759923ded158389aa032e20bbf256c64a`: `proof/columnar-selective-geometry-ranges-20261202`. No production storage files, public API, format, or serial-maintainer branches are changed.

## Hypothesis

The current broad column scan copies an 8,192-value geometry lookahead window when the first matching road falls outside the previous window. For sparse result sets this can copy far more coordinate values than the query actually validates. A narrow alternative copies only the matched row's exact geometry into the same reusable scratch buffer. Dense blocks may still benefit from the existing window. The adaptive proof selects exact copies when a block's matched-row density is below 12.5%, otherwise keeps the window.

This changes only proof-private query scratch behavior. Geometry ranges, row identity, bounds validation, tuple shape, sorting, result ownership, snapshots and worker publication remain unchanged. It does not claim zero-copy: both modes copy into query-local scratch.

## Qualification plan

- Pinned public 2025 TIGER/Line Los Angeles County road input from acquisition run 46334916503; verify both 10k and 100k SHA-256 values before use.
- 1k is a deterministic every-tenth-row sample of the pinned 10k file, reindexed to dense surrogate IDs; label it as a sample, not an independent source extract.
- Four actual Node 22 worker threads query all four road kinds on full-extent scans. The same 12-step edit/viewport workflow retains old roots and applies geometry and metadata edits. Local viewport queries continue through the existing index path; index-update behavior is held identical across arms so this proof isolates broad-scan geometry reads.
- Five arms: pinned JSON `valuesView` control, columnar 8,192-window baseline, identical columnar A/A, exact-per-row geometry copies, and per-block adaptive exact/window copies.
- Ten fresh-process rounds per size with cyclic and reverse arm order. The three full-extent queries exercise sparse, medium and dense kind selectivity; other steps retain local indexed viewport queries.
- Verify every full result against the independent Map oracle, owner and worker retained roots, forked roots, revision guards, points and selected full rows. Keep query service time, complete command/round trip, cold build/seed/worker/first reply, copy counts, typed scratch bytes, cumulative arena used prefix and sampled process RSS separate.
- `geometryValuesCopied` counts values copied into scratch; `geometryValuesUsed` counts values consumed by validation. Their ratio is copy amplification, not physical DRAM traffic. `scratchBytes` is typed-array capacity, not process memory. `arenaUsedPrefixBytes` is cumulative used prefix, not live/reclaimable bytes. RSS is sampled after steps, not an exact peak.
- This first gate is Node worker qualification only. Browser qualification follows only if a repeatable improvement survives A/A and whole-command checks; do not duplicate the completed browser/WebKit lane.

## Initial harness correction\n\nThe first bounded run completed the WASM/browser builds and all 33 selected contract tests, then stopped before timing because the inherited spatial-projection replay assumed at least two active rows in every metadata batch. That assumption is not guaranteed by the deterministic 1k sample. The range-read replay now disables that unrelated projection-specific query rewrite; metadata-only index intent remains, and all four readers are still verified. No performance trial completed in the first run.\n\n## Decision gates

Do not promote from copy-volume reduction alone. Require exact result equality, all retained/fork checks, no cold or local-viewport regression, and repeatable paired query and whole-command gains beyond A/A variation. Report median and descriptive nearest-rank p95 across the ten rounds; do not overstate tail confidence. If exact copies lose on dense queries or adaptive adds too much second-pass overhead, keep the existing window path.

No PR, production change, merge, release, deployment, or publication is authorized by this proof.
