# Query qualification handoff: bounded immutable delta pages — 2026-12-01 SGT

Consume serial maintainer's completed [run 46642949159](https://github.com/natanelia/zerocopy/actions/runs/46642949159) at [exact source 1d35f527177e7d008ef58dc0f549e34e680a4cf4](https://github.com/natanelia/zerocopy/blob/1d35f527177e7d008ef58dc0f549e34e680a4cf4/proofs/persistent-columnar-table-20261127/delta-pages.mjs). Live main 84ad23a76ee197f45cbc7316017f28b5bbe93d6c; reviewed current active PR list, #99/#100 discussion and proof heads; #100 has completed Bun evidence in its Nov 27 comment but remains subject to independent review/publication gates. Existing leaf-address staging rejected; sparse browser isolation cancelled (worker lane owns follow-up). No duplicate execution, changes to serial branch, or production changes.

## Evidence

All four jobs succeeded: Node 10k 142626581498, Bun 10k 142626581903, Node 100k 142626581952, Bun 100k 142626581900. Parse each job log's JSON records containing `"verified":true`: 18 trials per cell, six rounds with split/A-A/delta arms, 72 total trials and 1,512 reported root digest comparisons. Exact reproduction: select each arm and sort by round; for every trial sum the mean of the two reader pointMs (or scanMs) across edits[0..13]; for command subtotal sum edits.commandMs + drain.drainMs + drain.totalMs. Write subtotal sums edits.writeMs + drain.drainMs. Growth = finalBytes - initialBytes. Compare same round before taking median ratios. No exclusions. Correctness includes owner retained roots, first/last shared worker roots and one copied attachment; no claim that all retained roots were rechecked by each worker. Synthetic fixed-width numbers, not keyed real road objects.

| Runtime / rows | Point subtotal split → delta (ms) | Median paired delta/split (A/A) | Scan subtotal split → delta (ms) | Command subtotal incl. drain split → delta (ms) |
|---|---:|---:|---:|---:|
| Node 10k | 22.566 → 41.913 | 1.900 (.917) | 3.938 → 7.554 | 53.101 → 79.461 |
| Bun 10k | 4.137 → 12.581 | 2.986 (1.140) | 6.286 → 5.947 | 30.990 → 51.302 |
| Node 100k | 21.385 → 39.397 | 1.745 (.913) | 42.652 → 40.011 | 137.655 → 159.148 |
| Bun 100k | 5.728 → 13.393 | 2.340 (.999) | 24.438 → 32.639 | 73.669 → 94.019 |

Point and full command subtotals lose all 24 matched rounds each. Write subtotal including drain loses 22/24, so even hypothetical free reads do not establish a write advantage. Marginal medians are not paired effect estimates. At 10k arena growth is 507,136 → 499,632 bytes (-1.48%), at 100k 4,279,040 → 4,303,856 (+0.58%), identical within cells. Sampled process RSS median increases in every cell; not exact peak, live arena or isolated worker memory. No reliable application p95 estimate with 14 heterogeneous commands per trial.

## Where the point cost appears

Group the exact same edit steps in each arm by the number of outstanding pages in the delta arm. Within each trial average both workers and selected steps, then take six matched delta/split ratios; A/A is the same calculation on the independent duplicate baseline.

| Runtime / rows | No pages (steps 5,9,10) | 1 page | 2 pages | 3 pages | 4 pages (steps 4,14) | 4 pages A/A |
|---|---:|---:|---:|---:|---:|---:|
| Node 10k | .910 | 1.442 | 1.694 | 2.384 | 2.967 | 1.243 |
| Bun 10k | 1.208 | 1.611 | 3.879 | 3.429 | 7.134 | 1.010 |
| Node 100k | .812 | 1.543 | 1.925 | 2.254 | 2.612 | .941 |
| Bun 100k | .573 | 1.761 | 4.244 | 4.512 | 4.591 | 1.076 |

All nonzero page cohorts lose 6/6 in each runtime/size; at 100k four-page average point batches are Node 1.819 → 4.490 ms, Bun .264 → 1.336 ms. Cohorts are descriptive, confounded by edit content/order/JIT; they are not a controlled page-count sweep. `point()` binary-searches each page separately for every requested field, using persistent list .get() at each midpoint. A miss on four pages means up to 16 page searches per four-field row. That repeated traversal is a concrete candidate for attribution, not an experimentally isolated cause. The current query also copies full delta page payloads for the scan immediately before point reads; those copies are discarded rather than reused.

## Decision

Reject this overlay as the default, including for query-heavy applications. Do not optimize a rejected architecture just to rescue its point microbenchmark: the complete drained workload fails and allocation savings disappear at 100k. If serial later identifies a real, sparse-write-heavy workload where bounded immutable pages materially reduce retained bytes, qualify an independently owned per-revision page projection against this version and split baseline: decode each page once, resolve newest values independently per field, share row lookup across all requested fields, bound cache lifetime to exact immutable root/arena identity (not revision number alone), and test shared/copy readers, sparse misses, repeated row/field updates and folds. Account for projection construction, repeated versus first query, extra per-worker resident memory, drain costs, stale roots, and full oracle checks. Do not put this on the production path without a demonstrable whole-workflow win. Prefer existing hardened columnar layout and selective read path; no new CI or competing proof necessary now. Notes-only path audited against all nine workflows on this branch. No merge, release, deployment or preview.