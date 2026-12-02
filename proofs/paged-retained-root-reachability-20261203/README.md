# Paged-table retained-root reachability accounting

Proof only. This measures unique arena allocations reachable from retained paged-table roots. It does not change the table implementation, runtime API, codec, or worker protocol.

## Why

The existing real-road benchmark reports arena used-prefix bytes and page-rounded capacity, but not the exact union of allocations still reachable from retained roots.

This proof walks the root pointer array, directory pages, and fixed-width column blocks for each snapshot. It deduplicates shared ranges across roots and reports:

- Current-root reachable bytes: the unique ranges needed by only the newest root.
- Retained-root reachable bytes: the union of ranges needed by all retained snapshots.
- History-only reachable bytes: additional ranges needed by older roots.
- Unaccounted used-prefix bytes: alignment gaps or any allocation not reachable from the retained roots.
- Capacity slack: WebAssembly memory capacity beyond the arena used prefix.

These are logical arena reachability counters, not RSS/PSS or a promise that the allocator can reclaim memory. The arena is append-only. Dropping old roots does not shrink WebAssembly memory.

## Workload and an important benchmark correction

The proof replays the six original edit phases on the pinned public 2025 TIGER/Line Los Angeles County road fixture, then adds a seventh, uniformly distributed 10% edit. It tests block sizes 256, 1024, and 4096, retaining the initial root plus all seven revisions (eight roots).

The original one-percent and dense phases use a stride of floor(n/2)+1. For even row counts, that sequence alternates between two narrow windows; it is not a uniform scatter. At 100k rows, the original 10% dense phase touched only 80/391 blocks at 256 rows/block, 22/98 at 1024, and 6/25 at 4096. The added uniform-dense phase uses a coprime stride near 0.618n and touches every block at all three sizes. This distinction materially changes copy-on-write retention.

## Results

Local execution: Node 22.16.0. The exact source snapshot is from paged proof commit c5b26d581ee190ff432401fb639eadd8a4b8d0d8. Fixture SHA-256 values are recorded in reachability-results-node-22.16.0.json.

At 100k rows, after all eight roots are retained:

| Block rows | Used prefix | Capacity | Current root | All roots | History-only |
|---:|---:|---:|---:|---:|---:|
| 256 | 7.63 MB | 8.00 MiB | 3.41 MB | 7.63 MB | 4.22 MB |
| 1024 | 7.78 MB | 8.00 MiB | 3.40 MB | 7.78 MB | 4.38 MB |
| 4096 | 8.18 MB | 8.00 MiB | 3.40 MB | 8.18 MB | 4.78 MB |

The 8.18 MB used prefix for 4096 rows/block is still below the 8 MiB capacity. The original two-window dense phase alone ended at 4.22 MB, 4.38 MB, and 4.78 MB respectively. The added uniform-dense revision exposes the cost of touching all blocks.

At 10k rows, final used prefix was 0.81 MB, 0.96 MB, and 1.50 MB for block sizes 256, 1024, and 4096 respectively. The larger blocks amplify the cost of the earlier sparse edits even before the uniform-dense phase.

Across all configurations, every row of every retained root was checked field-by-field and by SHA-256. The unaccounted used-prefix remainder was only 8–28 bytes, consistent with allocator alignment gaps. This is a logical allocation accounting result, not a process-memory measurement.

## Reproduction

With the pinned fixture in road-input/:

    bun run test -- proofs/paged-retained-root-reachability-20261203/accounting.test.mjs
    node proofs/paged-retained-root-reachability-20261203/accounting.mjs reachability-results.json 10000 100000

The repository's existing PR CI discovers the Vitest accounting test. Local Node's built-in test runner also passed the equivalent focused assertions. The full real-road accounting script passed locally on Node 22.16.0. The repository's Bun/Vitest CI has not yet been observed for this draft PR.

## Interpretation and limits

History-only reachable bytes are the exact extra arena ranges required by older roots. They are not automatically reclaimable: the current allocator has no free-list or compaction mechanism. Capacity slack is reserved arena capacity, not resident-memory savings.

The script measures only the paged table arena. It excludes the separate SharedMap index arena, JS object memory, and process-tree RSS/PSS. No latency or whole-application performance improvement is claimed. The memory result suggests smaller blocks are better for this specific retained-history workload, but production block-size selection still needs matched worker latency and query measurements.
