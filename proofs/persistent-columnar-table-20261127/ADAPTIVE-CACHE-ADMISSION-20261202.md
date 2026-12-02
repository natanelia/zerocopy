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


## Completed real-road browser qualification and decision — Dec 2 SGT

[Corrected run 46809873152](https://github.com/natanelia/zerocopy/actions/runs/46809873152), exact proof head `45a240eccdc14725f4d21f7eefc331238381ddf4`. The first attempt (46809657864) stopped at a test assertion before timing; no samples from it were used. The corrected run passed all four jobs: Chromium 1/4/8 readers and Firefox 8 readers. Each job pinned the 100k 2025 TIGER/Line Los Angeles County road input by SHA-256, checked out exact #100 control `172839f20b24392d96ba21723fd300efa2e5ee8b`, built WASM/browser, passed the focused contract suite and completed the balanced browser replay. Node 22, Bun 1.4.2, Chromium 153 and Firefox 155. Raw artifacts: [Chromium 1](https://github.com/natanelia/zerocopy/actions/runs/46809873152/artifacts/15570118127), [Chromium 4](https://github.com/natanelia/zerocopy/actions/runs/46809873152/artifacts/15570603220), [Chromium 8](https://github.com/natanelia/zerocopy/actions/runs/46809873152/artifacts/15571011989), [Firefox 8](https://github.com/natanelia/zerocopy/actions/runs/46809873152/artifacts/15571835232).

Six measured rounds per arm plus one excluded warmup, six arms, 88 commands per trial, 144 measured arm-trials. All measured trials passed the independent complete ordered-output oracle and three retained-root checks per reader (2,268 reader/root checks total). The 24 first-measured late-reader replays each checked 89 requests, rejected both mismatched publication/revision cases, and rechecked retained roots. The workflow is proof-only with `contents: read` and `actions: read`; no secrets or publishing step.

### Cache behavior

The policy does what it was designed to do. At the first full-extent validation, each 8-reader round had two 229-candidate and two 502-candidate readers; those smaller sets were admitted (158 and 493 new entries per reader respectively). The 7,362- and 91,907-candidate readers were bypassed because their candidate sets could not fit the free budget. Across six measured rounds this produced 7,812 admissions and **zero evictions** for the 8-reader arm (3,906 admissions / zero evictions at four readers). The no-insert control admitted zero; the always-admit arm churned more than 2.2 million entries through evictions across the two full-extent steps at eight readers. At the repeated full-extent step, the small sets were already cached, so adaptive made no new admissions.

### End-to-end result versus fixed no-insert

The table shows the median sum of all 88 edit/query command latencies per trial. The ratio is the median of six paired adaptive/no-insert ratios (lower is better).

| Browser / readers | Adaptive ms | No-insert ms | Paired ratio | Adaptive wins |
|---|---:|---:|---:|---:|
| Chromium / 1 | 894.39 | 931.68 | 0.967 | 4/6 |
| Chromium / 4 | 1,187.39 | 1,187.99 | 1.007 | 3/6 |
| Chromium / 8 | 1,571.88 | 1,586.35 | 1.003 | 3/6 |
| Firefox / 8 | 1,703.99 | 1,700.10 | 1.002 | 3/6 |

This is not a repeatable whole-trace gain. Whole-trace paired p95 command ratios were 1.010 / 0.974 / 0.989 / 0.854, with 3/6 / 4/6 / 3/6 / 5/6 wins. Duplicate A/A arms showed comparable or larger p95 variation, so do not interpret the Firefox p95 ratio as a policy effect. Cold application startup and first useful reply had no consistent direction. The bounded block-scan arm remained faster on this dense replay, but its sparse-query and post-dense viewport tradeoffs are already covered by the existing block/query qualification; this run does not justify another block-scan matrix.

All arms ended with the same arena-used count (41,707,476 bytes). Sampled process-tree PSS moved in both directions across active edit and verification phases; it is not an exact peak and showed no consistent memory benefit. No GPU rendering or frame timing was measured.

### Decision and coordination

**Do not promote adaptive cache admission as a performance optimization.** It preserves small-result cache entries without evicting existing entries, but the measured 88-command workload did not show a repeatable latency, p95, startup or memory improvement over fixed no-insert. Keep this as a proof-only policy option; reconsider only if a real workload demonstrates frequent reuse of these small result sets and the reuse benefit exceeds the admission bookkeeping.

The worker lane's [fixed-arrival browser qualification 46812829775](https://github.com/natanelia/zerocopy/actions/runs/46812829775) was still in progress at review time. Do not start another overlapping browser qualification; consume that result before selecting any further whole-application read-path experiment. The existing query-lane selectivity-routing note remains a hypothesis, not an implementation approval. No runtime change, PR, additional CI, merge, publication or release from this decision.
