# Paged-table generation rollover — 3 December 2026

**Proof only. No runtime, public API, wire-format, or production change.** This experiment is separate from the serial owner's browser qualification: it measures long-lived append-only arena churn and a full generation rollover after every reader has acknowledged the latest root.

## Hypothesis

The paged table allocates copy-on-write blocks and directory pages in one append-only shared WebAssembly memory. Replacing old snapshots releases their JavaScript root objects, but it does not reclaim the bytes already allocated in that memory.

When an application no longer needs historical roots and every reader has acknowledged the latest publication, it may be cheaper to build the current state into a fresh arena, stop the old reader generation, release the old memory, and attach a new reader pool. This proof measures that tradeoff. It does **not** propose invalidating snapshots that are still retained.

## Workload

- 100,000 real 2025 TIGER/Line Los Angeles County road-centerline records from [pinned artifact 15339676928](https://github.com/natanelia/zerocopy/actions/runs/46334916503/artifacts/15339676928).
- Fixed-width fields: \`left\`, \`bottom\`, \`right\`, \`top\`, \`kind\`, \`active\`.
- 500 sequential revisions, each editing 100 scattered rows in four fields (\`left\`, \`right\`, \`kind\`, \`active\`).
- Four and eight actual Node worker threads. Each worker attaches to one shared memory and keeps only its current root.
- Every publication is acknowledged by every reader before the next revision. Every reader checks a changed row on every revision, checks a full aggregate every 50 revisions, and computes a full final-root digest.
- The owner retains the initial root as a historical correctness control during churn, verifies it is unchanged, then releases it before final memory measurement.

The two arms are paired in alternating order in six measured fresh-process pairs, with one excluded warmup per arm:

- **Control:** continue using the original arena after churn.
- **Rollover:** rebuild the current rows into a fresh arena, stop the old worker pool, drop the old table/publisher/descriptor references, force GC, and attach a new pool through a full handshake.

The rebuild uses the already parsed JavaScript row records and \`ColumnTable.fromRows\`. It performs no JSON encode/decode, but it is a full row scan and allocation into a new memory. This is a conservative proof-only rollover baseline, not an optimized internal block-copy compactor.

## Metrics

Arena accounting is deliberately separate from process memory:

- **Root-reachable bytes:** current root directory, directory pages, and current fixed-width column blocks. Alignment gaps and the reserved arena prefix are excluded.
- **Unreachable used-prefix bytes:** allocated prefix minus root-reachable bytes. This includes obsolete copy-on-write blocks and allocator padding; it is not resident memory.
- **Capacity slack:** WebAssembly memory capacity minus allocated prefix.
- **Process PSS/RSS:** read from \`/proc/self/smaps_rollup\` inside each trial process. Node worker threads share this process and are included. The small orchestration parent is excluded. Samples are taken every 50 ms plus explicit phase checkpoints; the sampled maximum is not an exact peak.
- **Overlap PSS:** a checkpoint after the new arena is built but before old workers and old memory references are released.
- **Post-release PSS:** a checkpoint after old workers exit, old references are dropped, and three explicit GCs run.
- **Latency:** owner mutation, publication, per-reader round trip, group wall, full rebuild, old-generation release/new-pool attach, and first useful query are reported separately. Per-trial p95 values summarize 500 revisions; the six independent process pairs remain the comparison unit.

## Correctness and safety boundary

The proof verifies the owner and every worker against an independent plain-JavaScript row oracle. It checks all 500 publications, every worker's sampled row, periodic full aggregates, and a complete final digest. A retained initial root is checked after churn before it is released. The new generation is verified again by all newly attached workers.

Rollover is allowed only after every old reader has acknowledged the last revision. It deliberately drops old history; it is not valid when undo/redo, queued jobs, delayed workers, or other consumers still require historical roots. Such applications need a checkpoint containing every required root, or must retain the old generation.

This is Node worker-thread evidence, not browser or Bun qualification. The table stores fixed-width bounds and metadata, not variable-length geometry. The edit trace is simulated over real road records, not a production edit trace. PSS/RSS are process measurements; arena counters are allocator measurements. No result should equate the two.

## Reproduction

The bounded workflow uses read-only repository/Actions permissions, downloads the pinned public fixture, runs the small semantic test, then executes six paired fresh-process trials for each reader count.

\`\`\`sh
node --test proofs/paged-generation-rollover-20261203/rollover.test.mjs
node proofs/paged-generation-rollover-20261203/bench.mjs rollover-results-4.json 4 500 100
node proofs/paged-generation-rollover-20261203/bench.mjs rollover-results-8.json 8 500 100
\`\`\`

No secrets, package publication, documentation preview, deployment, merge, or repository settings are involved. Results are evidence for the serial production maintainer only.


## Pinned implementation dependency

The rollover proof carries an isolated byte-for-byte copy of `table-paged-runs.mjs` from paged-table proof commit `c5b26d581ee190ff432401fb639eadd8a4b8d0d8` (blob `c5de6bddaf3923f3f0772c524b62bbeb46389e2a`). The copy is stored beside this proof so the workflow does not depend on another branch's files. The benchmark records its SHA-256 with the other source inputs. This is a proof dependency only; it does not modify the serial browser qualification or production source.
