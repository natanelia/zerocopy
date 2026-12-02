# Input lifetime qualification — Dec 1 SGT

Base 09fff552237d6ca8d4ac740b7dcdde2db7af1ccb; architecture run 46468569094 already established broad-query benefit but retained source and complete replies. This independent gate varies only input lifetime within each architecture (strongest matched JSON no-insert vs schema binary/blockscan). It does not repeat the six-arm architecture gate, alter worker scheduling, implement a storage kernel or change production. Four position/carryover-balanced rounds per engine, warmup per arm, 100k real roads, eight Chromium/Firefox workers, same 88 commands, retained snapshots and late replay. Original anchor scalars retained in all arms. All source fields are hashed after construction and first actionable reply, then compared with a fresh pinned JSON oracle after timed phases; retained source is additionally rechecked after edits. Both arms retain complete response tuples and publication wires identically; this isolates input lifetime, not output-retention optimization. Report source-slot bytes (binary only), JSON rows and UTF-16 code units (not physical bytes), input lifetime digest/release cost, phase sampled PSS, edit latency and arena bytes separately. No forced GC, no guaranteed process memory release. An additional 10k-road actual WASM Node test detaches exclusively owned decoder buffers and checks all fields of old/new roots, early and late attached readers, and post-detachment edit/delete. No detached published arenas. Test uses real runtime attachment in one Node process; browser replay uses actual workers. No new public API. No production merge, PR, publication, preview, deployment, secrets or paid compute; public standard runner, read-only job and bounded timeout. Results pending.


## Completed result — Dec 2 SGT

Consumed [run 46485302642](https://github.com/natanelia/zerocopy/actions/runs/46485302642), exact proof head `59726f850e44ff311d00205a96f052362da05063`; Chromium job 142083128412 and Firefox job 142083127797. Raw [Chromium artifact 15410322512](https://github.com/natanelia/zerocopy/actions/runs/46485302642/artifacts/15410322512) and [Firefox artifact 15410138349](https://github.com/natanelia/zerocopy/actions/runs/46485302642/artifacts/15410138349). Four measured rounds per engine/architecture plus warmup, eight workers, 100k roads and 88 commands. All 32 measured rows verified; 384 retained snapshots per engine passed. The additional Node detachment/worker handoff step also passed.

Release removed the full ingress reference set: JSON 100k rows / 67,003,314 UTF-16 code units, or binary 27,960,480 backing bytes across seven buffers. Release itself measured about 0.01–0.16 ms. Initial/final arena used bytes and seed bytes were identical between retain/release arms; detaching ingress does not reclaim published arena prefixes.

The sampled PSS effect is browser- and phase-dependent. Release/retain paired median ratios for active sampled PSS:

| Engine / architecture | Edits | Verification | Reader release |
|---|---:|---:|---:|
| Chromium JSON | .909 (4/4) | .914 (3/4) | .923 (3/4) |
| Chromium schema | .894 (4/4) | 1.006 (2/4) | 1.003 (2/4) |
| Firefox JSON | .983 (2/4) | .881 (4/4) | .818 (4/4) |
| Firefox schema | .990 (3/4) | .995 (2/4) | .856 (3/4) |

Cold/app latency did not improve consistently, and input preparation was slightly slower in the release arms. No forced GC was used; phase sampling spans six/seven browser processes and is neither exact peak nor guaranteed reclamation. The source JSON code-unit count is not a physical byte count; the binary backing-byte count is not resident memory.

**Decision:** keep ingress detachment as a correctness/ownership practice once the storage root and all required worker handoffs own their data, but do not promise immediate RSS savings or use it as a standalone performance optimization. It does not change arena allocation or wire contracts. No runtime change, PR or publication.
