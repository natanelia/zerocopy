# Bounded numeric patch component proof (Dec 1, 2026 SGT)

Pinned parent 1c078e798437e1a5477031972292edc65aec44e3: previously qualified split range layout. Distinct from serial dense-ingress GC attribution (46595655113) and the retired packed range layout. See central mutation handoff e4755a6ea2d40aa2e2f4fcc80de382a7139ed365 for exact source/allocation attribution. Do not change runtime, schema, existing branches or production PRs.

Compare the same split layout and same WASM numeric list implementation with existing full setMany, identical A/A, and a proof-only wrapper that deduplicates and sorts large validated numeric batches, uses at most 4096 entries per call, and never splits a 32-entry leaf. No intermediate roots are published. Wrapper deliberately restricted to already-owned finite numeric edits, not general public API semantics. Small patches delegate unchanged. No arena rewind or borrowed output. Extra JS sorting and repeated calls included in measured edits.

One bounded public standard runner, no repository secrets, read-only contents and artifact access. Existing pinned road fixture, 100k real records, 6 measured fresh-process rounds across all 6 orderings plus warmup, sparse and dense length changes/moves, contiguous and dispersed rows, retained roots, full owner digests and two real worker readers (shared and copied). Boundary and fork correctness checks on 4095/4096/4097/10k/100k numeric indices; invalid large patches must reject without arena growth. Sampled RSS before worker handoff, not peak or physical bytes; cumulative copied descriptor used prefixes, not physical traffic. Construction and individual edit time exclude oracle, publication and verification; not app latency or reliable p95 from six trials. No general nonnumeric or multi-column failure-atomicity claim. Browser and whole schema qualification required before production recommendation. Local checkout blocked by DNS; CI results not yet available.

Existing CI, docs, npm workflows restricted to main, PR or tags; all other inherited proof workflows branch-specific. Only this separate workflow should run. No PR or merge. Do not duplicate while pending.


## Completed decision — Dec 2 SGT

Consumed [run 46599422192](https://github.com/natanelia/zerocopy/actions/runs/46599422192), exact head `3dcd74fc01267ae2a7fd96b9b49a2dd93b470d49`, job 142476589790, [raw artifact 15463087600](https://github.com/natanelia/zerocopy/actions/runs/46599422192/artifacts/15463087600). Six measured fresh-process rounds per arm plus warmup, 100k pinned real roads, plain/A-A/bounded arms. All records verified; 180 retained-root checks per arm. Boundary cases 4095/4096/4097/10k/100k and invalid large-patch rejection passed.

| Metric | Plain median | Bounded median | Paired bounded/plain |
|---|---:|---:|---:|
| Sum of nine edit times | 122.501 ms | 140.285 ms | 1.161 (1/6 wins) |
| Final arena used prefix | 36.206 MiB | 35.297 MiB | 0.975 (6/6) |
| Copied descriptor used-prefix sum | 362.06 MiB | 352.97 MiB | 0.975 (6/6) |
| Sampled RSS before handoff | 290.7 MiB | 281.2 MiB | 0.942 (4/6; high variance) |

A/A edit-time ratio was .989 (3/6 wins). The wrapper reduces final used-prefix bytes by 2.5%, but increases the measured edit sum by 16.1%; it regresses the 32-entry empty update and 10k moves materially. Sampled RSS is not exact peak or physical memory, and copied descriptor prefixes are not physical traffic. Construction/edit timers exclude oracle, publication and verification; six rounds do not support a robust p95 claim.

**Decision: reject for promotion.** The small arena-prefix reduction does not justify the repeatable latency regression. Keep as proof evidence only; do not tune the 4096-entry threshold or repeat this fixture. No runtime/API change, PR or publication.
