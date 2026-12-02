# Adaptive columnar query routing — Dec 2 SGT

## Hypothesis

The completed bounded-block proof shows a clear selectivity crossover: block validation wins for dense result sets, while indexed no-insert is faster for the rarest result sets. A single fixed query strategy is therefore not justified.

This proof adds a conservative, revision-local estimate without decoding rows or allocating candidate IDs. The shared grid carries four active-row counts by road kind. For a query, the estimator bounds base candidates by the smaller of the kind count and the membership count in overlapping cells plus overflow rows; for broad extents where cell enumeration is capped, it uses the per-kind count. Active overlay rows are added without subtracting shadowed base rows, so the estimate may overcount but must never undercount. No estimate is cached across revisions.

The first threshold is `max(256, ceil(rowCount * 0.02)`. Below it, use indexed no-insert; at or above it, use bounded block scan. This is an experimental starting point, not a production policy.

## Arms and workload

- Fixed indexed no-insert and its A/A duplicate.
- Fixed bounded block scan and its A/A duplicate.
- Adaptive route and its A/A duplicate.
- Four actual browser workers, Chromium and Firefox, six balanced rounds per arm.
- 1k, 10k and 100k records from the pinned public Los Angeles TIGER/Line fixture; the 1k input is the first 1,000 rows of the pinned 10k file.
- Existing 88-command editor replay, including two full-extent queries, a wide-area query, edits, deletes, restores and 48 churn commands.
- Full ordered result oracle, owner and retained-reader digests, revision guards, first answer, cold setup, per-reader service/estimate time, complete command time, p95 and sampled process-tree PSS.
- Full-extent readers vary kind and, in the adaptive screen, reviewed-only and minimum-speed filters. The fixed controls receive identical queries.

All arms use the same binary-ingested persistent-columnar snapshot and typed shared grid. This isolates routing; it does not repeat the separate JSON, numeric-list or native Map storage comparison. Those controls remain in the existing architecture proof.

## Correctness requirements

The upper bound must cover the exact index candidate set for base cells, overflow rows, broad extents, moved/inserted overlays, deletions and retained snapshots. A false-high estimate only selects the slower route; a false-low estimate could select a scan path that misses query work, so the estimator is tested against the index candidate oracle. The full result oracle remains independent of the estimator.

## Decision gates

Promote nothing from this proof alone. Accept the route only if it selects indexed reads for sparse queries and block scans for dense queries, reduces complete query/command latency versus both fixed controls across the mixed replay, and does not regress viewport p95, cold first answer or sampled memory beyond A/A variation. Report estimate overhead and selection distribution. If estimates are too conservative or the whole trace does not improve, keep fixed routing and record the blocker.

This is an isolated proof branch. No production API, storage schema, public wire format, PR, merge, release or publication is changed or authorized.
