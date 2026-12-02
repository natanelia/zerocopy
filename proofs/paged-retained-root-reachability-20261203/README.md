# Paged-table retained-root reachability accounting

Proof only. This measures **unique arena allocations reachable from retained paged-table roots**. It does not change the table implementation, runtime API, codec, or worker protocol.

## Why

The existing real-road benchmark reports arena used-prefix bytes and page-rounded capacity. Those are useful, but they do not answer how much storage is still needed by the current root versus how much remains reachable only because older snapshots are retained.

This proof walks the exact root, directory-page, and fixed-width column-block addresses in each retained snapshot. It deduplicates identical shared ranges across roots, then compares:

- **latestRootReachableBytes**: bytes reachable from only the newest root;
- **retainedRootsReachableBytes**: unique bytes reachable from the union of all seven roots;
- **historyOnlyReachableBytes**: additional bytes needed by older roots;
- **unaccountedUsedPrefixBytes**: used-prefix bytes not in the reachable-range union (alignment gaps or any unreachable allocations);
- **capacitySlackBytes**: allocated WebAssembly memory capacity beyond the used prefix.

These are logical arena reachability counters, not resident memory, RSS/PSS, or proof that the allocator can reclaim bytes. The arena is append-only. Releasing a root does not physically shrink WebAssembly memory; a compaction/reuse design would be a separate experiment.

## Workload

The script reproduces the paged proof's six edit phases against the pinned public 2025 TIGER/Line Los Angeles County road fixture:

1. one changed right value;
2. 25 metadata-only changes;
3. 25 clustered changes to right, top, and active;
4. 25 scattered changes to the same three fields;
5. 1% scattered edits across all six fields;
6. 10% dense edits across all six fields.

It runs block sizes 256, 1024, and 4096. Each run retains the initial root plus all six successive revisions. Every row of every retained root is checked field-by-field against an independent immutable row history and SHA-256 digest before the report is accepted.

The script includes an exact proof-only copy of table-paged-runs.mjs from commit c5b26d581ee190ff432401fb639eadd8a4b8d0d8. The runtime source is not modified. It does not run the worker/latency benchmark again, and it does not measure the separate SharedMap index arena.

## Reproduction

With the pinned fixture in road-input/:

    node --test proofs/paged-retained-root-reachability-20261203/accounting.test.mjs
    node proofs/paged-retained-root-reachability-20261203/accounting.mjs reachability-results.json 10000 100000

The repository's existing pull-request CI discovers the Vitest accounting test. The full real-road script is run separately against the pinned public fixture artifact. Neither path builds or changes production runtime code, publishes Pages, deploys, or releases packages.

## Interpretation

historyOnlyReachableBytes is the exact additional set of arena ranges that would become unreachable if only the latest root were retained. It is not automatically reclaimable: the current allocator has no free-list or compaction mechanism, and WebAssembly memory capacity does not shrink when old roots are dropped.

Compare this with unaccountedUsedPrefixBytes and capacitySlackBytes; do not label any one of these as process-memory savings. A later memory experiment must measure actual process-tree PSS/RSS separately and preserve equivalent root-retention semantics.
