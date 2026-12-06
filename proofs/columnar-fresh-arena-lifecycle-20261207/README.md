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
