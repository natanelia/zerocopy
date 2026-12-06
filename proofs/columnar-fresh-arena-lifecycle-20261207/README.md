# Fresh-arena generated-schema lifecycle qualification

Proof-only comparison of the generated-schema `buildDenseColumns` path using the pinned 100,000-row TIGER/Line fixture.

## Arms

- **Control:** eight successive builds in one module instance using the current module-default index/list arenas.
- **Candidate:** eight successive builds using the existing private `createArenas` injection point, constructing a fresh index Arena and list Arena per generation.

Both arms retain all eight roots. After all publications, every root is read back by key and all 12 fields are compared against the independent JSON fixture, including complete variable-length numeric arrays and nullable values. This deliberately verifies historical roots after later publications.

## Metrics

For each arm, report unique arena count, summed logical arena used bytes, and summed WebAssembly memory capacities across all retained roots. These are allocator and capacity metrics, not process RSS/PSS or exact physical commitment. The candidate creates two independent WebAssembly.Memory instances per generation; lower per-memory usage must not be described as lower aggregate memory.

Construction and full readback durations are descriptive only. This proof has no paired performance claim, no actual worker handoff, and no reader-retirement/GC claim. Strongly retained roots are used as the reader-lifetime proxy. A separate worker acknowledgement and release/retirement proof remains necessary.

## Reproduction

The branch-local workflow verifies the pinned fixture SHA, builds WASM/browser bundles, and runs Chromium and Firefox independently. Raw JSON artifacts are uploaded even when a job fails.

No production runtime, public API, codec, or memory limit is changed.


## Result and decision (Dec 7, 2026)

Exact browser artifacts from workflow run [47704130738](https://github.com/natanelia/zerocopy/actions/runs/47704130738), branch head `e0030533951508235584b83fb32692b33c5eec8f`: Chromium 153 and Firefox both passed full field/value verification for all 800,000 retained rows per arm (eight roots × 100,000 rows).

| Browser | Arm | Build total | Full readback | Arenas | Aggregate used | Aggregate capacity |
|---|---|---:|---:|---:|---:|---:|
| Chromium | Shared default arenas | 1424.23 ms | 3472.17 ms | 2 | 323,595,640 B | 323,616,768 B |
| Chromium | Fresh arenas per generation | 1220.17 ms | 3515.99 ms | 16 | 324,771,136 B | 325,058,560 B |
| Firefox | Shared default arenas | 1872.30 ms | 4007.70 ms | 2 | 323,595,640 B | 323,616,768 B |
| Firefox | Fresh arenas per generation | 1900.62 ms | 4016.96 ms | 16 | 324,771,136 B | 325,058,560 B |

**Decision: reject fresh-per-generation arenas as a production optimization.** Aggregate used bytes increased by 1,175,496 B (~0.36%) and capacity by 1,441,792 B; arena count rose 2→16. Chromium construction was 14.3% faster in this single unpaired run, but full readback was 1.3% slower; Firefox construction was 1.5% slower and readback 0.2% slower. There are no paired repetitions or process-memory measurements, so the isolated Chromium construction delta is not actionable evidence. Keep the proof and raw artifacts for future lifecycle work; do not promote this strategy or open a runtime PR.

Next useful question is not whether to allocate fresh arenas, but whether a generation can be retired safely after all readers acknowledge the switch, and whether a bounded reusable arena pool can reclaim capacity without multiplying per-generation memory. That requires a real worker handoff, delayed reader, release/retirement acknowledgement, and measured aggregate process PSS before any implementation proposal.
