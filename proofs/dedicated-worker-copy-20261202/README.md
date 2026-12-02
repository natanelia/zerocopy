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

## Isolated shared versus per-reader copy results — Dec 2

[Workflow 46865285146](https://github.com/natanelia/zerocopy/actions/runs/46865285146) completed all four Chromium/Firefox × 4/8 DedicatedWorker jobs at tested proof commit `68f12d0c1b453713ca2c48cb1cf02c05ed844611`. Each configuration had one excluded warmup and four measured rounds per arm. The current branch head `e8f84cad79f78ddba65dd1a0e6d7edb0f5c6def6` differs only by a documentation update to the central worker handoff; no measured source or workflow file changed after the run.

The fixture is the pinned US Census Bureau 2025 TIGER/Line Los Angeles County roads selection: 100,000 records, 1,178,430 vertices, 67,003,317 JSON bytes and 23,960,480 binary bytes. The schema owner arena used 41,517,224 bytes in both arms. Both arms used the same isolated browser context, actual DedicatedWorkers, query/index path and independent JSON oracle. The copy arm made a fresh copy for every reader and each of two publications, then transferred owned ArrayBuffers.

| Browser / readers | Cold app median, shared → copy | First actionable median | Second publication median | Broad query median | Sampled process-tree PSS median |
|---|---:|---:|---:|---:|---:|
| Chromium / 4 | 631 → 774 ms | 94 → 216 ms | 66 → 185 ms | 228 → 221 ms | 424 → 847 MiB |
| Chromium / 8 | 619 → 831 ms | 162 → 376 ms | 98 → 338 ms | 356 → 379 ms | 529 → 1,404 MiB |
| Firefox / 4 | 701 → 811 ms | 127 → 243 ms | 47 → 168 ms | 192 → 183 ms | 733 → 1,339 MiB |
| Firefox / 8 | 693 → 888 ms | 209 → 399 ms | 91 → 299 ms | 206 → 212 ms | 879 → 2,139 MiB |

The table uses medians across four measured trials. Per-worker ready-round-trip p95 also increased with copies: initial p95 was 95 → 125 ms (Chromium/4), 161 → 419 ms (Chromium/8), 127 → 170 ms (Firefox/4), and 229 → 276 ms (Firefox/8). Update-ready p95 was 70 → 96, 105 → 196, 55 → 103, and 94 → 167 ms respectively. These are per-worker request distributions, not whole-application p95.

The copy arm transferred 40,596,392 bytes per reader on the first publication and 41,517,224 bytes per reader on the second. That is about 313 MiB total per four-reader trial and 626 MiB per eight-reader trial across the two publications. Copy preparation alone had medians of 76–92 ms per publication at four readers and 126–170 ms at eight readers.

Interpretation: for this workload, per-reader copying does not buy faster queries. Broad-query medians are close, while first actionable results and repeated publication are substantially slower; sampled process-tree PSS is about 1.8–2.7× higher. The main cost is duplicating and transferring the full arena for every reader/publication. Prefer shared arenas in cross-origin-isolated contexts. This does not establish that a future delta-copy or read-only non-shared WASM implementation would behave the same.

All four jobs passed the independent visible-row, selected-geometry, revision and retained-root checks. Across the matrix there were 720 verified replies, 480 retained-root checks and 240 worker terminations. The proof-only copy boundary tests passed 2/2. Owner-edit time showed no consistent change. This four-round matrix has no A/A arm, so treat the ratios as directional rather than a large-sample guarantee. Artifacts: [Chromium/4](https://github.com/natanelia/zerocopy/actions/runs/46865285146/artifacts/15594079589), [Chromium/8](https://github.com/natanelia/zerocopy/actions/runs/46865285146/artifacts/15596380775), [Firefox/4](https://github.com/natanelia/zerocopy/actions/runs/46865285146/artifacts/15595609500), [Firefox/8](https://github.com/natanelia/zerocopy/actions/runs/46865285146/artifacts/15595932432).

PSS is a sampled browser-plus-Node process-tree metric, not product-only memory or an exact peak. No GPU/frame-time measurement was made. Non-isolated copy remains unsupported for the current runtime, as documented above.



## Isolated workflow guard correction

Runs [46907583313](https://github.com/natanelia/zerocopy/actions/runs/46907583313) and [46908190142](https://github.com/natanelia/zerocopy/actions/runs/46908190142) stopped before build or browser execution at the workflow's isolated-diff guard. The branch had also changed the central `WORKER-LANE-20261130.md` outside this proof's allowed paths. That handoff is preserved here; the unrelated central file is restored to the pinned source version so this branch contains only its workflow and `proofs/dedicated-worker-copy-20261202/*`. The current branch tree is restored from the pinned source tree and the net diff is limited to the dedicated-copy workflow and this proof directory. No runtime, fixture or measured proof source changed.
