# Spatial-equivalence read qualification — Dec 2 SGT

## Hypothesis

The worker-local spatial index stores only `id/left/bottom/right/top/active/kind`, but its query cache stores full rows and validated query values. The current refresh path calls `index.upsert` for every changed ID. That removes and reinserts cell membership, creates a shadow overlay row for shared-base readers, and invalidates the cached full row even when only non-spatial fields changed.

A proof-only candidate stages the same checked spatial projection, compares it with the current indexed projection, and skips membership mutation when equivalent. It still invalidates the full-row query cache for every changed ID. Geometry edits that preserve bounds are also eligible; changes to bounds, kind, active state, insertion and deletion must still update membership.

## Isolation and controls

- Base: `066df55b9d5ed8a8b20d2d7fd63d8d2e62962085`.
- No production runtime, public API, wire format or storage-schema changes.
- Pinned 100k public Los Angeles County TIGER/Line road input, two actual Node workers, same 13-step sparse editor trace and full independent row/query oracle.
- Four arms: projected columnar baseline, baseline A/A, equivalent-membership candidate, candidate A/A.
- Twelve balanced fresh-process rounds per arm (48 trials total), with each arm appearing three times in every order position. Existing JSON `getView`/projection and native controls remain in the prior read qualification; this screen isolates the index refresh decision.
- Cold build, attach, owner write, index refresh, query, point reads, full-root digests, sampled RSS, overlay/shadow rows, cache invalidations and per-arm phase timings remain separately reported.
- Contract tests cover metadata and geometry changes with unchanged bounds, cache invalidation, spatial changes, active transitions, insert/delete, identity mismatch and duplicate IDs.

## Acceptance

Promote only if candidate end-to-end and index-phase gains beat baseline A/A drift, while full query outputs, current/retained roots, cache freshness and overlay semantics remain correct. Any cache-staleness failure, meaningful spatial-change regression, or no improvement over A/A rejects the candidate. This is a bounded Node-worker screen, not browser, customer-trace, GPU or production-memory evidence.

Status: implementation and focused contracts added; bounded CI result pending.
