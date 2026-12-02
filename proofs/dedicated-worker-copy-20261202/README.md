# DedicatedWorker copied-arena qualification (proof only)

**Hypothesis:** the existing schema snapshot can be attached by real DedicatedWorkers in copy mode at 100k roads, and the end-to-end cost is acceptable compared with sharing the owner arenas.

Pinned source: \`proof/columnar-packed-schema-20261201\` at \`066df55b9d5ed8a8b20d2d7fd63d8d2e62962085\`. Main at qualification start: \`84ad23a76ee197f45cbc7316017f28b5bbe93d6c\`. The source branch contains proof-only additions; the workflow asserts that production runtime files are unchanged from the pinned source commit.

## Scope

- Real 2025 TIGER/Line Los Angeles County roads, 100,000 records.
- Four and eight actual DedicatedWorkers, Chromium and Firefox.
- Isolated shared-arena baseline.
- Isolated copied arenas, one fresh copy per reader and publication, transferred as owned ArrayBuffers.
- Non-isolated capability gate: explicitly unsupported by the current runtime, not included in the performance matrix. `memoryDescriptor()` always requests shared WebAssembly memory, even for copied payloads; non-isolated pages do not expose `SharedArrayBuffer`.
- Binary fixture decode, schema owner construction, cold worker creation, first useful viewport, one dispersed 1% geometry/metadata edit, repeated publication, indexed viewport after edit, broad block scan, and retained-root verification.
- Exact worker result comparison against the independent JSON road oracle, including full visible tuples and historical/current snapshot digests.

The copy arm deliberately reconstructs the same schema structure record with public \`getWorkerData({copy:true})\`, then transfers only the fresh per-reader copy buffers. It never transfers or detaches the owner's arena. Both measured arms run in cross-origin-isolated pages. Copying the arena bytes does **not** make the receiving WASM memory non-shared: `memoryDescriptor()` still returns `shared: true`. Therefore a non-isolated copied-reader fallback is not currently supported and is not a performance arm.

## Metrics

Record cold app-to-first-result, worker construction, first publication/copy preparation, owner edit, second publication, worker attach/index/query phases, ready round-trip (including result-wire decoding), per-request median/p95, copied bytes per reader and publication, arena used/capacity, and sampled process-tree PSS. PSS includes the Node fixture host and browser process tree; it is sampled, not an exact peak or product-only memory. The browser harness does not measure GPU rendering or frame rate.

Four measured rounds plus one excluded warmup per supported arm/configuration. The two isolated arms alternate order. Raw JSON and sampler samples are uploaded as workflow artifacts. A failed compatibility or correctness check is a blocker, not a performance result.

## Non-isolated compatibility finding — Dec 2

[Run 46858658758](https://github.com/natanelia/zerocopy/actions/runs/46858658758) reached the real non-isolated copied-reader attempt in Chromium and Firefox at four/eight readers. The isolated shared and isolated copy-transfer warmups completed first. The non-isolated attempt then failed during the first row read with `ReferenceError: SharedArrayBuffer is not defined` in the arena string decoder. The source confirms the cause: `memoryDescriptor()` unconditionally returns `{ shared: true }`, including for read-only copied arenas. This run contains no measured rounds and is **not** performance evidence.

The browser driver now records non-isolated copied transport as `unsupported` and measures only the two valid isolated arms. A future non-isolated fallback requires a separate runtime change to create non-shared read-only WASM memory; that production change belongs to the primary maintainer and must preserve reader ownership, retained-root and WASM behavior. No claim is made that transferred `ArrayBuffer` copies alone remove the shared-memory requirement.

No production changes, public API changes, merge, release, or deployment.
