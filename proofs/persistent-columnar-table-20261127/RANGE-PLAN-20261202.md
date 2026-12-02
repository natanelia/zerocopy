# Single-pass sparse range planning — Dec 2 SGT

Parent b63704351570bf25e54bd9bffb2736e78424e2f0; prior spatial qualification 46766335803. Keep the accepted columnar spatial projection, strongest unprojected JSON membership control and metadata patch intent. The remaining measured geometry command gap is 46.151 vs 35.426 ms, writer 29.773 vs 8.251 ms. Test the mutation specialist's source-audited removal of duplicate range-count reads, not a presumed speedup.

Proof-only switch inside the owned schema boundary: when planning a packed sparse/mixed edit, stage only changed-length/new payloads, accumulate checked lengths and fill exact typed arrays before any persistent writes. Reuse the known count mismatch instead of reading it again. Preserve original full-row capture/validation, canonical numbers, original bulk fresh path, and existing roots. No public API or format change. New tests compare mixed updates, null/empty, reused slots, multiple numeric arrays, invalid input, signed zero, bulk insertion and retained reader roots.

Six arms, six balanced fresh-process rounds (36 trials), 100k public roads and two real shared Node readers: strongest JSON, projected columnar baseline, candidate, baseline A/A, separate matched baseline/candidate instrumented arms. Instrumented results are diagnostic, not substitutes for uninstrumented end-to-end results. Compare paid sizePayloadMs + planMs, writer and total command, sampled process RSS and arena used bytes. Step 5 adds 10% dispersed same-length geometry, step 7 keeps 1%, step 8 adds 32 changed-length rows, step 2 remains a singleton length change; existing metadata, restore, insertion, deletion, no-op and retained fork checks remain. New trace differs from previous proof; compare only within run. No inferred speedup from traversal counts. Require exact full-root and query checks, no meaningful dense/changed-length or memory regression. Browser and long-lived churn remain outstanding. A/A and profile overhead reported separately.

No production changes, PR, merge or publication. Bounded read-only qualification runs actual syntax, WASM build and contracts; results pending.

## Completed decision — Dec 2 SGT

[Run 46784069580](https://github.com/natanelia/zerocopy/actions/runs/46784069580), exact head d630b446d817c2fb10989909dce4c9705383f85a, job 143129388076, [raw artifact 15558799070](https://github.com/natanelia/zerocopy/actions/runs/46784069580/artifacts/15558799070). All 36 distinct measured arm/round records verified, 432 full-root checks and 41/41 contract tests. Actual Node shared workers, pinned 100k roads, six fresh balanced rounds. New trace not directly comparable with prior sparse-only trace. Mutation handoff independently corroborates the raw log analysis.

| Command (median ms) | JSON | Projected columnar | Single-pass | A/A |
|---|---:|---:|---:|---:|
| 10k geometry | 308.445 | 338.985 | 328.844 | 348.773 |
| 1k geometry | 35.106 | 29.291 | 28.989 | 29.418 |
| 32 changed-length | 4.764 | 3.178 | 3.292 | 3.221 |
| 1k metadata | 25.362 | 7.021 | 7.012 | 6.947 |
| Warm 12-command sum | 396.048 | 401.792 | 392.013 | 413.498 |

Dense candidate/base paired total ratio .956 (5/6 wins), A/A 1.025; 1k geometry paired ratio 1.009 (2/6), identical A/A 1.009. Dense owner write 216.768 -> 205.569 ms; candidate remains slower than JSON overall on this command (paired 1.057, 1/6 wins). In separate instrumented arms, dense paid sizing+planning marginal medians 87.769 -> 88.430 ms, paired 1.016 (3/6 wins). Removed sizing time largely reappears in planning. Sampled process RSS 417.449 -> 415.406 MiB, paired .998; allocated prefixes exactly equal (38.415 MiB, JSON 77.097 MiB). Neither is live bytes or exact peak. No robust p95 inference from six trials. **Reject standalone performance claim; keep proof switch off in successor.** Do not repeat this screen. The prior projected baseline already beats JSON on the 1k geometry command in this particular trace. Dense capture/validation/lookup still dominates, so next isolate duplicate validation of private owned rows. No production change or publication.
