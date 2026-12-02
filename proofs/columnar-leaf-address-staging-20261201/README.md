# Leaf-address numeric staging (proof only)

Pinned parent 3dcd74fc01267ae2a7fd96b9b49a2dd93b470d49, the completed bounded wrapper run 46599422192. The mutation specialist owns this mechanism; serial's grouped fixed-width screen 46623328334 is separate. This proof changes only its own paths and adds a branch-specific read-only workflow. The runner installs a private additive WASM export and private arena access in its ephemeral checkout; no production source on the branch, no PR or publication.

Hypothesis: copy each affected tree path once, stage just 4 bytes per affected leaf in existing reserved scratch, return fresh leaf addresses in-place and scatter validated numeric values directly from JS. Never rewind or reuse published records. Fallback before scratch if >12,288 tree leaves. Consume addresses before reusing stage for the tail; refresh DataView after native allocation. Only finite owned numeric column inputs; not generic setMany contract, no public API or format change.

Matched existing full-packet and same-build A/A controls plus candidate in all six orderings, six measured fresh processes per arm at 100k real roads, using exact same fixture/trace as 46599422192. The previous bounded wrapper's completed evidence is not rerun. Tests check scratch capacity and fallback, signed zero/duplicates, full value equality, invalid input, retained and forked snapshots, read-only attached shared/copied handles and exact prefix growth. The replay checks ten retained roots via owner and real shared/copied workers. Edit latency excludes oracle and handoff, sampled RSS before handoff is not peak; copied-prefix bytes are not physical memory traffic. No performance claim until run results verified. Full production lint/typecheck, failure-injection and browser tests required before integration. Local DNS prevents checkout and Rust is not installed. No new CI while this job is pending.


## Completed decision — Dec 2 SGT

Consumed [run 46628455919](https://github.com/natanelia/zerocopy/actions/runs/46628455919), exact head `d2ce87cb56db0bf662147e3a58416224ba362183`, job 142576330794, [raw artifact 15478360897](https://github.com/natanelia/zerocopy/actions/runs/46628455919/artifacts/15478360897). Six measured fresh-process rounds per arm plus warmup, 100k roads, plain/A-A/leaf arms, same fixture and trace as the bounded wrapper. All records verified; 180 retained-root checks per arm. Capacity, signed zero, duplicates, invalid input, retained/forked roots, shared/copied readers and fallback above 12,288 leaves passed.

| Metric | Plain median | Leaf median | Paired leaf/plain |
|---|---:|---:|---:|
| Sum of nine edit times | 105.685 ms | 117.290 ms | 1.098 (0/6 wins) |
| Final arena used prefix | 36.206 MiB | 35.290 MiB | 0.975 (6/6) |
| Copied descriptor used-prefix sum | 362.06 MiB | 352.90 MiB | 0.975 (6/6) |
| Sampled RSS before handoff | 294.2 MiB | 291.4 MiB | 0.989 (6/6; A/A .998) |

The leaf-address path saves 2.5% in used-prefix accounting but is 9.8% slower across the edit sequence, with regressions on nearly every move/insert batch. Its sampled RSS difference is about 1.1%, close to A/A variation; neither RSS metric is an exact peak or resident-memory guarantee. Timers exclude oracle, publication and verification, so they are not application latency or p95.

**Decision: reject for promotion.** The scratch/leaf staging hypothesis is correct enough to preserve as a bounded component proof, but its extra staging and scatter work loses on this workload. Do not widen the 12,288-leaf threshold or add another variant. No runtime/API change, PR or publication.
