# Capacity-aware spatial cache admission — Dec 2 SGT

**Proof only.** Parent storage/runtime checkpoint: `d6ed5d6b1f030ecd2733ec236bd04b561c884530`. JSON projection control: PR #100 exact head `172839f20b24392d96ba21723fd300efa2e5ee8b`. No production API, storage format, writer, spatial index layout, or PR change.

## Hypothesis

The indexed query already materializes its candidate ID array. Use that one array to decide whether cache misses can fit in the free entry budget:

`admit = candidateCount <= cacheLimit - currentCacheEntries`

If the candidate set cannot fit, still serve existing hits and load/validate misses, but do not insert those misses or evict useful entries. This is deliberately conservative: it can bypass admission when many candidates are already hits, but it needs no second candidate traversal, no oracle-visible result count, and cannot change query results.

The policy is applied inside the existing query loop. Fixed cached, fixed no-insert and bounded block-scan controls remain unchanged. A duplicate adaptive arm and duplicate no-insert arm estimate run-to-run noise.

## Workload and gates

- Pinned 100k public TIGER/Line Los Angeles County road centerlines, encoded once to the same binary column input for all arms.
- Existing 88-command editor replay: local viewport reads, geometry edits, insert/delete/undo churn, two full-extent validations and post-dense viewport return.
- Actual browser workers and shared typed spatial base; Chromium with 1/4/8 readers and Firefox with 8 readers.
- Six balanced measured fresh-browser rounds per arm, plus one excluded warmup. Arm order rotates.
- Compare cached, no-insert, block scan, adaptive, and duplicate no-insert/adaptive A/A controls.
- Every reader's complete ordered validation tuples, current and retained roots, publication sequence, stale revision rejection, and late replay remain checked by the existing driver.
- Record candidate counts, cache occupancy/free slots, admissions, bypassed misses, evictions, invalidations, hits, and loads. Sampled process-tree PSS is a sample, not exact peak or arena bytes.
- No GPU rendering or physical GPU claim; the replay measures query/worker and application-command timings.

Do not promote from a component test or a single full-extent query. Require adaptive to retain the rare-query cache benefit, avoid broad-query eviction churn, preserve viewport-tail behavior, and improve or remain within A/A noise on the complete command trace. Keep the strongest fixed strategy if the policy does not produce a repeatable whole-workload benefit.
