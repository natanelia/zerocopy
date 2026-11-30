# Persistent typed columns — feasibility proof, 27 November 2026

**Not production code.** User-approved architecture investigation. Pinned main 84ad23a76ee197f45cbc7316017f28b5bbe93d6c. PR #100 (JSON valuesView) remains an independent, already-qualified additive feature; finish its outstanding review/publication gates without stacking this proof on it. PR #99 (spatial/GeoArrow) packs existing geometry and tests application-specific overlays; do not duplicate or merge it here.

## Architecture

Object maps currently store a variable-length UTF-8 JSON record per key. Numeric maps have interleaved leaf headers/keys/values; numeric lists store Float64 values in 32-element blocks. The hypothesis is that native-width, schema-defined structure-of-arrays columns remove repeated property strings, decoding and freezing for selective scans while preserving snapshot edits.

V0 stores fixed-width fields (float64/32, int32, uint32/16/8 and byte booleans), stable dense row slots, column-major blocks and one immutable uint32 directory in **one growable shared WebAssembly.Memory**. The directory root and schema plus memory handle form a small trusted descriptor. An edit copies only affected column blocks and one flat directory; old and forked snapshots keep their addresses and reader attachment is read-only at the API level. No raw writable typed array is returned. A trusted worker can still access the underlying shared memory, as in existing ZeroCopy. Native endianness is assumed in this feasibility proof. Not an Arrow wire format.

Intentional limits: fixed row count, no null bitmap, strings, variable-length geometry, append/delete, generic key index integration, compaction, copy transport or public schema APIs. The benchmark includes a separate existing numeric SharedMap index for string-key lookups, so columns themselves occupy one buffer but keyed proof payloads have another arena. The flat directory is copied on every changed revision; measure it and block-copy amplification before designing a persistent radix directory. Allocation failure can leave unused bytes in the append-only owner but must not corrupt any published root.

## Benchmark

Two actual Node workers per case, isolated fresh process per sample. Same deterministic rows, key lookup, range/equality filter and sum, same five-field representation. Existing SharedMap object decoding, identical-build duplicate JSON control, key enumeration + getView, existing numeric/boolean SharedLists with index, prototype with 256/1024/4096 rows per block, native Map copy. Native Map owner clones on edit and reader freezes copied flat rows; shared arms send only descriptors and memory. Point reads go through a stable string-key index for column arms (not free integer IDs). Full result verification and historical/current full ordered digests; sparse 25-row and 10%-dense edits change x and speed only. Distinguish build, worker creation+initial useful answer, local attach/query, warm scans, point reads, mutation, full update round trip, historical read, allocated arena used/capacity and process high-water RSS (includes verification, not equivalent to browser PSS). Rotating order, independent same-build control, excluded warmup, 5 measured rounds at 1k/10k/100k; no speedup claim until raw analysis. Report paired per-round ratios and absolute times, including negative results. Use a larger 1M run only after bounded memory behavior is established. No GPU or Arrow performance claim.

Reproduce on pinned proof checkout:
    bun install --frozen-lockfile
    bun run build:wasm && bun run build:browser
    node --test proofs/persistent-columnar-table-20261127/table.test.mjs
    node proofs/persistent-columnar-table-20261127/bench.mjs columnar-results.json 5 1000,10000,100000

## Decision gates

Require substantial real scan and mixed application gains with bounded initial and sparse-edit costs and lower or comparable memory; expose density/block-size tradeoffs. Use the strongest existing selective path, including #100 if it lands, in follow-up. Then implement append/delete, stable string-key lookup and null/string/variable-length offset columns in an integrated Arena/codec prototype; persistent directory and compaction should preserve structural sharing. Arrow/GeoArrow export must explicitly distinguish chunked zero-copy reads from packed copies and IPC. Add actual Chromium/Firefox readers and Bun-supported transport, long-lived churn/retention, row materialization, dense updates, invalid data/overflow, memory growth, descriptor validation, GC and allocation failure before public API consideration. No changes to main, public API, existing wire format, GitHub Pages or release. Proof-only branch; no competing production PR.

First correctness run [45982635071](https://github.com/natanelia/zerocopy/actions/runs/45982635071) stopped before timing because the test expected negative zero in an int32 field. Integers canonicalize signed zero; floating-point columns preserve it. Normalize before comparison so a negative-zero integer edit does not allocate a redundant block. Retain the existing special-float and exhaustive row checks and add an explicit integer-vs-float test. No benchmark results from the failed run.

## First completed screen — 27 Nov 2026

[Run 45982820752](https://github.com/natanelia/zerocopy/actions/runs/45982820752), head 5fd2fd6045e43422579059a9ae0ad79d47a5c1b4. All three Node22 jobs passed (120 measured cases across 3 sizes, plus 24 excluded warmups). Each case used two real workers and verified every row of initial and final snapshots. At 100k flat rows, medians across five rounds, elapsed includes replies:

| Mode | Cold first ms | 5 warm scans + points ms | Sparse phase ms | Dense phase ms | First point portion ms | Initial arena used bytes |
|---|---:|---:|---:|---:|---:|---:|
| JSON full | 124.98 | 312.17 | 133.30 | 129.77 | 3.19 | 9444280 |
| JSON keyed projection | 145.42 | 307.10 | 157.33 | 154.32 | 2.90 | 9444280 |
| Numeric lists | 58.99 | 19.33 | 19.48 | 18.44 | 7.30 | 9659200 |
| Table 256 | 63.01 | 7.14 | 13.27 | 26.50 | 7.17 | 7435572 |
| Table 4096 | 64.97 | 11.47 | 36.91 | 14.22 | 8.08 | 7428252 |
| Native copied Map | 161.61 | 13.48 | 125.45 | 132.78 | 0.71 | n/a |

First phase excludes owner build. Sparse/dense phases exclude mutation, reported separately in raw evidence. Table 256 allocates 65,424 bytes for 25 spread edits vs 6,688 bytes JSON; larger block 4096 allocates 885,240 bytes. Table process high-water includes final verification and is nearly the same as JSON (195836 vs 196392 KiB). Table first answer is slower than numeric lists; 1k native is markedly faster than table for mixed work. Thus promising for large selective scans, **not a universal improvement**. Initial fixed-width table payload is only about 1.91 MB including its directory; the existing string-key index consumes the majority of the total arena. Keep key lookup in fair comparisons.

## Follow-up — isolate row materialization and stronger control

Hypothesis from source inspection and first point measurements: row() allocates one typed-array view per field per lookup plus a directory view, independently of the HAMT key lookup. Compare rowDirect(), which caches one bounded DataView/directory and type dispatch per snapshot, against unchanged row(); still return identical frozen ordinary objects, same key index, no decoded-object cache or new format. Includes held cached views during real memory growth, all scalar types, special floating values and unusual schema names. No claim of a speedup yet.

The workflow now checks out exact PR #100 head 172839f20b24392d96ba21723fd300efa2e5ee8b separately and copies only its shared-map.ts into the ephemeral proof build. It is the only runtime file changed by #100 against pinned main; no runtime file is changed in this branch. All arms use the same resulting build. Add direct valuesView selective JSON control (same predicates) and keep full/keyed JSON, identical-build control, numeric lists, native Map, old table-256 and direct 256/1024. Separate fresh point-only workers after mixed phases and report process high-water before exhaustive verification; the fresh readers overlap the two retained mixed readers, so report this memory separately. Eight measured rounds per size, rotating/alternating order; maintain full digests. The additional benchmark is targeted at the observed point penalty and strongest control, not a rerun of the previous screen. Next assess churn/metadata and variable length only after this result.

## Point path results and churn decision — 27 Nov 2026

[Run 45990674226](https://github.com/natanelia/zerocopy/actions/runs/45990674226), exact proof head 3f174025fd9b9d8a602d8eb33a0d8304fea45a0c, all three jobs succeeded; 216 measured cases (3 sizes × 9 modes × 8 rounds), 27 excluded warmups. Raw logs and per-trial artifacts: [100k](https://github.com/natanelia/zerocopy/actions/runs/45990674226/artifacts/15193113708), [10k](https://github.com/natanelia/zerocopy/actions/runs/45990674226/artifacts/15193806530), [1k](https://github.com/natanelia/zerocopy/actions/runs/45990674226/artifacts/15192274468). Two actual workers, full digests pass; fresh point-only measurement uses two additional workers after mixed phases. Medians (average middle two) at 100k below. Mixed = owner build + initial/warm/sparse/dense/history elapsed + mutation; excludes separate fresh-point experiment. RSS high-water through mixed phases (not later extra readers or verification).

| Mode | Mixed ms | First ms | Warm ms | Fresh point work ms | RSS KiB | Initial used bytes | Sparse added bytes |
|---|---:|---:|---:|---:|---:|---:|---:|
| Full JSON | 1436.56 | 178.20 | 463.74 | 7.06 | 172402 | 9444280 | 6688 |
| Direct JSON #100 | 832.84 | 132.79 | 197.14 | 6.90 | 173626 | 9444280 | 6688 |
| Numeric lists | 322.68 | 80.29 | 27.23 | 10.04 | 161590 | 9659200 | 20224 |
| Table 256 row | 336.37 | 88.53 | 9.87 | 11.43 | 171728 | 7435572 | 65424 |
| Table 256 rowDirect | 345.22 | 86.94 | 9.58 | 7.74 | 168112 | 7435572 | 65424 |
| Table 1024 rowDirect | 336.91 | 83.51 | 13.66 | 7.67 | 166956 | 7429712 | 232360 |
| Native copied Map | 706.15 | 229.50 | 19.31 | 1.05 | 356100 | n/a | n/a |

256 direct paired fresh point speedup 1.481× versus row, but mixed ratio old/new 0.971 (not an end-to-end improvement); no production promotion. Versus strongest direct JSON, paired mixed speedup 2.409×. Versus lists paired 0.947×, so columnar is not yet superior overall. Initial footprint includes a 5,527,744-byte string-key index; column storage itself is 1,907,828 bytes. Sparse update allocates 9.78× JSON bytes. Native wins small datasets, and the full JSON duplicate is the A/A noise control. Do not generalize to browser, GPU or dynamic geometry.

**Next: measure churn before changing the layout.** At 100k rows/5 fields/256 rows per block, a flat directory has 1,955 entries = 7,820 bytes every changed revision even for a one-row edit; one x/speed block pair is 2,304 bytes. This is a structural allocation calculation, not measured latency. A 32-row block reduces the payload copy but increases directory to 62,500 bytes. A 1024-row block reduces metadata but amplifies sparse edits. Measure 96 consecutive published revisions with four actual readers, stable string key index, one edit or 25 clustered/spread edits, point replies on every revision and full viewport filters every eighth revision, hold revisions 0/48/96 and verify full ordered digests. Separate directory/data/padding bytes, attach and query time, median/p95 per-trial reply, owner edit and process RSS before verification. Compare 32/256/1024 blocks, exact identical table control, exact #100 direct JSON + identical control, numeric lists and native Map with equivalent snapshot/copy. Five measured rounds + one warmup per pattern, rotating order, raw events retained. This is an unchanged-storage baseline, not a new production candidate. Only consider path-copied directory pages or sparse patch pages when the measured allocation/latency distribution supports it; do not repeat the old one-shot scan benchmark.

Reproduce this next proof with pinned #100 runtime control as in workflow, then:
    node proofs/persistent-columnar-table-20261127/churn.mjs churn-results.json single 5
    # repeat with clustered or spread

## Publication/churn baseline results and paged directory decision — Nov 27

[Run 45998665907](https://github.com/natanelia/zerocopy/actions/runs/45998665907), exact head 5e40c5b21a6ab1b5ec5921a41ce373475e3ddf9b; all three jobs passed, 120 measured cases, five rounds each. Four actual workers, 96 revisions per case plus initial, all point answers/scans and full digests at revisions 0/48/96 verified. [Single raw](https://github.com/natanelia/zerocopy/actions/runs/45998665907/artifacts/15196978614), [clustered raw](https://github.com/natanelia/zerocopy/actions/runs/45998665907/artifacts/15197487183), [spread raw](https://github.com/natanelia/zerocopy/actions/runs/45998665907/artifacts/15197466635). Report per-pattern medians across five trials; not comparable across independently scheduled hosts. Time is summed edit-to-all-four-reader answers (excludes owner build, initial, full digest); bytes are appended arena use, not resident memory.

| Pattern | Direct JSON ms / bytes | Numeric lists ms / bytes | Table 32 ms / bytes | Table 256 ms / bytes | Flat directory alone (32 / 256 bytes) |
|---|---:|---:|---:|---:|---:|
| Single | 701.74 / 25044 | 158.87 / 122880 | 202.49 / 6028032 | 171.43 / 972288 | 6000000 / 750720 |
| Clustered 25 | 1175.09 / 539704 | 266.48 / 169728 | 337.36 / 6048768 | 308.61 / 1055232 | 6000000 / 750720 |
| Spread 25 | 742.86 / 538936 | 180.06 / 1950464 | 236.97 / 6691584 | 203.22 / 6278976 | 6000000 / 750720 |

Flat 32 directory dominates bytes (99.5%, 99.2%, 89.7%); flat 256 directory dominates single/clustered (77.2%/71.1%) but not spread (12.0%). 256 total latency still slower than lists in all median cases, though overall p95 is lower (single 4.95 vs 5.58 ms, clustered 8.08 vs 10.03, spread 5.90 vs 6.51). Point-only p95 favors lists (2.78 vs 3.13, 3.75 vs 4.64, 2.95 vs 3.94 ms); same-build controls show noise. No universal claim. Native copy total ~19.6–30.6 seconds with 1.3 GiB process high-water; not comparable to shared arena bytes.

**Next experiment:** separate proof-only paged layout in table-paged.mjs, same native-width payload and snapshot semantics. A small immutable top index references pages of 64 block addresses. Copy only changed pages and top per revision, even if multiple changed blocks share a page. This is a bounded two-level tree, not a full multi-level radix tree; for 100k rows/5 fields/32-row payload blocks, top is 980 bytes, versus flat 62,500 bytes; two changed pages cost at most 512 bytes. For spread updates at 256 rows/page, directory savings may disappear, and page lookup/validation may regress scans/attach. All descriptors retain strict page/block bounds checks; cached directory views survive growth. Test partial final page, multiple changed blocks sharing pages, distinct page changes, fork, invalid page pointer, allocation failure and old worker digests. Preserve unchanged flat implementation in table.mjs. Repeat only churn with the new hypothesis (same two JSON controls, numeric lists, flat32 duplicate A/A, flat256, paged32 and paged256; native copy already characterized). Compare actual appended bytes split metadata/data/padding, point and scan p95, total, peak process RSS and attach overhead. Reject material regressions or narrower suitability; no public code or format promotion. Note that two-level top copying still scales with table size; only pursue further radix levels when measured.


## Paged directory result — Nov 27 (memory win, latency gate failed)

[Run 46007394718](https://github.com/natanelia/zerocopy/actions/runs/46007394718), head `1d9383ff69410fefc523b28fd26cbe4a8ac175d8`. All three jobs succeeded, 120 measured cases, five rounds per mode and pattern; 4 readers and 96 revisions with exact verification. Raw artifacts: [single](https://github.com/natanelia/zerocopy/actions/runs/46007394718/artifacts/15201923281), [clustered](https://github.com/natanelia/zerocopy/actions/runs/46007394718/artifacts/15202388427), [spread](https://github.com/natanelia/zerocopy/actions/runs/46007394718/artifacts/15201573512).

| Pattern | Flat32 → paged32 appended bytes | Flat32 → paged32 total edit-to-answer ms | Median paired paged/flat latency ratio (wins) | Flat256 → paged256 bytes | Median paired paged/flat256 latency ratio (wins) |
|---|---:|---:|---:|---:|---:|
| Single | 6028032 → 171260 | 223.60 → 271.67 | 1.245 (0/5) | 972288 → 282620 | 1.236 (0/5) |
| Clustered | 6048768 → 198140 | 315.94 → 379.18 | 1.187 (0/5) | 1055232 → 367100 | 1.039 (0/5) |
| Spread | 6691584 → 2014460 | 371.80 → 439.96 | 1.182 (0/5) | 6278976 → 5868604 | 1.116 (1/5) |

Single32 directory allocation 6000000 → 143232 bytes (97.6% reduction); total appended arena 97.2% lower, but peak process RSS 240816 → 235988 KiB (~2%), not equivalent to arena allocation. Numeric lists still faster: 175.41/242.80/282.30 ms across single/clustered/spread respectively, adding 122880/169728/1950464 bytes. Paged32 slower than lists in every paired trial. Flat32 A/A paired latency ratios .958/1.014/.979. **Reject unmodified paged path for promotion**, retain as memory-efficient proof, do not merge. Data are same-run paired comparisons, not prior independent hosts.

### Next narrowed diagnosis

Source inspection: flat validation walks columns directly; paged attachment reconstructs column/row via division and remainder for every slot, creates typed arrays for each page, repeats the full validation for every publication, and lookup uses a DataView read after a directory lookup. This is a hypothesis for overhead, not established attribution. The next variant `table-paged-fast.mjs` preserves the identical format, unchanged writer/layout and full independent validation (no trusted shortcut or reuse based on unproven memory identity). It validates all page bounds first and then walks page spans within each column, using native Uint32Array address reads. No skipped block validation. New malformed-pointer coverage includes column/page boundaries, partial pages, odd lengths, empty, growth and retained forks. Do not change the prior paged or flat implementation.

Compare paged32 duplicate A/A, paged256, fast paged32/256, flat32/256 and numeric lists, 7 measured rotating rounds per pattern, same pinned PR100 proof build and exact fixtures. Include sum and p95 of per-publication slowest-reader attach, point, and scan, plus end-to-end wall latency and unchanged allocation. These local phase maxima need not sum to wall time. Reuse raw results instead of rerunning the old broad benchmark; this new run isolates the read-side hypothesis. If full validation remains costly, consider connection-local reuse of previously validated immutable directory pages only under an explicit same-memory session with growth, fork, skipped-revision and independent-copy guards; never trust an arena ID alone. Next consider dynamic row identity and column compaction only once churn results are sound. No browser/GPU claims, production API, merge, or deployment.


## Full-validation result and connection-local proof — Nov 27

[Run 46016818485](https://github.com/natanelia/zerocopy/actions/runs/46016818485), head `d8c2c173d52908411f233e20517b5e88b42f25ba`, all 168 measured cases passed (three patterns × eight modes × seven rounds), four workers, 96 revisions and full retained digests. Same-run medians below, not comparisons to independently scheduled hosts.

| Pattern | Paged32 original → fast total ms | Fast32 summed attach ms (original → fast) | Fast256 total ms | Lists total ms |
|---|---:|---:|---:|---:|
| Single | 269.09 → 224.30 | 99.10 → 50.56 | 196.55 | 176.33 |
| Clustered | 271.77 → 225.17 | 104.08 → 44.15 | 203.05 | 187.43 |
| Spread | 444.39 → 365.73 | 153.03 → 68.85 | 316.79 | 282.69 |

Fast32 median paired latency ratios vs original .834/.812/.807; memory identical. Fast256 still slower than lists in total medians; spread scan p95 52.32 ms vs lists 24.30 ms. Local phase maxima do not sum to elapsed. Do not promote. 

Next narrowly test same-memory connection-local validation. Keep exact layout and full first attach; bind a stream to one owner memory object and shape at publication, with a full handshake then root/used messages only. Reader reconstructs against its existing local memory, checks every root/page bound, skips block validation only for identical immutable page pointers at the same logical page position from its immediately previous validated snapshot. It never infers memory identity from an arena ID or compares addresses across independent copies. New arena or schema requires a fresh handshake; trusted same-application channel only, no protection from malicious shared-memory writes. Retain full checks for independently attached descriptors and changed pages. Test growth, skipped versions, forks, historical roots, wrong stream, malformed changed pages, replacement arena and old snapshots. 

Benchmark same four-worker churn: fast full descriptor, root-only full-validation control (identical transport), root-only incremental, duplicate incremental A/A, 32 and 256 blocks, numeric lists. Seven rotating paired rounds per pattern. The comparison of root-only full vs incremental isolates the validation change; full descriptor vs root-only full also includes message/attachment costs. No public API or existing transport changes, no merge/deploy. If this fails latency gates, don't tune synthetic thresholds blindly; consider scan amplification at small blocks, representative app workload and index publication cost next. 


## Connection-local validation result — Nov 27/28

[Run 46025165579](https://github.com/natanelia/zerocopy/actions/runs/46025165579), exact head `5779abb3eb164678a986482e315db1a7c2d3da93`: all three jobs passed, 168 measured cases (3 patterns × 8 modes × 7 rounds), four real workers, 96 revisions, full verified retained digests. Raw [single](https://github.com/natanelia/zerocopy/actions/runs/46025165579/artifacts/15211647436), [clustered](https://github.com/natanelia/zerocopy/actions/runs/46025165579/artifacts/15212112205), [spread](https://github.com/natanelia/zerocopy/actions/runs/46025165579/artifacts/15211082507). Derived from per-trial JSON lines in the successful job logs.

| Pattern | 32 root-only full → incremental total ms | Paired incremental/full median ratio | 256 incremental total ms | Numeric lists total ms | 32 incremental summed attach ms |
|---|---:|---:|---:|---:|---:|
| Single | 297.13 → 250.72 | .833 | 228.15 | 226.05 | 34.43 |
| Clustered | 292.01 → 237.69 | .834 | 225.00 | 212.63 | 26.59 |
| Spread | 262.61 → 243.94 | .958 | 234.44 | 202.23 | 29.23 |

32-row incremental root-only validation reduces summed slowest-reader attach from 65.26/54.68/40.78 ms to 34.43/26.59/29.23 ms, but spread total improvement is near noise and the numeric list remains the stronger end-to-end control. 256-row incremental is near lists on single but slower clustered/spread. 32 allocation unchanged (171260/198140/2014460 bytes), versus lists 122880/169728/1950464. Process peak RSS is higher in the column arms; not a memory win against lists. No promotion.

**Next targeted scan proof, not another directory variant.** 32-row scan allocates typed views for each of 3,125 blocks × requested columns, despite initial contiguous storage; generic aggregate per-block allocations and pointer chasing may explain remaining latency. 256 still has slow scan tails. Add proof-only `table-paged-runs.mjs` with the identical paged writer, directory validation, and session transport. Its aggregate uses one typed view per physical type over published bytes, and coalesces adjacent row blocks only when every requested column is contiguous, including the sum column. Fragmented edits split runs. No JIT code generation, no query result cache, no skipped rows, same row/sum order including NaN and signed zero. Compare reference on mixed-width, arbitrary predicates, empty conditions, duplicate fields, partial blocks, dense edits, retained and reader snapshots after growth.

The varying-viewport driver `scan-churn.mjs` changes query bounds and kind every 16 revisions, with scans every eighth revision; single and scattered edits plus a burst workload (1,024 changed rows every 12 revisions and 10% edits at 48/96). Same four readers, all point outputs, scan results and full historical/current digests verified. Every mode receives same query and edit semantics. Compare identical session32/256 against run-coalesced32/256, duplicate coalesced32 A/A, pinned direct JSON and numeric lists. Seven rotating rounds and raw artifacts; compare per-round edit-to-answer, scan p95, allocation and RSS. Dense bursts include every edited row in reply, so transport/materialization can dominate; distinguish scan-local timing. This remains synthetic evidence, not a real map tile or browser result. If the gain is marginal or fragile, stop optimizing this fixture and move to a representative varying-length lane geometry/validation prototype with actual browser workers, rather than adding more directory variants. No production changes, merge or publication.


## Contiguous span result — Nov 28 (reject)

[Run 46034214028](https://github.com/natanelia/zerocopy/actions/runs/46034214028), exact head `d901e238b0480c4a481449c2bd7220ab45ccacae`, all three jobs passed: 147 measured cases (3 patterns × 7 modes × 7 rounds), 4 readers, 96 revisions, full verified retained digests. Raw [single](https://github.com/natanelia/zerocopy/actions/runs/46034214028/artifacts/15215148927), [spread](https://github.com/natanelia/zerocopy/actions/runs/46034214028/artifacts/15216116223), [burst](https://github.com/natanelia/zerocopy/actions/runs/46034214028/artifacts/15215263689).

| Pattern | Session32 → span32 total ms | Session256 → span256 total ms | Lists total ms | Session32 → span32 local scan p95 ms |
|---|---:|---:|---:|---:|
| Single | 238.20 → 470.36 | 222.92 → 435.92 | 230.36 | 22.61 → 50.10 |
| Spread | 264.90 → 401.16 | 241.14 → 392.65 | 206.71 | 23.91 → 40.00 |
| Burst | 375.59 → 506.45 | 355.86 → 489.64 | 322.66 | 29.35 → 33.95 |

Reject contiguous span variant; allocation unchanged, fresh first phase improved but sustained queries materially slower, duplicate controls show same problem. Preserve evidence; do not use span implementation or tune this synthetic five-field benchmark again.

### Next: representative browser lane editing feasibility, without a new directory

Use the best retained session-paged implementation without scan-run coalescing. Build a variable-length road-like lane fixture based on pinned #99 synthetic tile layout (not real-world map data): 4–64 vertices with periodic 256-vertex paths, UTF-8 IDs, varying viewports, vertex moves, insertion/removal within paths, soft removal/reinstatement, 25-row changes and 5% batches. Store typed fixed-width bounds/metadata plus offsets into persistent numeric geometry. Length-preserving edits patch coordinates; length-changing edits append and replace the offset, retaining historical data. Both existing numeric list and column-table arms use the same packed geometry and stable string-key map index. This is a hybrid feasibility proof, **not** one-buffer integrated geometry, actual append/delete of rows, Arrow format, GPU upload, or production API. Use existing full JSON, pinned #100 direct JSON with selective bounds then native geometry materialization, duplicate direct A/A, numeric lists, session-paged 32/256, native Map copy with immutable owner snapshots. All arms return equivalent full geometry for point queries and checked visible-feature validation outputs. Four actual browser workers each query a different viewport, 24 revisions; all replies checked and full ordered SHA-256 digests for 0/12/24 verified in every worker. Fresh browser process per case, rotating order, one excluded warmup and five measured rounds at 4,096 and 16,384 rows, Chromium/Firefox, raw phase timings and arena use retained. Native copy uses structured-cloned rows and read-only-by-convention worker logic. Do not infer browser PSS or GC from arena metrics; capture separately in next screen if useful. No actual rendering, transport over network, or GIS production data; use strongest controls before claiming architectural gain. If numeric lists win, prefer using the existing persistent vectors for geometry and focus on functional schema integration, dynamic IDs and reduced duplication rather than further fixture-specific tuning.

Reproduce on proof checkout with pinned #100 control applied as in workflow:
    bun run build:wasm && bun run build:browser
    bunx playwright install --with-deps chromium firefox
    node proofs/persistent-columnar-table-20261127/lane-browser.mjs lane-results.json chromium 4096 5


## Variable-geometry browser result — Nov 28 (prefer existing vectors)

[Run 46041419660](https://github.com/natanelia/zerocopy/actions/runs/46041419660), head `165bbc4109e4db741ab3e576cc55dd462661301d`. All four jobs succeeded: 140 measured cases (2 engines × 2 sizes × 7 modes × 5 rounds), four real workers, 24 revisions with full verified retained digests. Raw artifacts: [Chromium 4k](https://github.com/natanelia/zerocopy/actions/runs/46041419660/artifacts/15220625885), [Chromium 16k](https://github.com/natanelia/zerocopy/actions/runs/46041419660/artifacts/15221105501), [Firefox 4k](https://github.com/natanelia/zerocopy/actions/runs/46041419660/artifacts/15221405261), [Firefox 16k](https://github.com/natanelia/zerocopy/actions/runs/46041419660/artifacts/15221200508). Medians derived from the per-trial verified JSON lines; warmups excluded.

| Browser/lanes | Full JSON total ms | Direct JSON total ms | Existing lists total ms | Table32 total ms | Table256 total ms | Native copy total ms |
|---|---:|---:|---:|---:|---:|---:|
| Chromium 4096 | 497.45 | 217.81 | 117.24 | 128.24 | 126.03 | 1272.83 |
| Chromium 16384 | 1410.51 | 325.16 | 203.57 | 230.06 | 224.59 | 4303.47 |
| Firefox 4096 | 495.74 | 146.24 | 87.36 | 114.50 | 108.46 | 1881.08 |
| Firefox 16384 | 1056.82 | 235.40 | 116.82 | 165.16 | 166.60 | 6084.94 |

At 16k table32 final used arena 12,527,324 vs lists 13,011,188 bytes (3.7% lower), but direct JSON 11,611,812 bytes; no browser resident-memory claim. Table32 median paired latency/list ratios 1.102/1.163/1.288/1.436; table256 1.197/1.059/1.266/1.397. Tables won only 3 of 40 comparisons to lists. Direct JSON A/A shows some noise but the list advantage is consistent. **Do not promote custom fixed-width directory as a faster default.** Retain experiments; use existing persistent numeric vectors for schema functionality instead of another directory optimization. Existing numeric vector geometry remains packed across leaves, not one contiguous Arrow array. The hybrid uses separate map/list arenas.

### Next: dynamic row identity and bounded slot/geometry reuse

A realistic changing tile cannot keep a fixed number of identities forever, nor should scans visit every deleted slot. The fixed-size proof only soft-deleted rows. Add a proof-only schema integration on existing SharedList/SharedMap (no public format change). Stable external key → private dense slot index, occupied/metadata columns, one packed persistent numeric geometry vector, per-slot logical count and allocated capacity. Compare append-only slot allocation with recycled vacant slots and additionally reuse of old geometry capacity when replacement geometry fits, with immutable COW updates so old readers retain the original contents. This bounds row slots under steady replacement, not the append-only arena itself; old paths and capacity slack still require compaction. Slot numbers are not stable external IDs; never use them as identity across publications. All modes include the same string-key index and materialization/validation; direct JSON and native immutable copy are external controls. Duplicate span-reuse mode is A/A.

At 4096 and 16384 rows run 48 revisions, 10% physical row replacement every fourth revision at similar positions with unrelated UTF-8 keys, ordinary vertex edits and changing viewports, four browser workers. Compare end-to-end, p95, build/first-answer and actual used/capacity bytes plus logical slot/coordinate high-water; no inference of process RSS. Verify removed IDs absent and all live rows, sizes and retained roots at revisions 0/24/48; tests cover deletion-only batch, reuse after deletion, fork, geometry shortening/growing, identity checks and duplicate rejection. This is a functional feasibility step; no claim of universally better performance, arbitrary schema support, compaction, direct Arrow export, or single arena across collections. If span reuse regresses dense replacement, retain slot-only evidence and consider bounded capacity classes only when justified; prioritize actual row insert/delete and compact retained geometry before an integrated public storage design. No merge or deployment; #100 remains on review/publication hold.


## Dynamic identity and reuse results — Nov 28 (reject eager recycling)

[Run 46049425584](https://github.com/natanelia/zerocopy/actions/runs/46049425584), exact head `3dc5b1964af4bf350c85e4faa0a9232bd9f7083b`, 120 measured cases, all four jobs succeeded, full retained digests. [Chromium 16k](https://github.com/natanelia/zerocopy/actions/runs/46049425584/artifacts/15224340562), [Firefox 16k](https://github.com/natanelia/zerocopy/actions/runs/46049425584/artifacts/15224076929), [Chromium 4k](https://github.com/natanelia/zerocopy/actions/runs/46049425584/artifacts/15222999823), [Firefox 4k](https://github.com/natanelia/zerocopy/actions/runs/46049425584/artifacts/15223069826). Warmups excluded; median of five rounds from successful job log JSON.

| 16k, 48 revisions | Append | Reuse slots | Reuse spans | Direct JSON | Native copy |
|---|---:|---:|---:|---:|---:|
| Chromium total ms | 591.47 | 678.06 | 778.77 | 683.39 | 8133.69 |
| Firefox total ms | 671.00 | 764.72 | 963.70 | 1151.54 | 24275.26 |
| Final used arena bytes | 29948688 | 41733680 | 52754640 | 27240340 | n/a |
| Logical row slots | 36040 | 16384 | 16384 | n/a | n/a |
| Logical coordinate slots | 2624142 | 2624142 | 1948074 | n/a | n/a |

Slot reuse saves logical slots but increases actual append-only arena growth by 39.4%; span reuse increases it 76.1% versus append, while slower in both engines. Small sizes show same direction. COW path/block allocation on scattered writes is a plausible explanation; no allocator attribution measured. Reject eager recycling as default. Append was 1.16x/1.72x faster by ratio of medians than direct JSON at 16k, but used 9.9% more arena bytes. No browser resident-memory claim.

### Next: bound append-only growth by generation repacking

A fresh packed generation can reclaim dead logical rows and old geometry spans without scattered updates, but materialization/rebuild may produce large latency spikes and old readers may pin generations. Test only this hypothesis, not another allocator. On same browser fixture, extend to 96 revisions and retain 0/24/48/72/96. Compare append plus duplicate A/A, append repack when physical slots reach 1.5x live count plus duplicate A/A, direct JSON and existing compacted JSON every 24 revisions. Repacking uses only live rows of actual snapshot, creates fresh map/list arenas (dedicated single-owner proof resets module defaults; not a safe general production API), and verifies old/forked/current readers. All edit/rebuild cost is included, with compaction separately timed. Explicitly track distinct named current + held arena used and capacity at each revision and during handoff; after verifying all retained roots, release worker-held history and verify current again. These are reachable-by-design arena accounting figures, not process PSS/GC or a guarantee that JS immediately frees bytes. Include p95 and raw individual compaction spikes, first-answer, fresh rebuild and final/current vs retained memory; if synchronous rebuild is too costly, reject rather than promoting. Native copy already measured in immediately preceding screen, not repeated in this narrower compaction proof. Pinned #100 direct JSON control remains unchanged. No production API, merge, publication or new competing lane.


## Generation repacking — Nov 28: reject eager synchronous rebuild as default

[Run 46056839085](https://github.com/natanelia/zerocopy/actions/runs/46056839085), head `44b448d90919e26efbb247100795d8e56239619a`. Four successful jobs, 120 measured cases, full retained digests. Raw artifacts: [Chromium 16k](https://github.com/natanelia/zerocopy/actions/runs/46056839085/artifacts/15226783820), [Firefox 16k](https://github.com/natanelia/zerocopy/actions/runs/46056839085/artifacts/15226738618), [Chromium 4k](https://github.com/natanelia/zerocopy/actions/runs/46056839085/artifacts/15227086651), [Firefox 4k](https://github.com/natanelia/zerocopy/actions/runs/46056839085/artifacts/15227216493). Parsed measured verified summary JSON from job logs; five rounds per arm, warmup excluded.

| 16,384 lanes, 96 revisions | Append | Repack | Direct JSON | JSON compact |
|---|---:|---:|---:|---:|
| Chromium total ms | 1140.80 | 1744.66 | 1442.66 | 1547.67 |
| Firefox total ms | 751.96 | 1347.38 | 1429.04 | 1514.42 |
| Chromium p95 ms | 34.64 | 54.08 | 47.11 | 54.70 |
| Firefox p95 ms | 23.50 | 36.80 | 44.24 | 48.78 |
| Current-only arena bytes | 47096732 | 12259276 | 43994528 | 11400520 |
| Peak distinct held + current bytes | 47096732 | 96134044 | 43994528 | 89583436 |

Repack reduced current-only arena bytes by 74.0% but more than doubled peak reachable arena bytes while five historical publications were held. Paired total ratios 1.524 Chromium and 1.783 Firefox (4k 1.479 and 1.454). Append A/A 0.981 and 1.018 at 16k. Four rebuilds cost 611.21/570.38 ms in aggregate, versus JSON compaction 74.46/64.56 ms. No browser RSS/GC claim; retaining revisions means retaining whole arena generations. **Do not promote automatic synchronous repacking.** Append remains the baseline; test whether eliminating per-row JS geometry copies can reduce rebuild costs, and quantify the separate effect of bounded retention.

### Next: direct packed copy and retention control

The materializing rebuild reads each live geometry into a Float64Array, turns it into a JS array, then validates and copies the JS array again into the packed destination. Direct rebuild computes live size, copies each range straight into one destination Float64Array, and gathers metadata and key index without row objects. Still copies coordinates, not zero-copy. No runtime changes. Same current-only and retained correctness, stable IDs, empty/fork/old roots, dedicated proof-only reset behavior. Compare original repack vs direct + duplicate direct, append + duplicate append, direct JSON and compacted JSON, 16k lanes, 96 revisions, four real workers, five timed rounds per engine and retention policy. Retain last two named checkpoints versus all five; every expired checkpoint is fully verified by every reader before release, including absent keys; diagnostic digest work is reported separately and excluded from edit-to-answer timing for every arm. Track handoff and reachable bytes before and after expiry, not process PSS. Retention=5 reproduces original lifetime; do not conflate retention change with copy optimization or claim that applications can discard history they still need. Use raw artifacts and paired ratios; if repack remains costly, stop tuning this path and consider coarse independently owned tile generations only with a representative spatial workload. No public API, production change, merge or publication.


## Direct packed rebuild and retention result — Nov 28 (not default eligible)

[Run 46063269735](https://github.com/natanelia/zerocopy/actions/runs/46063269735), head `f8244842d5b7dae6ed4fdbc83888b0bc0cd21d02`: four successful jobs, 140 timed verified cases, five rounds per arm excluding warmup. Raw [Chromium hold2](https://github.com/natanelia/zerocopy/actions/runs/46063269735/artifacts/15229428083), [Chromium hold5](https://github.com/natanelia/zerocopy/actions/runs/46063269735/artifacts/15230655216), [Firefox hold2](https://github.com/natanelia/zerocopy/actions/runs/46063269735/artifacts/15230016864), [Firefox hold5](https://github.com/natanelia/zerocopy/actions/runs/46063269735/artifacts/15230251389). Medians from verified job-log JSON.

| Engine/retention | Append total ms | Original repack total ms | Direct repack total ms | Original → direct rebuild sum ms | Append → direct p95 ms |
|---|---:|---:|---:|---:|---:|
| Chromium 2 | 1100.25 | 1708.50 | 1415.97 | 593.71 → 281.24 | 32.52 → 58.60 |
| Chromium 5 | 1135.98 | 1772.45 | 1447.50 | 597.69 → 299.70 | 32.59 → 56.01 |
| Firefox 2 | 991.18 | 1622.08 | 1294.32 | 681.84 → 323.22 | 30.48 → 54.82 |
| Firefox 5 | 743.94 | 1359.18 | 1041.84 | 571.76 → 279.84 | 24.14 → 39.82 |

Direct copying approximately halves rebuild time but still increases p95 substantially versus append. Current-only 12,259,276 B; peak held + current 54,474,580 B (two checkpoints) or 96,134,044 B (five), against 47,096,732 B append. Final retained two: 33,097,176 B. Distinct arena bytes, not resident memory. Two-checkpoint policy verifies expired roots before release outside timed path; do not compare latency between retention policies causally. Reject synchronous whole-generation repacking as default; retain for explicit compaction research.

### Next: independently owned spatial bands (proof only)

Test eight independently owned spatial bands with existing numeric vectors and persistent global ID-to-band routing map. Rebuild only bands crossing 1.5x slot threshold. Conservative vertical envelopes skip provably disjoint viewport queries, never shrink on edits. Include routing and all publications in timings/accounting. Compare unpartitioned append/A-A, direct repack, optimized JSON/compacted JSON, partition append, partition repack/A-A on identical 16k/96-revision/four-reader runs, both scattered replacements and edits localized to successive bands. Local edits concentrate 10% whole-tile replacements within a band. Stable keys, absent IDs, retained historical roots and final digests checked by every worker; two retained checkpoints. This is a feasibility screen, not a production API, general spatial index, actual map trace or memory reclamation guarantee. Global routing arena remains append-only. If overhead or concentrated rebuilds fail, stop tuning compaction and consider schema API independently. No production change or merge.


## Spatial bands — Nov 28: not a general compaction solution

[Run 46070852292](https://github.com/natanelia/zerocopy/actions/runs/46070852292), exact head `70cc5569d1f5ac1df04cf4e000641c11ca5ef073`: four successful jobs, 160 measured verified cases, 16,384 lanes, four browser workers, 96 revisions, two retained checkpoints. Warmup excluded; medians parsed from verified job-log JSON. Raw [Chromium spread](https://github.com/natanelia/zerocopy/actions/runs/46070852292/artifacts/15233271759), [Firefox spread](https://github.com/natanelia/zerocopy/actions/runs/46070852292/artifacts/15232923152), [Chromium local](https://github.com/natanelia/zerocopy/actions/runs/46070852292/artifacts/15232628234), [Firefox local](https://github.com/natanelia/zerocopy/actions/runs/46070852292/artifacts/15232663450).

| Engine / edits | Append total ms | Partition append ms | Partition repack ms | Append → partition repack p95 ms |
|---|---:|---:|---:|---:|
| Chromium local | 838.19 | 850.07 | 917.96 | 23.38 → 32.97 |
| Firefox local | 776.06 | 696.24 | 839.86 | 26.92 → 29.20 |
| Chromium spread | 1170.78 | 1115.47 | 1373.71 | 31.57 → 52.98 |
| Firefox spread | 829.42 | 768.06 | 1067.88 | 27.32 → 44.86 |

Local edits: peak distinct retained+current arena bytes 46,671,568 → 26,687,908 (42.8% lower), current 20,725,212. Spread: peak 47,096,732 → 66,380,964 (41.0% higher), current 25,014,576. Paired total latency ratios partition repack/append 1.112/1.119 local and 1.173/1.267 spread. Partition append increased arena bytes to 53,174,636 local and 55,656,436 spread. Append A/A ratios 1.020/.975 local and 1.017/.999 spread. No process memory claim. Independently owned arenas can help genuinely localized changes, but global routing and multi-band rebuilds hurt spread churn and p95. Reject automatic partition compaction as a general default; preserve this implementation and do not tune compaction further in this fixture.

### Next: schema API feasibility on existing vectors (proof only)

Use a schema compiler that maps finite numeric, boolean, string and variable numeric array fields to persistent existing SharedLists, optional explicit null via validity columns, stable key index and append-only row identities. No JSON row encoding, new memory format, custom directory, or automatic compaction. Schema signature is metadata, not a security boundary; type/shape checks and exact old roots tested. This narrow prototype requires an explicit id, finite JSON-compatible numeric values (canonical zero), all declared fields present, and no arbitrary nested objects. No schema evolution, public contract, integrated single-buffer format, or claim of zero-copy array materialization. Numeric array get returns a fresh array.

Benchmark identical lane edits against previous hand-written append and #100 direct JSON, with duplicate A/A arms, 4k/16k lanes, Chromium/Firefox, four readers, 48 revisions, five timed rounds. The generalized scan reads predicate fields first, so any scan gain is not solely schema compilation. Browser replay verifies exact historical rows and visible results; separate typed-schema tests exercise nullable strings/numbers/arrays, UTF-8, empty arrays, forks, invalid input, and schema mismatch. This benchmark uses existing numeric lane fields only; nullable/string performance is not established. Keep this as an unverified isolated proof until the run returns. No production changes, new PR, merge or publication. #100 remains held.

## Generic schema feasibility — Nov 28

[Run 46077230542](https://github.com/natanelia/zerocopy/actions/runs/46077230542), exact head `fc4ee64b8140a86ae31f47c3ece0d527d7b25e7d`: all four jobs succeeded, 100 measured verified cases (five rounds × five modes × four engine/size combinations; warmup excluded), four real browser readers, 48 revisions, two retained checkpoints. Medians from raw job-log JSON. Artifacts: [Chromium 4k](https://github.com/natanelia/zerocopy/actions/runs/46077230542/artifacts/15236205435), [Chromium 16k](https://github.com/natanelia/zerocopy/actions/runs/46077230542/artifacts/15236170706), [Firefox 4k](https://github.com/natanelia/zerocopy/actions/runs/46077230542/artifacts/15235767187), [Firefox 16k](https://github.com/natanelia/zerocopy/actions/runs/46077230542/artifacts/15235372324).

| Engine/lanes | JSON direct total ms | Hand-written append total ms | Schema total ms | Hand-written → schema build ms | Hand-written → schema p95 ms |
|---|---:|---:|---:|---:|---:|
| Chromium 4096 | 250.64 | 204.03 | 187.22 | 27.43 → 54.79 | 11.48 → 10.36 |
| Chromium 16384 | 898.69 | 754.40 | 554.70 | 89.24 → 161.73 | 43.76 → 43.44 |
| Firefox 4096 | 298.78 | 209.06 | 178.12 | 22.74 → 38.10 | 11.48 → 9.66 |
| Firefox 16384 | 984.16 | 524.18 | 393.18 | 63.30 → 144.22 | 31.34 → 22.04 |

Median paired schema/append ratios .904/.756 Chromium and .842/.759 Firefox; 19/20 wins overall. A/A append ratios .976/.966 and .963/1.015; schema A/A .957/1.017 and .983/.976. 16k final used arena 29,606,000 B schema vs 29,948,688 B hand-written and 27,240,340 B JSON. No RSS/PSS measurement. The schema scan deliberately filters bounds before building row metadata; hand-written baseline did not. Do not attribute the difference to storage or compiler alone. Cold build is materially slower; schema first reply excludes build. Positive but not a production qualification; current numeric fixture does not establish string/nullable field performance.

### Next: packed schema ingestion and matched predicate control

Keep the same schema, persistent vectors, updates and query path. Add direct pre-sized typed column/payload construction for cold ingest after validation, preserving original schema build as A/A and A/B control. Hand-written append-predicate control checks the same cheap bounds before materializing metadata. Include build + first reply separately, point/attach/mutation p95, scan and full replay; verify exact rows, nullable/string/array correctness, duplicates, collision, empty input and subsequent edits. Six balanced rounds across six modes, same four browser/size cells. No new production runtime, no merge or publishing. A useful cold improvement must not be inferred until results return; mixed string/nullable throughput and larger representative workloads remain next gates. #100 still draft and no human review, main unchanged.


## Packed ingestion and matched predicate — Nov 28

[Run 46082132617](https://github.com/natanelia/zerocopy/actions/runs/46082132617), exact head `30d781c15dd63f7dec317b9f25c5f9bb0e118f9e`. All four jobs succeeded, 144 measured verified cases (6 balanced rounds × 6 modes × 4 engine/size cells, warmups excluded). Medians recalculated from full verified job-log JSON, including paired ratios by round. Raw artifacts: [Chromium 4k](https://github.com/natanelia/zerocopy/actions/runs/46082132617/artifacts/15237710514), [Chromium 16k](https://github.com/natanelia/zerocopy/actions/runs/46082132617/artifacts/15237283446), [Firefox 4k](https://github.com/natanelia/zerocopy/actions/runs/46082132617/artifacts/15237443910), [Firefox 16k](https://github.com/natanelia/zerocopy/actions/runs/46082132617/artifacts/15236279883).

| Engine / lanes | Original schema → packed build ms | Build + first reply (original → packed) ms | Matched numeric total ms | Packed schema total ms | Direct JSON total ms |
|---|---:|---:|---:|---:|---:|
| Chromium 4096 | 68.84 → 51.44 | 179.54 → 163.43 | 224.28 | 253.22 | 341.55 |
| Chromium 16384 | 128.64 → 90.08 | 204.61 → 172.59 | 414.82 | 455.98 | 691.10 |
| Firefox 4096 | 39.12 → 26.82 | 144.76 → 133.21 | 169.62 | 177.48 | 301.31 |
| Firefox 16384 | 136.42 → 95.56 | 315.07 → 260.31 | 393.89 | 417.85 | 1014.42 |

Median paired packed/original build ratios .757/.712 Chromium and .691/.665 Firefox. Packed versus matched numeric total paired ratios 1.132/1.081 and 1.073/1.072. At 16k, p95 matched numeric/packed 25.51/33.22 ms Chromium, 25.60/27.60 ms Firefox. Final used arena bytes unchanged at 29,606,000 schema, versus 29,948,688 hand-written and 27,240,340 JSON. No process RSS/PSS claim. Cold packed ingestion is a useful schema improvement; matching cheap predicates removes the previously reported speed advantage over hand-written storage. Keep the schema as a functionality proof, not a claim of faster numeric scans or a new runtime default.

### Next gate: mixed nullable metadata replay

Test the existing schema storage rather than optimize more numeric-only fixtures. Add nullable UTF-8 road labels, nullable speed limits, review flags, and nullable variable-length numeric connection lists; metadata changes independently on some revisions and new identities have varied values. Identical initial rows, edits, viewport predicates (including review and speed), and visible metadata materialization for JSON full scan, pinned #100 selective JSON scan and its duplicate, original schema ingest and packed schema ingest plus duplicate. Full point results and retained digests include all new fields; expired roots and deleted keys remain checked. Six paired rounds, 4k/16k lanes, four browser readers, 48 revisions, same retention. This is a synthetic structured workload, not actual user map data; no 100k/1M or real application claim yet. No production code, new PR, merge, preview deletion or publication. #100 remains draft on scope/review hold. If mixed performance fails, investigate measured phase overhead before any further runtime work.


## Mixed nullable metadata qualification — Nov 28

[Run 46087917233](https://github.com/natanelia/zerocopy/actions/runs/46087917233), head `a5573b588f1b22752b6cc293532defd1064053c7`: all four jobs succeeded, 144 measured verified cases, six balanced rounds (0–5; -1 excluded), six modes, four actual browser readers, 48 revisions. Raw artifacts: [Chromium 16k](https://github.com/natanelia/zerocopy/actions/runs/46087917233/artifacts/15240580102), [Firefox 16k](https://github.com/natanelia/zerocopy/actions/runs/46087917233/artifacts/15240316841), [Chromium 4k](https://github.com/natanelia/zerocopy/actions/runs/46087917233/artifacts/15240246286), [Firefox 4k](https://github.com/natanelia/zerocopy/actions/runs/46087917233/artifacts/15239329787). Medians from complete verified job-log JSON.

| Engine / lanes | Direct JSON total → packed schema total ms | Direct → schema p95 edit ms | Direct → schema p95 mutation ms | Direct → schema p95 scan ms | Schema/direct paired total ratio |
|---|---:|---:|---:|---:|---:|
| Chromium 4096 | 168.00 → 167.50 | 9.84 → 9.73 | 3.93 → 6.77 | 9.24 → 4.28 | 1.011 |
| Chromium 16384 | 734.45 → 645.00 | 40.84 → 46.91 | 22.72 → 36.87 | 41.18 → 15.14 | .879 |
| Firefox 4096 | 359.73 → 270.00 | 19.44 → 15.07 | 8.52 → 8.94 | 18.11 → 8.96 | .746 |
| Firefox 16384 | 863.79 → 492.39 | 54.43 → 34.50 | 25.04 → 25.96 | 35.76 → 12.92 | .568 |

JSON A/A total ratios .990/1.008 Chromium, 1.024/1.025 Firefox. Packed schema versus original build medians at 16k: 151.46 vs 217.38 ms Chromium, 122.45 vs 188.53 Firefox. Final distinct used arena bytes 32,555,824 vs 30,238,132 JSON (7.7% higher); at 4k 8,388,260 vs 7,347,860 (14.2% higher). No process memory claim. Chromium 16k p95 mutation regresses ~62%; faster scans alone do not clear the interactive gate. No universal win, no default or production PR.

### Next: eliminate intermediate JS arrays during variable-payload bulk append

The measured Chromium mutation tail is the limiting phase; source inspection shows full validated geometry and connections appended element-by-element to growable JS arrays, then converted to Float64Array before persistent append. Hypothesis, not a measured attribution: for 10% replacement bursts, sizing and directly filling numeric payloads will lower transient allocation and mutation time. Keep same layout, validation, operations and persistent updates. Count append lengths after validation; allocate exact typed buffers and verify offsets/lengths. Compare packed ingest + original edit and duplicate against packed ingest + direct payload edit and duplicate, and pinned #100 JSON + duplicate, on unchanged mixed fixture and 4k/16k Chromium/Firefox. No skipping validation, no change to point or scan paths; all historical roots, nulls, signed zero, mixed length, invalid rows, deleted keys and final digests remain checked. Report paired total, bulk revision mutation/round-trip p95, sparse controls, and used bytes separately; no RSS/GC claim absent direct measurement. If not useful, reject instead of tuning further. Proof-only, main and #100 unchanged, no merge/publication.


## Packed variable-payload mutation result — Nov 28

[Run 46093488201](https://github.com/natanelia/zerocopy/actions/runs/46093488201), exact head `62895cf107635163b2d13aeca722723bc44c947c`: four successful jobs; 144 verified measured cases, six rounds per mode/cell, warmups excluded. Recalculated from full verified job logs. Artifacts: [Chromium 4k](https://github.com/natanelia/zerocopy/actions/runs/46093488201/artifacts/15242396057), [Chromium 16k](https://github.com/natanelia/zerocopy/actions/runs/46093488201/artifacts/15242372017), [Firefox 4k](https://github.com/natanelia/zerocopy/actions/runs/46093488201/artifacts/15241874820), [Firefox 16k](https://github.com/natanelia/zerocopy/actions/runs/46093488201/artifacts/15241539253).

| Engine / lanes | JSON direct total ms | Original packed total ms | Direct-payload total ms | Original → direct p95 mutation ms | Original → direct p95 edit ms | Median paired direct/original total |
|---|---:|---:|---:|---:|---:|---:|
| Chromium 4096 | 194.28 | 182.32 | 191.50 | 7.01 → 6.55 | 9.86 → 9.90 | .972 (5/6) |
| Chromium 16384 | 441.71 | 405.89 | 379.07 | 24.25 → 20.01 | 29.05 → 26.64 | .929 (5/6) |
| Firefox 4096 | 355.93 | 276.39 | 268.88 | 10.00 → 8.14 | 15.39 → 16.78 | .977 (6/6) |
| Firefox 16384 | 440.37 | 262.09 | 247.44 | 15.80 → 14.05 | 19.36 → 19.74 | .949 (6/6) |

Paired mutation ratios .857/.836 Chromium, .848/.904 Firefox. Paired total versus direct JSON .976/.850 and .753/.560. Schema original A/A total ratios .986/.988 and .956/1.004; direct-payload A/A .947/.970 and 1.009/.980; JSON A/A 1.026/.994 and .993/.981. Direct payload is a modest useful proof-only simplification of transient allocation, not a major end-to-end win. At 16k Chromium JSON p95 edit 25.93 ms and mutation 15.10 ms, still better than direct payload; Firefox p95 edit 27.34 ms and mutation 14.69 ms. Arena bytes unchanged versus original schema, 32,555,824 versus 30,238,132 JSON (7.7% higher). No browser process memory or GC measurement. The new logs use different CI hosts than prior runs; do not compare absolute elapsed across runs. Keep the direct-payload implementation for scale qualification, do not promote default or claim universal win. Stop small numeric and compaction tuning.

### Next gate: 100k mixed records, matched scan and point-heavy replay

Same fixture, current main and pinned #100 JSON control; no production runtime change. Compare only direct selective JSON and direct-payload schema, each with independent A/A duplicate. Four balanced rounds per engine/workload (every arm occupies each order position once) plus warmup. 100k live rows, four real browser readers, 48 revisions, 10% identity replacement every fourth revision, two retained named checkpoints. Standard spread uses prior viewport/point cadence. Spread-point exercises 128 independently selected point reads per worker per revision and scans on initial attachment and every twelfth revision starting at revision 1. Same mutations, full output checks and retention across arms; not a point-only microbenchmark. Report cold build + first correct reply, full timed replay, sparse and replacement phase p95 separately, scan count and arena used/capacity. Bound diagnostic peak allocation by hashing fixed-size ordered chunks and hashing their digests; still verify every field and absent ID at retained/expired roots. Diagnostic hashing is untimed in both arms, not a storage optimization or comparable digest to old runs. 45-minute bounded read-only proof job, no secrets, no new production PR or publication. If scale/point-heavy loses, document the tradeoff and avoid further speculative tuning. Synthetic map-like fixture, not a proprietary or real map trace. No process memory claims. #100 remains draft with no formal review and no scope-matched publication authority, main unchanged.


## 100k mixed-record qualification — Nov 28

[Run 46097863881](https://github.com/natanelia/zerocopy/actions/runs/46097863881), exact head `3dbf464162c3fc8ea6baac535b065d97bfea1c7b`: four successful jobs, 64 timed verified cases (four balanced rounds × four arms × four engine/workload cells), all 16 schema/JSON paired total comparisons favored schema. All four readers verified current, retained and expired roots. Raw [Chromium scan](https://github.com/natanelia/zerocopy/actions/runs/46097863881/artifacts/15244576802), [Chromium point](https://github.com/natanelia/zerocopy/actions/runs/46097863881/artifacts/15244736276), [Firefox scan](https://github.com/natanelia/zerocopy/actions/runs/46097863881/artifacts/15244326632), [Firefox point](https://github.com/natanelia/zerocopy/actions/runs/46097863881/artifacts/15244731378). Recalculated medians and median paired ratios from complete verified job-log JSON, excluding round -1.

| Engine/workload | JSON → schema total ms | JSON → schema cold build + first reply ms | JSON → schema p95 edit ms | JSON → schema p95 point ms | JSON → schema bulk p95 mutation ms | Paired total ratio |
|---|---:|---:|---:|---:|---:|---:|
| Chromium scan | 3113.79 → 1981.28 | 1012.61 → 704.72 | 199.05 → 139.63 | 2.91 → 3.38 | 123.19 → 156.74 | .643 |
| Firefox scan | 4514.81 → 1746.82 | 1340.50 → 697.40 | 301.81 → 120.83 | 2.44 → 2.04 | 167.99 → 118.44 | .384 |
| Chromium point | 2209.70 → 1840.45 | 919.92 → 686.16 | 144.21 → 130.45 | 9.08 → 10.75 | 113.95 → 147.49 | .830 |
| Firefox point | 2142.72 → 1434.44 | 1115.49 → 638.05 | 132.58 → 99.53 | 4.94 → 7.87 | 149.37 → 108.36 | .673 |

A/A total ratios (JSON/schema): Chromium scan 1.001/.984, point .997/.995; Firefox scan .990/1.010, point .995/1.010. 100k current used arena bytes 196,618,680 JSON versus 204,103,268 schema (+3.8%); allocated capacities 196,673,536 versus 204,144,640. Arena bytes are not process memory. Schema's point-heavy total win includes four full scans per replay (plus initial scan), not a point-only win. Chromium bulk mutation paired ratio 1.288 scan and 1.311 point; point-heavy bulk edit-to-answer ratio 1.261. Point-heavy paired point p95 ratios 1.196 Chromium and 1.567 Firefox. Sparse mutation medians .67→1.17 ms Chromium point and .45→.76 Firefox point. Scan p95 paired ratios .383/.346 Chromium and .253/.228 Firefox. Substantial end-to-end gains at scale, but a material bulk/point regression remains. No default or production PR, no 1M claim, no main changes. This is still a synthetic map-like workload, not a production trace.

### Next: bounded phase attribution, not another speculative optimization

At 100k and 10k replacement bursts, instrument only the schema proof's input validation/index lookups, payload sizing/allocation, mutation-plan construction, per-column persistent updates, and key-index mutations. Separate point lookup from full row materialization in actual workers. Same 100k point-heavy trace, both browsers, same four readers and retained correctness. Compare uninstrumented schema/A-A versus instrumented schema/A-A with four balanced rounds. Report raw stage timings, column append/patch counts and per-column elapsed, point lookup/materialization aggregates per worker per revision; do not infer causation if instrumentation overhead materially changes latency. Prior pinned JSON benchmark already established the control and is not repeated in this attribution-only run. No new storage strategy, runtime code, PR or publication. If measured stages do not reveal an actionable proportional fix, stop micro-tuning and focus on production semantics/real application integration once #100 is resolved.


## 100k phase attribution — Nov 28

[Run 46102762214](https://github.com/natanelia/zerocopy/actions/runs/46102762214), exact head `8e15aba14e10d73d8858d8c22f34c23de66ab458`: both jobs passed; 32 timed verified cases, four balanced rounds per arm per browser, warmup excluded. Raw [Chromium](https://github.com/natanelia/zerocopy/actions/runs/46102762214/artifacts/15246427829), [Firefox](https://github.com/natanelia/zerocopy/actions/runs/46102762214/artifacts/15246187532). Recomputed medians from complete verified log JSON. 100k mixed rows, four readers, 48 revisions including twelve 10k replacement bursts.

| Engine | Uninstrumented → instrumented total ms | Bulk validation + lookup ms | Payload sizing ms | Planning ms | Apply columns ms | Index writes ms | Point lookup / materialization ms |
|---|---:|---:|---:|---:|---:|---:|---:|
| Chromium | 1488.65 → 1529.47 | 525.18 | 7.50 | 305.01 | 96.59 | 132.24 | 125.57 / 487.57 |
| Firefox | 1150.66 → 1117.42 | 321.62 | 13.22 | 206.88 | 78.77 | 127.22 | 105.43 / 340.99 |

Stage totals aggregate twelve bulk revisions before taking medians. Point parts aggregate worker times across all 48 revisions; not wall-clock latency, and not additive to replay wall time. Validation/lookup plus planning are ~78% Chromium and ~71% Firefox of the five median stage sums. Materialization ~79%/~76% of measured lookup+materialization. Instrumented total is +2.7%/-2.9% by ratio of medians; duplicate arm totals uninstrumented/instrumented 1501.26/1510.27 Chromium, 1133.95/1124.95 Firefox. Timers perturb paths and cannot isolate validation from lookup. Bulk p95 mutation uninstrumented/instrumented 123.35/130.99 ms Chromium, 88.15/84.87 Firefox. No measured process memory. Do not attribute earlier JSON gaps to these phases alone.

### Next: direct fresh-row column append, one measured hypothesis

Most planning time is outside persistent column operations. Source inspection shows each new row dispatches every field through a dynamic write planner and grows scalar JS arrays, even when every insertion is a fresh identity. Reuse the cold packed column builder for such batches: size variable payloads, append preallocated scalar/payload columns with old payload offsets, patch only removed occupancy, preserve same index operations and prior full validation. Existing-row/mixed edits fall back unchanged. Preserve layout, row identity, old roots, nullable UTF-8, empty arrays, signed zero, collision and failure behavior. Both baseline and candidate share the factored cold builder. No skipped validation, no point-read change, no new production API. Compare previous packed bulk and new column bulk, each with duplicate A/A, four balanced rounds, both 100k scan and point workloads, both browsers, four actual workers, same checks/retention; record paired bulk p95, total and sparse controls, arena bytes. If this doesn't materially reduce bulk tail without regressions, stop this optimization rather than tune small cases. No new production PR, main change, merge or deployment; #100 still on draft/review/publication hold.


## Fresh-column append qualification — Nov 28

[Run 46107878075](https://github.com/natanelia/zerocopy/actions/runs/46107878075), exact head `844bda7c7bd5d65c7be8bb91a5263e327000fe8d`: all four jobs passed, 64 timed cases verified, four balanced rounds per arm per engine/workload, warmup excluded. Recomputed from complete job-log JSON. Raw artifacts [Chromium scan](https://github.com/natanelia/zerocopy/actions/runs/46107878075/artifacts/15248462689), [Chromium point](https://github.com/natanelia/zerocopy/actions/runs/46107878075/artifacts/15248278136), [Firefox scan](https://github.com/natanelia/zerocopy/actions/runs/46107878075/artifacts/15248462659), [Firefox point](https://github.com/natanelia/zerocopy/actions/runs/46107878075/artifacts/15247744820). Same synthetic 100k mixed rows, four workers, 48 revisions and twelve 10k replacement bursts.

| Engine/workload | Old → fresh columns total ms | Old → fresh columns bulk p95 mutation ms | Old → fresh columns point p95 ms | Old → fresh columns cold build + first ms |
|---|---:|---:|---:|---:|
| Chromium scan | 1910.33 → 1858.64 | 146.66 → 118.67 | 3.33 → 3.20 | 673.05 → 668.62 |
| Chromium point | 1809.04 → 1770.91 | 150.11 → 117.22 | 10.26 → 9.87 | 684.43 → 693.10 |
| Firefox scan | 1488.10 → 1428.11 | 127.35 → 96.46 | 1.51 → 1.65 | 595.96 → 574.87 |
| Firefox point | 1633.33 → 1544.05 | 118.12 → 110.66 | 10.65 → 10.48 | 696.40 → 698.18 |

13/16 paired primary-arm totals favored fresh columns; ratio-of-medians total gains 2.1–5.5%, bulk p95 reductions 6.3–24.3%. Duplicate-arm totals old/fresh: Chromium scan 1892.16/1848.22, point 1856.06/1751.09; Firefox scan 1469.00/1414.34, point 1641.82/1543.66. The modest total gains are not uniform; Firefox scan point p95 rose ~0.14 ms. No direct JSON arm in this run, so do not claim the previous JSON bulk gap is eliminated by cross-run comparison. Arena used unchanged at 204,103,268 bytes in all arms (two arenas, not process memory). Keep as proof-only fresh insert path, no further bulk tuning. Main unchanged, #100 still draft without formal review or scope-specific publication approval.

### Next gate: direct full-row materialization

The earlier attribution identified materialization as 76–79% of measured worker point processing, not wall-clock. The current row decoder allocates a mapped entry array and one pair per field, and looks descriptors up by name even though it already iterates them. Test a direct loop over resolved descriptors using the identical field decoder; preserve independent returned objects/arrays, key order, misses, collision checks, bounds checks, signed zero and retained snapshots. Both arms share factored field decoding and fresh-column bulk; change only the full-row get path (scan path stays unchanged). Four balanced rounds plus warmup, two independent duplicates, 100k scan and point-heavy browser traces, same correctness, historical roots and arena checks. Assess absolute point and total latency, A/A noise, and regressions; no claims before raw results, no more small materialization tuning if no meaningful win. No production PR or deployment.


## Direct full-row read qualification — Nov 28

[Run 46112290698](https://github.com/natanelia/zerocopy/actions/runs/46112290698), exact head `9efa63b9a986475165d4725cf5d2337c527b0ec8`: four successful jobs, all 64 timed cases verified, four balanced measured rounds per arm per engine/workload. Recomputed from complete verified job-log JSON (round -1 excluded). Raw artifacts: [Chromium scan](https://github.com/natanelia/zerocopy/actions/runs/46112290698/artifacts/15250596100), [Chromium point](https://github.com/natanelia/zerocopy/actions/runs/46112290698/artifacts/15250152044), [Firefox scan](https://github.com/natanelia/zerocopy/actions/runs/46112290698/artifacts/15250796220), [Firefox point](https://github.com/natanelia/zerocopy/actions/runs/46112290698/artifacts/15249279947).

| Engine/workload | Original → direct-row total ms | Original → direct-row point p95 ms | Paired total ratio (candidate/base) | Paired point ratio |
|---|---:|---:|---:|---:|
| Chromium scan | 1495.49 → 1498.13 | 2.73 → 2.78 | .998 | 1.031 |
| Chromium point | 1344.68 → 1308.52 | 8.11 → 6.84 | .961 | .848 |
| Firefox scan | 1726.17 → 1743.34 | 2.34 → 2.33 | 1.002 | 1.136 |
| Firefox point | 953.39 → 1018.08 | 5.68 → 5.47 | 1.072 | .984 |

Total wins 8/16. A/A total paired ratios (original, direct) Chromium scan 1.000/1.000, point .977/1.048; Firefox scan .995/.996, point 1.060/.970. Chromium point duplicate candidate/base total 1.031, point p95 .996: the primary point gain does not reproduce in the duplicate. Firefox point total regresses within substantial baseline A/A variation. All arms end at 204,103,268 used arena bytes. **Reject the direct-row optimization as unproven, retain only as historical proof; use fresh-column append with original get for subsequent qualification.** No more small row materialization tuning. No direct JSON control here; no cross-run speedup claim. #100 exact head and main unchanged; automated review has no actionable findings but formal reviews remain empty and the draft/publication gate is unchanged.

### Next gate: long-lived mixed storage, measured process memory

The 100k fixture retains 220k allocated row slots after just twelve replacement bursts; 204 MB arena data is not actual resident memory, and neither snapshot expiration nor unused slots necessarily returns memory. Before attempting 1M rows or additional storage algorithms, test 96 revisions (24 10k replacement bursts) with four actual readers, two retained checkpoints, scan-heavy cadence, same mixed fixture, pinned #100 selective JSON versus best qualified schema (fresh-column append with original get), each duplicated in four balanced rounds. Report cold/settled latency, per-revision arena growth, retained/expired full verification and actual sampled Linux descendant-process PSS (proportional set size counts shared physical pages proportionally) during each fresh browser trial. Sampler uses asynchronous ps and /proc/<pid>/smaps_rollup reads, records elapsed time, process count and read failures; no missing process is treated as zero, use complete samples only. This is whole-trial sampled browser/driver descendant memory including reference fixture and untimed verification, not storage-only RSS, exact instantaneous peak or GC attribution. Record A/A variation and no universal browser/process claim. No runtime changes, new PR, merge or publication. Only this new proof run; no repeat of prior direct-row benchmark.


## Long-churn failure and bounded recovery — Nov 28

[Run 46116426311](https://github.com/natanelia/zerocopy/actions/runs/46116426311), exact head `e01976604a866aed2d620dc0caa1cbc413f9e4fa`: both Chromium and Firefox passed six schema unit tests but the browser replay trapped inside the **JSON control's** SharedMap.deleteMany → Arena.delete → WebAssembly path before any complete trial was logged. No verified comparative memory or timing results. Artifacts [Chromium](https://github.com/natanelia/zerocopy/actions/runs/46116426311/artifacts/15251453619) and [Firefox](https://github.com/natanelia/zerocopy/actions/runs/46116426311/artifacts/15251916344) contain setup/hash/partial logs, not completed trial JSON.

Likely cause, not yet proven: current main's memory.ts defaults to 256 MiB per arena; Rust memory.rs ensure_capacity traps if memory.grow fails. Prior 48-revision JSON control already used 196,618,680 B in its arena. The 96-revision trace increases cumulative replacements to 240k. A trap alone does not establish exhaustion versus another invariant failure. Test a single matched 512 MiB maximum **per arena** for both JSON and schema, using public configureMemory before any allocations in the fresh page; no runtime change, no change to initial reservation policy or actual logical workload, no claim of bounded memory or safe default. Preserve original four balanced rounds, worker checks, retention, PSS sampler and pinned #100 control. Capture mode, failing revision, last verified used/capacity, post-failure arena usage if available and partial PSS/stack even on failure. If successful, results apply only under this larger cap; document that default-cap behavior failed and investigate compaction/reuse and graceful allocation failure before production. If it still traps, isolate the minimal failing sequence rather than repeating. Main unchanged, #100 still draft with no formal review; no production PR, merge or publication.


## Long-churn recovery and memory qualification — Nov 28

[Run 46121147439](https://github.com/natanelia/zerocopy/actions/runs/46121147439), exact head `204413df7ca054435cfd35a509e24f714ca9d51a`: both jobs passed, 32 timed verified cases, four balanced measured rounds per arm and engine, warmup excluded. Raw artifacts [Chromium](https://github.com/natanelia/zerocopy/actions/runs/46121147439/artifacts/15253719637) and [Firefox](https://github.com/natanelia/zerocopy/actions/runs/46121147439/artifacts/15253724869). Recomputed medians of complete verified job-log JSON. 100k synthetic mixed rows, four actual workers, 96 revisions, 24 x 10k replacements, retention two checkpoints with full digest of each expiring and remaining checkpoint in all readers. Matched 512 MiB per-arena ceiling (not a new default).

| Engine | JSON → schema total ms | Build + first ms | Scan p95 ms | Mutation p95 ms | Point p95 ms | Whole-trial sampled peak PSS MiB |
|---|---:|---:|---:|---:|---:|---:|
| Chromium | 7053.20 → 4245.58 | 1083.31 → 792.27 | 167.86 → 61.00 | 129.57 → 132.66 | 3.48 → 3.68 | 3380.70 → 2289.03 |
| Firefox | 9560.79 → 3902.79 | 1377.41 → 711.57 | 222.18 → 60.16 | 150.74 → 105.87 | 2.86 → 2.64 | 1921.15 → 2404.09 |

Duplicate arm total medians JSON/schema: Chromium 7295.31/4279.88, Firefox 9569.91/3902.66; duplicate PSS 3185.38/2268.94 and 1901.37/2449.26 MiB. PSS includes the complete browser/driver tree, reference rows, and separately timed exhaustive verification; it is sampled at 250ms, not storage-only or exact instantaneous peak. Chromium favors schema, Firefox materially regresses in this metric. No universal process-memory win. JSON used 318155132 B (303.42 MiB) in one arena at end, exceeding the previous 256 MiB per-arena ceiling; successful recovery strongly supports capacity exhaustion in the prior run, but exact failed allocation was not instrumented there. Schema used 323101436 B across two arenas (308.13 MiB) with 340k slots for 100k live rows. No compaction, same current bytes even after history release: freeing JS references alone cannot reclaim unreachable content inside a live append-only arena. Not a long-running production guarantee. #100 unchanged draft, no formal approval, no main changes.

### Next: matched live-generation compaction proof

Compare uncompact JSON and best qualified schema with a fixed 48-revision repack cadence for each, at the same 512 MiB ceiling and four balanced measured rounds. Prior run provides duplicate-arm noise context; do not compare across runner hardware for a precise speedup. JSON uses existing compact(map); schema gathers occupied slots and directly copies live variable numeric ranges and scalar columns into newly allocated arenas, rebuilds key-to-slot index, preserves nullable/empty/UTF-8 data and all old snapshots. Only in the dedicated single-writer proof reset module default arenas; not safe as a general public API. No slot identifiers escape. Include both compaction pauses in measured edit-to-answer, named retained and distinct old/new handoff bytes, current arena bytes after release, whole-trial PSS and exact full digests. Unit test old reader attachment, multiple generations, slot count, edits after repack, empty roots and distinct arena IDs. The two-generation overlap can increase peak memory despite lowering final used bytes; no claim until qualified. Fixed cadence is an experimental control, not a proposed default. If overlap/latency gates fail, record rather than ship. No production changes, new PR, merge, preview deletion or publication.


## Matched generation compaction decision — Nov 28

[Run 46125991455](https://github.com/natanelia/zerocopy/actions/runs/46125991455), exact head `fd490c033445ab779d2f829ffb66af0c0bec2f2e`: both browser jobs passed, 32 verified timed cases (four balanced rounds per arm and engine, warmup excluded). Recomputed from complete job-log JSON; raw artifacts [Chromium](https://github.com/natanelia/zerocopy/actions/runs/46125991455/artifacts/15255792948), [Firefox](https://github.com/natanelia/zerocopy/actions/runs/46125991455/artifacts/15256301129). Same 100k mixed rows, 96 revisions, 24 × 10k replacements, four readers, two held checkpoints, matched 512 MiB cap per arena. Fixed repack every 48 revisions.

| Engine | JSON no repack → repack total ms | Schema no repack → repack total ms | Schema bulk edit p95 ms | Schema two repacks ms | Schema sampled peak PSS MiB |
|---|---:|---:|---:|---:|---:|
| Chromium | 5425.37 → 5462.11 | 3045.33 → 3888.94 | 120.24 → 472.98 | 829.03 | 2259.32 → 1974.49 |
| Firefox | 7309.78 → 7470.70 | 3193.37 → 3977.52 | 134.04 → 523.09 | 835.79 | 2566.10 → 2551.19 |

Schema current used bytes 323101436 → 81489600 (−74.8%), slots 340000 → 100000; JSON 318155132 → 80653932 (−74.6%). But schema distinct held arena bytes at final checkpoint 281967020, peak handoff 345076912 versus no-repack 323101436; release leaves 81489600 current used bytes, not proof of immediate resident memory release. JSON final held 282857216, peak handoff 338067524. Whole-trial browser/driver sampled PSS includes untimed exhaustive checks; JSON repack PSS 3452.22 → 1993.12 Chromium, 1977.84 → 2270.65 Firefox. Schema repack total is 1.40× / 1.88× faster than matched JSON repack by median, but its own total is 27.7% / 24.6% slower and bulk tail ~3.9× worse; synchronous pause remains unacceptable as default. Two schema repacks take ~3.3–3.5× JSON time. Retain scalar compaction as proof baseline, no production/default recommendation.

### Next gate: bounded numeric gathers and contiguous payload copies

Source review identifies one numeric list get per live slot per field and one range copy per nonempty array, including a second read of array offsets/counts after validation. Test one bulk numeric source copy per scalar column (temporary source plus dense destination), reuse gathered numeric metadata for validation, and coalesce adjacent source payload ranges without changing slot order or array contents. Preserve scalar path and validation, nonnumeric fields, key index checks, nulls, and old reader generations. Candidate and scalar control each duplicated in four balanced fresh browser rounds, same 100k replay and fixed cadence; compare compaction time, bulk p95, end-to-end, current/held/peak bytes and sampled PSS. Additional unit coverage for reordered payloads, holes, numeric ids, UTF-8, null/empty arrays and old attached readers. No measured gain yet; reject if tails or memory regress materially. This is not a general compaction API, and stable bounded memory still requires a retention-aware policy. #100 still held in draft, formal review list empty; main unchanged. No new PR or publication.


## Range-copy compaction qualification — Nov 28

[Run 46130709273](https://github.com/natanelia/zerocopy/actions/runs/46130709273), exact head `2248c4ac1cb30f662cf894bc0c2dc1aaf8b416ea`: both jobs passed, 32 timed verified cases, four balanced measured rounds per arm/engine (warmup excluded). Recomputed complete job-log JSON; raw artifacts [Chromium](https://github.com/natanelia/zerocopy/actions/runs/46130709273/artifacts/15258246027), [Firefox](https://github.com/natanelia/zerocopy/actions/runs/46130709273/artifacts/15258057095).

| Engine | Scalar → range total ms | Two repacks ms | Bulk edit p95 ms | Sampled peak PSS MiB |
|---|---:|---:|---:|---:|
| Chromium | 3226.87 → 3174.23 | 709.79 → 629.38 | 386.53 → 369.42 | 2114.43 → 2175.95 |
| Firefox | 3893.20 → 3778.82 | 851.12 → 771.25 | 522.50 → 508.78 | 2589.04 → 2633.45 |

All 8 primary and all 8 duplicate paired totals favor range copies; median total gains only 1.6–2.9%, within some A/A variability (individual A/A total ratios .97–1.04), two-repack time down 9.4–11.3%. Duplicate total medians scalar/range: Chromium 3264.54/3197.07, Firefox 3848.01/3744.43; duplicate PSS 2127.04/1933.49 and 2536.46/2580.94 MiB. Firefox point p95 1.68 → 2.21 ms on primary; duplicate 2.05 → 2.16. Same used bytes after release 81489600 and peak handoff 345076912. PSS remains noisy whole-tree sampled memory, not storage-only. Range copies do not solve the hundreds-of-ms pauses; keep as proof control, not a production optimization or default. No more tiny synchronous compaction tuning.

### Next gate: independently compactable shards

Eager scattered slot/span recycling was already rejected on actual arena growth and throughput in run 46049425584. Try separating lifetime domains instead: four independently allocated map/list arena pairs, stable numeric-id partition, same schema and range compaction, no global production contract change. Compare unsharded range baseline, all four shards repacked together every 48 revisions, and one shard repacked every 12 revisions (duplicate stagger arm for A/A). Over 96 revisions each shard gets two repacks in both shard variants; staggered current bytes at end are expected to differ because last repack ages differ. Compare aggregate high-water and final used/live arena bytes, per-arena cap caveat (512 MiB each, not a matched aggregate hard limit), sampled PSS, maximum individual edit and repack pause, all-edit and bulk/sparse p95, total latency, startup/scan/point, exact current/retained worker results. Note staggered compactions occur on bulk revisions in this fixture; no hidden deferred work. No assumption of uniform partition workloads or general public sharding API; numeric IDs are proof-only and old roots keep their original arenas. If extra arena/attachment costs outweigh lower maximum pauses, reject instead of shipping. Same 100k spread churn, four workers and two named retained checkpoints, four balanced measured rounds. Synchronous sharding isolates partition overhead, stagger duplicate estimates noise, prior range run supplies baseline A/A context, not cross-run speed proof. No new production PR or deployment; #100 still held in draft with no formal reviews and main unchanged.


## Staggered shard compaction decision — Nov 28

[Run 46135200506](https://github.com/natanelia/zerocopy/actions/runs/46135200506), exact head `aaf79338928a933d3d05756fc2ddc2cdd0273045`: both jobs succeeded, all 32 timed cases verified, four balanced rounds per mode/engine (warmup excluded). Raw artifacts [Chromium](https://github.com/natanelia/zerocopy/actions/runs/46135200506/artifacts/15260070514), [Firefox](https://github.com/natanelia/zerocopy/actions/runs/46135200506/artifacts/15259059970). Medians recomputed from complete verified job-log JSON. 100k rows, four readers, 96 revisions, 24 replacement bursts, two held checkpoints.

| Engine / metric (ms unless noted) | Unsharded | Four sync | Four stagger | Stagger duplicate |
|---|---:|---:|---:|---:|
| Chromium total | 5057.29 | 5138.55 | 5196.89 | 5242.94 |
| Chromium build + first | 719.98 | 892.66 | 883.33 | 871.45 |
| Chromium max edit | 676.95 | 722.32 | 351.28 | 375.79 |
| Chromium max repack | 555.19 | 576.55 | 199.44 | 205.31 |
| Chromium bulk edit p95 | 624.32 | 560.03 | 315.74 | 317.32 |
| Chromium all edit p95 | 140.55 | 154.17 | 253.26 | 250.14 |
| Chromium peak sampled PSS MiB | 2064.30 | 1963.88 | 2222.74 | 2245.96 |
| Firefox total | 4096.29 | 4372.14 | 4160.89 | 4109.73 |
| Firefox build + first | 644.61 | 777.32 | 755.49 | 745.27 |
| Firefox max edit | 602.08 | 643.06 | 358.35 | 359.39 |
| Firefox max repack | 495.60 | 503.15 | 177.78 | 179.70 |
| Firefox bulk edit p95 | 565.73 | 590.84 | 295.12 | 287.92 |
| Firefox all edit p95 | 122.76 | 141.77 | 200.39 | 197.87 |
| Firefox peak sampled PSS MiB | 2744.27 | 2687.10 | 2480.23 | 2859.93 |

Stagger cuts median trial maximum edit ~48%/40% and bulk p95 ~49%/48% versus unsharded, but all-edit p95 worsens ~80%/63%, cold build+first ~23%/17%, total ~2.8%/1.6% slower. Current used after historical release 81,489,600 → 123,744,424 B (+52%, different generation ages); final retained 281,967,020 → 221,123,600 B, peak handoff 345,076,912 → 322,893,140 B. Firefox PSS gain reverses in duplicate; Chromium PSS increases. Whole-tree sampled peaks include verification, not storage-only resident memory. Each shard repacked twice. Reject fixed stagger as default: exchanges rare extreme pauses for more frequent moderate ones and startup overhead. Preserve proof control. Main unchanged; #100 exact head still draft, no formal review or scope approval.

### Next gate: finer lifetime domains and bounded quiet-window scheduling

Prior schedule places all eight repacks on bulk+scan revisions. Test a quiet revision (no removal, at most 25 changed rows, no full scan) within two revisions before each round-robin deadline, otherwise execute at deadline. No lookahead or hidden idle time. Compare four fixed, four quiet, eight quiet and identical eight control in four balanced fresh rounds. Both counts repack each shard twice within 96 revisions; eight uses six-revision period. Partition count and threshold are experimental, not defaults. Report event type, max and p95 all/sparse/bulk edits, total, startup, scans, point, current/held/handoff and sampled PSS. Unit test early window, forced deadline, each shard twice, attached roots and old reads. Include a local-window replay alongside spread to expose uneven work. If sparse tails or overhead outweigh gains, reject; if synchronous approaches remain slow, investigate worker-owned generations with bounded replay rather than more cadence tuning. No production PR or publication.


## Quiet-window/finer sharding decision — Nov 28

[Run 46140048153](https://github.com/natanelia/zerocopy/actions/runs/46140048153), exact head `08c999d62b37b63fdedcf1d495947d9d34901690`: four jobs passed, 64 timed verified cases, four balanced measured rounds per mode and workload (warmup excluded). 100k mixed rows, 96 revisions, four readers, 24 × 10k replacements, two retained checkpoints. Raw artifacts: [Chromium spread](https://github.com/natanelia/zerocopy/actions/runs/46140048153/artifacts/15260873910), [Firefox spread](https://github.com/natanelia/zerocopy/actions/runs/46140048153/artifacts/15260824045), [Chromium local](https://github.com/natanelia/zerocopy/actions/runs/46140048153/artifacts/15261149482), [Firefox local](https://github.com/natanelia/zerocopy/actions/runs/46140048153/artifacts/15260624626). Recomputed measured-trial medians from complete job-log JSON.

| Engine / pattern | Four fixed total ms | Eight quiet total ms | All-edit p95 fixed → eight | Trial max fixed → eight | Sparse p95 fixed → eight |
|---|---:|---:|---:|---:|---:|
| Chromium spread | 4529.64 | 4626.08 | 228.28 → 125.87 | 288.80 → 139.75 | 40.46 → 79.83 |
| Firefox spread | 3904.91 | 4165.62 | 195.15 → 125.88 | 344.31 → 184.65 | 33.98 → 79.14 |
| Chromium local | 3352.46 | 3575.52 | 171.13 → 99.69 | 192.29 → 116.49 | 30.51 → 50.65 |
| Firefox local | 3454.58 | 3513.89 | 178.31 → 98.88 | 249.25 → 138.63 | 29.25 → 49.16 |

Eight duplicate total medians 4605.16 / 4393.35 / 3620.43 / 3552.49; p95 126.94 / 126.57 / 101.27 / 96.83. Four quiet all-edit p95 139.52 / 146.01 / 97.12 / 101.00; sparse p95 139.09 / 143.81 / 87.90 / 85.35. Eight quiet reduces overall p95 35–45% and median trial maximum 39–52% against fixed four, but sparse tail grows 1.66–2.33× and total increases 1.7–6.7%. Eight quiet after-release used bytes 138108556 (spread), 139050360 (local) vs four fixed 123744424 / 125040884; peak distinct handoff 334647428 / 334102032 vs 322893140 / 320889400. Eight vs fixed whole-trial sampled PSS MiB: Chromium spread 2148.94 vs 2201.89, Firefox spread 2730.49 vs 2602.85, Chromium local 2150.64 vs 2124.77, Firefox local 2378.24 vs 2408.75. PSS includes verification; no universal memory win. Quiet eight is a better synchronous tail control, not a default: sparse edits still block 50–80ms p95. No more cadence tweaking.

### Next: dedicated writer isolation, not concurrent compaction yet

Public initWorker attachments are read-only. Do not try to promote a worker-created shared arena to a page writer. Instead, test a long-lived dedicated worker owning all mutable generations from first build through final revision. The page sends ordered edits and receives shared immutable wire roots; the same four readers verify every current answer and retained/expiring checkpoint. Compaction still serializes with mutations inside the writer; this does not claim asynchronous overlap or lower edit-to-answer. Compare matched eight-quiet local vs dedicated writer with duplicate arms, same spread/local fixtures, four balanced rounds. Include writer creation, initial structured clone and build in cold latency, per-edit RPC/clone in edit-to-answer, main-thread synchronous mutation/payload work separately from a scheduled page-task delay probe, end-to-end p95/max and total, memory overlap, and whole-tree PSS. The page timer probe is outside measured reply time and adds matched pacing, so do not compare raw times across earlier runs. It measures scheduling latency, not rendered frames. One extra worker is a real cost; no unaccounted concurrent compaction or writable attach. No runtime/main changes, no publication or new production PR. #100 remains exact-head draft, no formal reviews.

## Dedicated writer decision — Nov 28

[Run 46144457775](https://github.com/natanelia/zerocopy/actions/runs/46144457775), exact head `2e4da2ce6e7f1d05fabba8ec4f44ee9494088dce`. Four jobs passed; 64 timed verified cases (four measured rounds per arm, excluding warmup), 100k mixed rows, four reader workers plus one writer in remote arms, 96 revisions, 24 × 10k replacements, two retained roots. Raw artifacts: [Chromium spread](https://github.com/natanelia/zerocopy/actions/runs/46144457775/artifacts/15263282035), [Chromium local](https://github.com/natanelia/zerocopy/actions/runs/46144457775/artifacts/15262679423), [Firefox spread](https://github.com/natanelia/zerocopy/actions/runs/46144457775/artifacts/15263642054), [Firefox local](https://github.com/natanelia/zerocopy/actions/runs/46144457775/artifacts/15264060081). Medians of measured trial summaries from complete job-log JSON, ms except PSS.

| Engine / pattern | Total local → writer | Page-task p95 local → writer | Edit p95 local → writer | Build + first local → writer | Sampled peak PSS MiB local → writer |
|---|---:|---:|---:|---:|---:|
| Chromium spread | 3161.78 → 5131.47 | 82.71 → 41.72 | 92.50 → 160.47 | 548.99 → 1115.78 | 2206.21 → 2152.39 |
| Chromium local | 4103.06 → 6597.33 | 102.02 → 57.20 | 115.67 → 217.55 | 739.03 → 1504.13 | 2196.80 → 2146.42 |
| Firefox spread | 5250.70 → 8834.25 | 126.48 → 62.57 | 159.35 → 272.38 | 886.25 → 2126.67 | 2479.49 → 2320.15 |
| Firefox local | 5062.47 → 8316.01 | 103.35 → 57.80 | 131.39 → 252.31 | 830.48 → 1944.78 | 2205.66 → 2399.58 |

Duplicate local total 3124.67 / 4249.98 / 5245.43 / 4964.44; writer duplicate 5202.17 / 6674.05 / 8965.77 / 8246.43. Peak distinct handoff used 334647428 B spread, 334102032 B local, identical within matched arms. Page-task delay improves 44–51%, but total latency rises 61–68%, edit p95 70–92%, cold start roughly 2.0–2.4×. Page delay is a timer probe, not FPS; PSS includes browser tree and correctness work, not storage-only resident memory. Reject object-clone writer transport as default. The synchronous caller remains the qualified comparison; no runtime or publication change.

### Next gate: transferable bulk command input

The prior experiment sends nested JS row/geometry objects to the writer and returns immutable shared roots. Bulk object serialization is a plausible contributor, not yet isolated. Compare local, object-clone writer, transferable numeric command buffers, and duplicate object-clone writer in the same balanced trials. Encode fresh initial and bulk input in contiguous numeric arrays with flat cloned string/null labels, preserve signed zero/null/empty and key identity, reconstruct rows inside the writer before the same storage engine; ordinary sparse commands remain object messages (experimental threshold 256). Include packing/decoding/transfer in wall latency and page delay; report pack/unpack and residual writer round-trip time (includes scheduling, clone, message return, usage, not pure clone). Never transfer shared arena buffers; detached buffers are temporary commands only. Tests cover exact round-trip, UTF-8 strings, empty vs null, signed zero, malformed ranges and distinct keys. If transfer still loses, reject rather than moving work off the timed path; consider separate compaction worker with bounded replay. No main change, production PR or publication. #100 remains unchanged draft with no formal reviews.


## Transferable writer commands decision — Nov 28

[Run 46149797327](https://github.com/natanelia/zerocopy/actions/runs/46149797327), exact head `c54f07187273fffff5e09c3505a1ad49759a8a24`. Four browser jobs succeeded; all 64 measured cases verified, each with three expired checkpoints verified; four balanced rounds per arm and workload (warmup excluded). Raw artifacts: [Chromium spread](https://github.com/natanelia/zerocopy/actions/runs/46149797327/artifacts/15265182123), [Chromium local](https://github.com/natanelia/zerocopy/actions/runs/46149797327/artifacts/15265302113), [Firefox spread](https://github.com/natanelia/zerocopy/actions/runs/46149797327/artifacts/15264999586), [Firefox local](https://github.com/natanelia/zerocopy/actions/runs/46149797327/artifacts/15265433210). Medians recomputed from complete verified job-log JSON; same 100k mixed records, 96 revisions, 24 x 10k replacements, four readers and two held checkpoints. Timings in ms, PSS in MiB.

| Engine/pattern | Total local / clone / transfer | Page-task p95 local / clone / transfer | Edit p95 local / clone / transfer | Cold build+first local / clone / transfer | PSS local / clone / transfer |
|---|---:|---:|---:|---:|---:|
| Chromium spread | 4132.89 / 6895.95 / 5940.53 | 106.75 / 56.87 / 12.12 | 121.96 / 215.50 / 169.71 | 816.99 / 1558.10 / 1250.45 | 2163.55 / 2235.28 / 2160.49 |
| Chromium local | 5073.73 / 8477.40 / 6872.31 | 121.84 / 64.02 / 10.08 | 143.16 / 277.16 / 195.99 | 868.69 / 1777.54 / 1454.35 | 2213.51 / 2052.74 / 2122.37 |
| Firefox spread | 3659.77 / 6264.54 / 4712.48 | 102.05 / 44.58 / 8.35 | 113.64 / 200.01 / 144.28 | 719.20 / 1504.05 / 964.30 | 2463.72 / 2638.84 / 2615.75 |
| Firefox local | 4991.77 / 8759.67 / 6529.75 | 117.97 / 70.43 / 9.66 | 135.53 / 281.60 / 182.68 | 869.53 / 2071.13 / 1261.52 | 2222.49 / 2224.39 / 2290.32 |

Transfer beats object clone in all 16 paired totals (14–25% lower median totals, paired ratios .730–.875). Duplicate clone total medians 7049.84 / 8462.76 / 6366.98 / 8764.69. Still 29–44% slower than synchronous local and edit p95 27–39% worse, so no default. Timer probe p95 falls to 8–12ms; not actual rendered frame timing. Transfer median cumulative pack 229.61 / 184.61 / 140.27 / 157.61 ms, unpack 580.32 / 781.93 / 531.33 / 788.19 ms, residual 181.24 / 190.49 / 283.00 / 242.95 ms versus clone residual 2266.21 / 2685.46 / 2247.98 / 3124.75 ms (residual is not pure clone). Exact same retained/peak handoff/after-release arena bytes across arms for each pattern. Peak sampled whole-tree PSS includes verification and is not storage-only resident memory. Keep transferable command path as a promising responsiveness control; no production API, merge or release.

### Next gate: consume transferred numeric payloads as bounded typed views

The measured 531–788ms unpack cost includes rebuilding JS row objects and every variable numeric array. Test retaining the transferred buffers as bounded Float64Array subviews until synchronous schema ingestion finishes, avoiding boxed array reconstruction; still construct scalar row objects, validate finite numeric values and copy into persistent columns, so not end-to-end zero-copy. No transferred command buffer is an arena and no typed view escapes in a snapshot. Enable typed input only in the mixed proof schema; ordinary schema validation remains unchanged. Compare local, current transfer, transfer views and duplicate current transfer in fresh balanced rounds; keep wire format, sparse messaging, all retention checks and same workload. Tests cover actual transfer, null/empty, signed zero canonicalization, invalid numeric views, copying before source mutation, and old attachments. No gain claimed before results; if the remaining edit and cold penalties are material, do not keep optimizing transport in place of memory lifetime design. No new production PR or publication. #100 unchanged draft, automated review clear but formal reviews empty.


## Transferred numeric views decision — Nov 28

[Run 46155221296](https://github.com/natanelia/zerocopy/actions/runs/46155221296), exact head `6eab89675a2f9df2bc38bc1a5083bee6ba2efde7`, four browser jobs successful; 64/64 measured cases verified including three expired checkpoints per case. Raw artifacts: [Chromium spread](https://github.com/natanelia/zerocopy/actions/runs/46155221296/artifacts/15267921220), [Chromium local](https://github.com/natanelia/zerocopy/actions/runs/46155221296/artifacts/15267971330), [Firefox spread](https://github.com/natanelia/zerocopy/actions/runs/46155221296/artifacts/15267866537), [Firefox local](https://github.com/natanelia/zerocopy/actions/runs/46155221296/artifacts/15267671791). Medians recomputed from complete job-log JSON excluding warmups, four balanced rounds per arm. 100k mixed rows, four readers, 96 revisions, 240k replacements, two held checkpoints. Times in ms; PSS MiB.

| Engine/pattern | Total local / transfer / views | Edit p95 local / transfer / views | Unpack transfer / views | Page-task p95 local / transfer / views | Peak sampled PSS local / transfer / views |
|---|---:|---:|---:|---:|---:|
| Chromium spread | 4199.84 / 5977.11 / 5574.24 | 122.82 / 179.09 / 150.59 | 584.59 / 70.34 | 106.63 / 12.33 / 11.16 | 2193.19 / 2251.14 / 2263.68 |
| Chromium local | 5001.76 / 6883.55 / 6285.62 | 143.88 / 201.23 / 171.89 | 793.70 / 80.51 | 114.86 / 9.64 / 12.58 | 2141.42 / 2143.14 / 2141.81 |
| Firefox spread | 3717.08 / 4580.22 / 4096.19 | 105.05 / 139.99 / 119.81 | 553.85 / 81.65 | 89.78 / 6.83 / 6.58 | 2641.64 / 2660.93 / 2581.16 |
| Firefox local | 3071.20 / 4076.50 / 3509.41 | 86.07 / 125.43 / 99.76 | 477.33 / 62.26 | 75.63 / 6.87 / 7.42 | 2462.23 / 2618.62 / 2522.06 |

All 16 paired total ratios favor views (.824–.967); duplicate transfer paired median ratios .988 / 1.016 / .989 / .996. 6.7–13.9% lower median total and 85–90% lower unpack cost; still 10–33% slower total than synchronous local, no default. Cold build+first local/transfer/views: 826/1232/1024, 845/1414/1155, 716/944/817, 583/814/706 ms. Arena usage identical for all modes within each workload, PSS is whole process tree including verification. Page timer delay is not frame timing. Retain views as best asynchronous control.

### Next gate: reuse unchanged shard reader attachments

Each publication currently reattaches all eight immutable shard roots even for one edited shard. Latest Chromium spread attach p95 for views was about 8.7 ms in the final measured trial, and attachment is repeated by four readers. Hypothesis: reusing the exact previous read-only shard object when the trusted publisher identifies the identical immutable root can reduce sparse publication work without changing storage or scan algorithms. Compare local, current transfer views, views with shard generation reuse, and duplicate views in the same balanced run. Full wire is still sent (no delta transport claim); generation tags are proof-only, scoped by random publisher identity and monotonic per-root sequence, never used for untrusted input or writable handles. Fresh readers, skipped revisions, different owners, changed roots and repacked shards must attach normally. Preserve every retained and current digest; measure actual reuse count, attach p95, phase totals, edit-to-answer and memory; dense replacements are controls. No main change, merge, release or publication. #100 remains the same draft with no formal review; no new production lane.


## Unchanged shard attachment decision — Nov 28

[Run 46160348540](https://github.com/natanelia/zerocopy/actions/runs/46160348540), exact head `8308ce4938de0ed58443abc2b79a0c5cf617caed`: four successful jobs, all 64 measured cases verified including three expired checkpoints each. Raw artifacts: [Chromium spread](https://github.com/natanelia/zerocopy/actions/runs/46160348540/artifacts/15269394014), [Chromium local](https://github.com/natanelia/zerocopy/actions/runs/46160348540/artifacts/15269732066), [Firefox spread](https://github.com/natanelia/zerocopy/actions/runs/46160348540/artifacts/15269621663), [Firefox local](https://github.com/natanelia/zerocopy/actions/runs/46160348540/artifacts/15270350225). Four balanced measured rounds, warmup excluded, medians from complete job-log JSON.

| Engine/pattern | Total local / views / reuse / duplicate (ms) | Attach total views → reuse (ms) | Edit p95 views → reuse (ms) | Page p95 views → reuse (ms) | Peak sampled PSS views → reuse (MiB) |
|---|---:|---:|---:|---:|---:|
| Chromium spread | 4885.97 / 6311.85 / 6152.11 / 6285.67 | 273.61 → 129.16 | 161.26 → 173.02 | 11.07 → 12.66 | 2238.35 → 2238.28 |
| Chromium local | 4906.11 / 6182.16 / 6051.58 / 6142.97 | 329.44 → 136.69 | 168.59 → 163.44 | 10.38 → 10.21 | 2143.23 → 2123.60 |
| Firefox spread | 5229.37 / 5876.06 / 5936.52 / 6085.28 | 231.16 → 117.17 | 172.08 → 172.62 | 9.56 → 10.74 | 2445.65 → 2310.20 |
| Firefox local | 4382.51 / 4954.92 / 4947.75 / 5073.24 | 152.44 → 86.50 | 145.36 → 149.50 | 15.07 → 12.78 | 2185.19 → 2288.97 |

1960/1952 reused shard attachments per measured spread/local trial across four readers; 43–59% lower cumulative critical-reader attach time, but only 10/16 paired total wins (paired ratios .948–1.062), median total shifts −2.5% to +1.0%, with inconsistent tails and no arena usage change. Firefox spread sparse p95 104.26→120.07 ms. No real-world total improvement established; reject extra generation-stamp complexity for now. Full wire was still sent. PSS includes verification and is not storage-only. Best asynchronous control remains plain transferred numeric views. Main unchanged; #100 formal reviews empty, no merge or publication.

### Next gate: independently owned writer partitions (experimental)

Rather than more message micro-optimizations, test parallel ownership of the *same* eight logical shards across two long-lived workers. Global shard i belongs to owner i%2; local index floor(i/2). The page routes commands and waits for both exact revision replies before publishing the original eight-root wire; no writable attachments, no mixed-revision visibility, no new runtime API. The same global quiet deadline schedule repacks exactly one selected shard; independent owner edits may overlap, but compaction still blocks that owner and the revision barrier. Compare synchronous, one binary-view writer, two writers, duplicate one writer; full command partition/pack/post, startup, additional worker, all current/retained verification, sampled whole-tree PSS and distinct arena usage are included. No per-shard delta messaging, no claims of fully concurrent compaction. Independent phase maxima overlap, so residual timing is deliberately null for two writers, and pack time includes routing/post. Node routing/repack tests plus Chromium/Firefox spread/local balanced pairs. Reject if overall p95, throughput, memory or startup outweigh benefit; no production PR or publication. This is unverified until CI results.


## Two independent writer owners decision — Nov 29

[Run 46165730051](https://github.com/natanelia/zerocopy/actions/runs/46165730051), exact head `d60277dd839dd7a84a6ba055299fb3af275bb32e`. Four jobs succeeded; 64/64 measured cases verified (including three expired checkpoints per case), four balanced rounds per arm, warmup excluded. Raw artifacts: [Chromium spread](https://github.com/natanelia/zerocopy/actions/runs/46165730051/artifacts/15271991629), [Chromium local](https://github.com/natanelia/zerocopy/actions/runs/46165730051/artifacts/15272400204), [Firefox spread](https://github.com/natanelia/zerocopy/actions/runs/46165730051/artifacts/15271504674), [Firefox local](https://github.com/natanelia/zerocopy/actions/runs/46165730051/artifacts/15272016819). Medians recomputed from complete job-log JSON; times ms, PSS MiB. Same 100k mixed rows, 96 revisions, four readers, 240k replacements, two held checkpoints.

| Engine/pattern | Total local / one / two / duplicate one | Edit p95 local / one / two | Sparse p95 local / one / two | Page timer p95 local / one / two | Cold build+first local / one / two | Sampled PSS local / one / two |
|---|---:|---:|---:|---:|---:|---:|---:|
| Chromium spread | 3933.97 / 5175.88 / 4315.49 / 5141.41 | 109.91 / 141.67 / 108.65 | 67.39 / 85.43 / 87.73 | 99.22 / 10.35 / 12.93 | 743.78 / 992.66 / 620.21 | 2203.57 / 2283.72 / 2152.23 |
| Chromium local | 4190.34 / 5243.34 / 4417.82 / 5300.30 | 119.66 / 147.90 / 111.91 | 59.21 / 74.83 / 76.78 | 103.65 / 9.38 / 12.41 | 780.86 / 1005.14 / 641.93 | 2156.58 / 2089.42 / 2212.33 |
| Firefox spread | 4057.44 / 4380.16 / 3554.72 / 4355.12 | 115.43 / 127.61 / 97.02 | 63.71 / 75.63 / 81.36 | 103.65 / 7.10 / 11.52 | 782.84 / 876.38 / 644.42 | 2747.04 / 2549.18 / 2600.58 |
| Firefox local | 4060.75 / 4768.69 / 3948.29 / 4725.37 | 111.55 / 143.64 / 106.91 | 70.15 / 68.48 / 78.59 | 102.62 / 11.31 / 12.80 | 794.90 / 962.18 / 681.23 | 2444.73 / 2464.77 / 2392.14 |

Two owners win 16/16 paired total comparisons against one (ratios .780–.912); median total improves 15.7–18.8%, overall edit p95 23–26% lower. Compared to synchronous schema, median total still +9.7%/+5.4% in Chromium and -12.4%/-2.8% in Firefox (all 8 Chromium paired losses, all 8 Firefox wins); sparse p95 is 12–30% worse than synchronous. All 16 compactions occur on sparse revisions in this schedule. Page timer delays 11–13ms, not actual frames. Peak sampled whole-browser PSS includes verification; arena used is exactly matched across arms (peak handoff 334647428 spread / 334102032 local bytes; current only after release 138108556 / 139050360 bytes). A/A single-owner total paired ratio ranges .924–1.157, including one noisy Chromium local pair. Keep two owners as strongest asynchronous experimental control, not production/default. Single-owner remains faster for some sparse tails; no claim of concurrent compaction or universal speedup.

### Next gate: renewed end-to-end comparison against optimized JSON

Stop tuning transport against itself until the accumulated architecture is compared directly against the strongest existing selective JSON path with normal compaction. Run synchronous compacted JSON, synchronous eight-shard schema, two-owner schema and duplicate compacted JSON as A/A in four balanced pairs per Chromium/Firefox job. Localized churn and a separate distributed point-heavy replay (existing spread-point workload: 128 sampled point lookups per reader/revision, fewer scans) test both a mixed edit-heavy workload and an adverse point-read control. Use the existing pinned #100 selective iterator build, same 100k rows, 96 revisions, four readers, retention and allocation limit; each architecture includes its own measured reclamation work (different cadence, report actual final/peak arena use alongside timing rather than claiming equal storage budgets). Include full retention verification, cold build, point/scan, total, bulk and sparse p95, sampled process PSS and page timer; no new production code. This still uses generated lane-like rows, not a physical GPU or production map trace. If it clears the JSON comparison, focus next on sparse-compaction tail latency and a representative application trace, not another transport microbenchmark. Main remains 84ad23a; #100 still exact-head draft with no formal reviews, no merge or publication authority. No duplicate branch or rerun of the two-owner proof.


## Combined architecture versus selective JSON — Nov 29

[Run 46170621112](https://github.com/natanelia/zerocopy/actions/runs/46170621112), exact head `59a27022975050cc3e0896469fa4a78ff9c1b991`. All four jobs passed, 64/64 measured cases verified including three expired checkpoints per case; four balanced rounds per arm, warmup excluded. Recomputed medians from complete job-log JSON. Raw artifacts: [Chromium local](https://github.com/natanelia/zerocopy/actions/runs/46170621112/artifacts/15273753375), [Chromium point-heavy](https://github.com/natanelia/zerocopy/actions/runs/46170621112/artifacts/15274170260), [Firefox local](https://github.com/natanelia/zerocopy/actions/runs/46170621112/artifacts/15274126181), [Firefox point-heavy](https://github.com/natanelia/zerocopy/actions/runs/46170621112/artifacts/15273847041).

| Engine/workload | Total JSON / sync schema / two-owner / duplicate JSON (ms) | Overall p95 JSON / two-owner | Sparse p95 JSON / two-owner | Point p95 JSON / two-owner | Scan p95 JSON / two-owner | Page timer p95 JSON / two-owner | Cold JSON / two-owner | Sampled PSS JSON / two-owner (MiB) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Chromium local | 6717.45 / 4938.08 / 5187.39 / 6644.61 | 219.22 / 127.69 | 125.30 / 97.91 | 2.86 / 6.31 | 152.50 / 53.82 | 124.53 / 13.46 | 1012.52 / 745.27 | 1937.13 / 2205.95 |
| Chromium point | 4117.36 / 4030.75 / 4218.58 / 4130.42 | 131.82 / 115.00 | 120.76 / 95.79 | 7.82 / 14.89 | 149.50 / 48.38 | 111.32 / 11.50 | 816.09 / 631.86 | 2530.47 / 2118.54 |
| Firefox local | 9873.25 / 5022.02 / 5341.52 / 9862.40 | 330.03 / 153.28 | 201.77 / 91.69 | 2.71 / 3.87 | 220.25 / 57.34 | 151.54 / 13.47 | 1426.19 / 842.72 | 2093.36 / 2243.99 |
| Firefox point | 4743.37 / 3976.03 / 3826.36 / 4695.46 | 159.17 / 114.00 | 142.53 / 88.98 | 6.53 / 7.88 | 162.84 / 35.30 | 142.98 / 13.13 | 1127.38 / 715.42 | 2317.01 / 2630.66 |

Two-owner total wins 13/16 pairs, ratio ranges Chromium local .752–.787, point .987–1.038; Firefox local .521–.571, point .733–.825. A/A JSON range .950–1.028. Chromium point-heavy has no throughput win (three losses, one near tie); point materialization p95 is worse in all workloads. Page timer p95 improves 89–91%, not measured frame rate. Localized scan-heavy total improves 23–46%; Firefox point total improves 19%. Distinct live arena used after release is JSON 80,636,188 vs schema 139,050,360 bytes (local), 80,653,932 vs 138,108,556 (point); handoff peak 331,373,868 vs 334,102,032 local and 338,067,524 vs 334,647,428 point. Different compaction cadence, not matched final storage budget. Whole-browser sampled PSS includes correctness verification and varies by engine; not a universal memory gain. All 16 two-owner compactions run on sparse revisions, cumulative maximum-owner compaction time ~1.0–1.23 s. Keep as experimental scan/edit-heavy alternative, not a default or production-ready change. #100 still draft at exact head, no formal reviews or scope-matched merge authority; main unchanged.

### Next gate: paired maintenance on independent owners

Previous quiet policy puts all compaction on small edits, even though bulk edit p95 already beats JSON substantially. Test two adjacent shards (one per writer) concurrently, preferring a bulk command within two revisions of a 12-revision deadline; fall back at deadline even without bulk. Same 16 shard compactions per 96 revisions and two per shard; no future fixture knowledge, no hidden asynchronous work, and full revision barrier. Compare existing two-owner quiet, paired maintenance, compacted JSON and duplicate quiet A/A in four balanced rounds on the same local and point-heavy workloads; separate shard count from maintenance-event count, report total, sparse/bulk p95, page delay, current/peak distinct arena and PSS. Reject if bulk tails, total or memory deteriorate materially; a real application trace/physical GPU is still missing. No claim of production policy, no runtime API changes, no new PR or deployment. This is a proof-only candidate until measured.


## Paired maintenance decision — Nov 29

[Run 46175760986](https://github.com/natanelia/zerocopy/actions/runs/46175760986), exact head `4ea12b7dbe3e2066266791f25dca22d2814e5d0e`: four jobs successful, 64/64 measured cases verified with three expired checkpoints each. Four balanced rounds per arm excluding warmup; medians recomputed from complete job-log JSON. Raw artifacts: [Chromium local](https://github.com/natanelia/zerocopy/actions/runs/46175760986/artifacts/15275797292), [Chromium point](https://github.com/natanelia/zerocopy/actions/runs/46175760986/artifacts/15275902818), [Firefox local](https://github.com/natanelia/zerocopy/actions/runs/46175760986/artifacts/15276101223), [Firefox point](https://github.com/natanelia/zerocopy/actions/runs/46175760986/artifacts/15276051689).

| Engine/workload | Total quiet / paired / JSON / A/A (ms) | Sparse p95 quiet → paired | Bulk p95 quiet → paired | Overall p95 quiet → paired | Compaction critical path sum quiet → paired | Sampled PSS quiet → paired (MiB) |
|---|---:|---:|---:|---:|---:|---:|
| Chromium local | 3483.36 / 3182.99 / 4159.04 / 3442.66 | 58.05 → 37.10 | 98.83 → 155.81 | 90.50 → 142.06 | 745.09 → 513.63 | 2211.97 → 2194.81 |
| Chromium point | 5124.58 / 4815.45 / 4956.53 / 5075.81 | 121.33 → 58.55 | 140.57 → 231.03 | 132.23 → 200.09 | 1280.37 → 953.32 | 2095.09 → 2349.75 |
| Firefox local | 3916.73 / 3380.00 / 7210.71 / 3868.56 | 72.90 → 35.97 | 125.74 → 183.61 | 103.02 → 153.33 | 934.21 → 580.45 | 2540.13 → 2549.15 |
| Firefox point | 5056.14 / 4631.77 / 6080.14 / 4978.22 | 114.62 → 51.91 | 140.56 → 226.47 | 136.43 → 196.84 | 1169.78 → 915.67 | 2227.24 → 2353.93 |

Paired wins all 16 paired total comparisons (6–14% lower medians), reduces sparse p95 36–55% and critical-path compaction sum 22–38%, but raises bulk p95 46–64% and overall p95 44–57%. Both compact 16 shards; eight vs sixteen events, all paired events on bulk revisions in this fixture. Final current arena is 124,510,196 vs 139,050,360 B local and 124,206,480 vs 138,108,556 B point; peak handoff 319,036,568 vs 334,102,032 B local and 318,270,492 vs 334,647,428 B point. Different final compaction ages; no resident-memory claim. Page timer p95 quiet/paired 10.74/10.30, 15.46/13.07, 12.51/10.05, 13.35/13.37 ms. Reject as default due to bulk/overall tails; retain as throughput control.

### Next gate: overlap maintenance with independent reader work

Instead of another cadence heuristic, publish the edited immutable snapshot before maintenance, then compact the selected pair on their owning workers while four readers query that revision. Await both reader replies and maintenance completion before accepting another mutation; final revision compacts inline to drain and align final writer/reader generations. Compare quiet, paired inline, paired deferred, and duplicate inline. Report both edit-to-answer and full cycle (includes maintenance and timer probe), tails, compaction counts and a conservative distinct live arena upper bound including old reader, published, compacted owner and named retained roots. No hidden work, no writable cross-thread attachment, no changed revision semantics. Full retained/current digest checks remain; the next revision validates compacted-owner state. This is a bounded overlap proof, not concurrent edits, actual FPS or a production trace. Reject if cycle or memory regresses materially. Main and #100 review/publication hold unchanged.


## Reader-overlapped maintenance decision — Nov 29

[Run 46181264211](https://github.com/natanelia/zerocopy/actions/runs/46181264211), exact head `d1897df2b2bc2cce7200e5ac4c01bd74c32e6629`: four successful jobs, 64/64 measured cases verified, three expired checkpoints each. Four balanced measured rounds per arm excluding warmup; medians recomputed from full job-log JSON. Raw artifacts: [Chromium local](https://github.com/natanelia/zerocopy/actions/runs/46181264211/artifacts/15277844255), [Chromium point](https://github.com/natanelia/zerocopy/actions/runs/46181264211/artifacts/15278007344), [Firefox local](https://github.com/natanelia/zerocopy/actions/runs/46181264211/artifacts/15277819364), [Firefox point](https://github.com/natanelia/zerocopy/actions/runs/46181264211/artifacts/15277768437).

| Engine/workload | Edit-to-answer total quiet / inline / overlap (ms) | Full cycle total quiet / inline / overlap (ms) | Overall answer p95 quiet / inline / overlap | Overall cycle p95 quiet / inline / overlap | Bulk answer p95 inline → overlap |
|---|---:|---:|---:|---:|---:|
| Chromium local | 4322.02 / 3962.43 / 3544.04 | 4322.41 / 3962.81 / 4005.36 | 107.71 / 175.89 / 120.23 | 107.72 / 175.89 / 179.53 | 202.94 → 140.57 |
| Chromium point | 4994.96 / 4648.90 / 3966.45 | 4995.37 / 4649.34 / 4780.84 | 129.56 / 190.40 / 127.38 | 129.56 / 190.41 / 203.54 | 222.62 → 161.98 |
| Firefox local | 3409.55 / 3070.59 / 2837.56 | 3410.49 / 3071.59 / 3092.12 | 87.56 / 141.17 / 97.91 | 87.57 / 141.18 / 132.81 | 166.88 → 152.49 |
| Firefox point | 5210.24 / 5008.66 / 4245.64 | 5211.49 / 5009.88 / 5099.50 | 143.76 / 213.43 / 150.17 | 143.78 / 213.44 / 229.25 | 278.10 → 170.67 |

Overlap improves answer total in 16/16 pairs (paired ratio .829–.977), but full cycle wins only 5/16 (ratio .979–1.075), median cycle +0.7–2.8% compared with inline; A/A inline cycle ratio .935–1.072. All 16 shard repacks still complete, seven events deferred and last inline. Quiet has better full-cycle p95 in all four workloads. Peak distinct arena publication upper bound rises from 319,036,568 to 367,541,452 B local and 318,270,492 to 367,303,056 B point (~15%); final retained arena use +22% (current-only identical after release). Sampled whole-browser PSS is noisy and includes correctness verification; no resident storage memory claim. No useful throughput win and additional lifetime complexity, so reject overlap as default. Keep quiet two-owner as tail-latency control; inline paired as throughput control only. No merge, deploy, or new production lane; main and #100 draft hold unchanged.

### Next gate: lower-churn sensitivity before another compaction policy

The previous 96-revision trace replaces 10% of the tile every fourth revision (240k replacements per 100k initial rows). It is a synthetic stress case, not a normal application trace. Test a bounded 1% replacement replay (24k replacements), keeping identical sparse edits, query cadence, four readers, retention, verification, and stable keys. Compare existing quiet two-owner schedule (16 shard repacks), two-owner without maintenance (zero repacks for this bounded replay only), selective compacted JSON, and duplicate quiet A/A. The no-maintenance arm is a measurement control, not a recommended indefinite policy. Report answer and complete cycle p95, first useful answer, used/capacity current and held, handoff upper bound, sampled whole-browser PSS, and actual compaction/replacement counts. Determine if fixed maintenance overworks lower churn, or if append-only allocation/scan costs still demand it. No claimed adaptive threshold from this fixture; no new runtime API, production PR, or publication. A representative real map trace and physical-GPU test are still missing. Retain prior high-churn results rather than rerunning them.


## Lower-churn decision — Nov 29

[Run 46186299962](https://github.com/natanelia/zerocopy/actions/runs/46186299962), exact head `0b0d3101d875cd05d492977f05df5bfdc28aba26`: four successful jobs, 64 verified measured executions, four balanced rounds per arm, warmup excluded. Recomputed from job-log JSON. Raw artifacts: [Chromium local](https://github.com/natanelia/zerocopy/actions/runs/46186299962/artifacts/15279144421), [Chromium point](https://github.com/natanelia/zerocopy/actions/runs/46186299962/artifacts/15279509688), [Firefox local](https://github.com/natanelia/zerocopy/actions/runs/46186299962/artifacts/15280062151), [Firefox point](https://github.com/natanelia/zerocopy/actions/runs/46186299962/artifacts/15279534507).

| Engine/workload | Total quiet / no maintenance / JSON / A/A (ms) | Overall p95 quiet / no maintenance / JSON (ms) | Peak publication upper bound quiet / no maintenance / JSON (bytes) |
|---|---:|---:|---:|
| Chromium local | 2034.89 / 1275.87 / 2452.31 / 1971.46 | 56.68 / 32.52 / 77.43 | 185085980 / 109400184 / 170303628 |
| Chromium point | 2680.18 / 1695.28 / 2341.52 / 2628.68 | 84.66 / 42.89 / 120.85 | 189302500 / 111793844 / 170741792 |
| Firefox local | 2479.86 / 1459.44 / 4666.91 / 2467.02 | 68.40 / 36.20 / 143.39 | 185085980 / 109400184 / 170303628 |
| Firefox point | 2156.06 / 1135.14 / 1923.94 / 2104.23 | 67.93 / 30.96 / 108.67 | 189302500 / 111793844 / 170741792 |

No maintenance is 37–47% faster than scheduled on these bounded traces; initial schema used 82,452,592 B; final current without maintenance 109,400,184/111,793,844 B vs quiet 89,175,980/90,936,000 B. Current used rises but the upper bound including retained generations falls. Not PSS or GC; no-maintenance is not a long-lived policy.

### Next gate: allocation pressure instead of fixed cadence

Per-owner per-shard allocated used bytes immediately after build/repack are the reference. After edits choose at most one shard per owner at 1.5x relative growth, worst ratio first; update the reference only after repacking. 1.5 is a provisional screen above aggregate lower-churn growth (1.33–1.36), not a learned production threshold. Both owners can compact concurrently before the revision barrier; all measurement and selection overhead is charged. Used bytes are not exact reclaimable live bytes; fixed cardinality does not establish behavior under net growth, hard capacity budgets or allocation failure. Compare fixed cadence, adaptive, selective compacted JSON and duplicate fixed cadence A/A on light and heavy local/point-heavy workloads in both browsers; prior no-maintenance light data is context, not a paired control for this run. Four balanced rounds, same 100k, 96 revisions, four readers, retention and full correctness verification. Inspect actual counts, full cycle and answer p95, cold, current/peak tracked bytes and PSS. Reject if light still overcompacts or heavy tails/memory regress; no production threshold from this fixture. Main unchanged; #100 exact-head draft with empty formal reviews and existing deployment gate. Representative real map trace remains outstanding.


## Allocation-pressure decision — Nov 29

[Run 46196955806](https://github.com/natanelia/zerocopy/actions/runs/46196955806), exact head `066ae1dcb55cecaf72cb351fd61de1503a29c3e6`: eight successful jobs, 128/128 measured executions verified (four rounds per mode, warmup excluded). Recomputed medians from complete job-log JSON. Raw artifacts retained in that run. Fixed / adaptive / JSON / duplicate fixed A/A:

| Engine/workload | Full cycle total (ms) | Full cycle p95 fixed → adaptive (ms) | Shards fixed → adaptive | Peak tracked retained/handoff bytes fixed → adaptive |
|---|---:|---:|---:|---:|
| Chromium local heavy | 3862.10 / 4032.54 / 4798.18 / 3883.36 | 94.10 → 117.63 | 16 → 34 | 334102032 → 396786556 |
| Chromium point heavy | 4182.56 / 4599.80 / 4073.61 / 4181.30 | 110.31 → 129.36 | 16 → 40 | 334647428 → 350102636 |
| Firefox local heavy | 3395.71 / 3682.67 / 6237.47 / 3453.05 | 90.34 → 114.85 | 16 → 34 | 334102032 → 396786556 |
| Firefox point heavy | 4872.88 / 5795.47 / 5903.95 / 4822.42 | 131.50 → 174.66 | 16 → 40 | 334647428 → 350102636 |
| Chromium local light | 2810.09 / 1860.11 / 3962.09 / 2820.17 | 75.28 → 49.98 | 16 → 0 | 185085980 → 109400184 |
| Chromium point light | 2332.61 / 1577.75 / 2108.45 / 2339.92 | 69.58 → 46.13 | 16 → 2 | 189302500 → 119042644 |
| Firefox local light | 3440.29 / 2032.04 / 6763.09 / 3384.09 | 99.07 → 50.00 | 16 → 0 | 185085980 → 109400184 |
| Firefox point light | 2656.79 / 1634.94 / 2360.55 / 2644.17 | 83.24 → 43.56 | 16 → 2 | 189302500 → 119042644 |

All 16 light pairs improve (median total 32–41% lower); all 16 heavy pairs regress (median total 4–19% higher, p95 17–33% higher). Light peak tracked arena bytes fall 37–41%, heavy peak increases 5–19%; final current heavy arena is lower, not peak. Whole-browser PSS includes verification and is not equivalent to arena memory. Reject 1.5x policy as default; preserve fixed cadence as heavy control and bounded no-maintenance as light control. Do not tune threshold repeatedly on this fixture. #100 formal reviews still empty and draft hold remains; main unchanged.

### Next gate: eliminate some of the need for compaction, not another scheduling heuristic

Current append-only row allocation leaves tombstones and unused variable-array ranges even when a single edit replaces rows. In a proof-only mode pair newly inserted keys with slots deleted in the same shard and transaction, in deletion order. Reuse existing array ranges only when lengths match (persistent list writes preserve older snapshots); otherwise append the new payload. No mutable global free list, no format changes, no reuse of previously deleted slots. Existing rows and unmatched insertions/deletions keep their original semantics. The direct bulk append fast path remains for batches without reusable slots; the reused path uses existing grouped column patches, which may cost more than append. Test same/unequal lengths, null/empty, old/fork/attached roots, unmatched edits and repack. Compare fixed cadence, identical fixed cadence with reuse, selective JSON, and fixed A/A across the existing heavy local/point-heavy 100k browser trace. Check total/tails, phase costs, final slot counts, current/peak tracked bytes, PSS and all historical digests. No claim of improvement until measured; no new production PR or deployment. A real trace and physical GPU remain outstanding.

Qualification correction: use an unambiguous `-slotreuse-` mode marker, not `-slot-reuse-`, which also matched the unrelated attachment-reuse marker. Disregard any run on `f34058400825e806b3b23572c5a5b78bf2e7aba6` as a confounded comparison. Only the corrected head is eligible for performance conclusions.


## Same-batch reuse decision — Nov 29

[Corrected run 46201723269](https://github.com/natanelia/zerocopy/actions/runs/46201723269), exact head `787223946163104b11070cbd2556bd4601c7ed77`: four successful jobs, 64 measured cases verified, three expired snapshots each; four balanced rounds per arm, warmup excluded. Recomputed medians from complete job-log JSON. Raw [Chromium local](https://github.com/natanelia/zerocopy/actions/runs/46201723269/artifacts/15286102307), [Chromium point](https://github.com/natanelia/zerocopy/actions/runs/46201723269/artifacts/15286162162), [Firefox local](https://github.com/natanelia/zerocopy/actions/runs/46201723269/artifacts/15286177023), [Firefox point](https://github.com/natanelia/zerocopy/actions/runs/46201723269/artifacts/15285754894).

| Engine/workload | Full cycle fixed / reuse / JSON / A/A (ms) | Bulk p95 fixed → reuse (ms) | Final slots fixed → reuse | Peak tracked bytes fixed → reuse |
|---|---:|---:|---:|---:|
| Chromium local | 3870.01 / 4309.53 / 4734.34 / 3810.04 | 101.96 → 149.63 | 160624 → 101563 | 334102032 → 335443784 |
| Chromium point | 3817.55 / 4234.52 / 3655.07 / 3889.14 | 102.18 → 138.12 | 160000 → 100000 | 334647428 → 350013852 |
| Firefox local | 5859.26 / 6675.00 / 9643.88 / 5841.85 | 197.24 → 241.87 | 160624 → 101563 | 334102032 → 335443784 |
| Firefox point | 3376.16 / 3859.93 / 4249.73 / 3334.44 | 94.55 → 128.60 | 160000 → 100000 | 334647428 → 350013852 |

Reuse loses 16/16 paired full cycle comparisons (ratio 1.024–1.262; median totals +11–14%). Bulk p95 worsens 23–47%. A/A total ratios .917–1.087. Despite 37% fewer final slots, final current used increases from 139050360 to 139749520 B local, 138108556 to 142200012 B point; tracked peak increases 0.4–4.6%. PSS includes verification and is not equivalent to arena bytes. Reject reuse as default; the patch planner is more expensive than append, and fewer logical slots are not fewer allocated bytes. Do not rerun slot-reuse timing, adaptive cadence or attachment screens.

### Next gate: attribute persistent allocation before changing representation

Use a separate non-timing diagnostic at 12.5k rows (typical shard scale) and 100k rows (single arena sensitivity), six 10% replacement bursts plus sparse edits over 24 revisions. Append and rejected reuse each run in fresh processes. Instrument the actual primitive column/index calls in the existing schema proof (including the direct fresh-column path) and attribute arena high-water growth by field and append/patch/delete/insert. Require unchanged arena identity, exact sum against total used-byte delta, no allocation from observation, and full historical/current row verification at revisions 0/12/24. No compaction or browser readers in this diagnostic; no timing claim or default policy. Identify whether numeric variable payloads, string metadata, index, or path copies drive growth before designing a compact representation. This is proof only, not a new production API; current strongest two-owner fixed control unchanged. Main and #100 review/publication hold unchanged. Real application trace and physical GPU still outstanding.


## Allocation attribution decision — Nov 29

[Run 46206232558](https://github.com/natanelia/zerocopy/actions/runs/46206232558), exact head `712222bd5e5eb8612f5a886600ff4ab6d09ea444`: four successful jobs, all 24 revision allocation sums reconciled per mode, and full row checks at revisions 0/12/24. Raw [12.5k append](https://github.com/natanelia/zerocopy/actions/runs/46206232558/artifacts/15287666507), [12.5k reuse](https://github.com/natanelia/zerocopy/actions/runs/46206232558/artifacts/15287966468), [100k append](https://github.com/natanelia/zerocopy/actions/runs/46206232558/artifacts/15288025551), [100k reuse](https://github.com/natanelia/zerocopy/actions/runs/46206232558/artifacts/15287423895). Parsed complete job-log JSON, not latency evidence.

| Rows/mode | Total growth B | Geometry payload | Geometry offsets | Other columns | Occupancy | Connection payload | Key index |
|---|---:|---:|---:|---:|---:|---:|---:|
| 12500 append | 7542396 | 4473440 | 167200 | 959600 | 583600 | 112464 | 1246092 |
| 12500 reuse | 12779020 | 4450944 | 1264256 | 5511136 | 0 | 306592 | 1246092 |
| 100000 append | 63139104 | 35443984 | 1031168 | 7372800 | 5358848 | 881408 | 13050896 |
| 100000 reuse | 112008408 | 35403712 | 11232416 | 49716008 | 0 | 2605376 | 13050896 |

Reuse increases growth 69%/77% despite no net new slots; scattered metadata path copies dominate the additional bytes. Geometry payload accounts for 56% of 100k append growth, but the actual 60k newly inserted rows contain 4,353,454 coordinates (34,827,632 raw Float64 bytes) versus 35,393,024 allocated by bulk geometry appends: only ~1.6% above raw payload. 12.5k equivalent 4,351,776 raw vs 4,426,112 allocated (~1.7%). Computed from the exact lane fixture ID range, not a compression benchmark. Lossless numeric representation cannot remove most of that new data simply by reducing list metadata; no quantization or fixture-specific dedup assumption. Index (20.7%) and occupancy (8.5%) are the most distinct remaining costs. Arbitrary key semantics must remain; no dense-ID index policy based on this fixture.

### Next bounded gate: packed persistent occupancy

Use existing SharedList numeric storage with 32-bit unsigned bit words, grouped mutations per word, and append-only row IDs. Component-only comparison of the exact six 10% deletion/replacement bursts against boolean list and duplicate boolean A/A, at both shard and full sizes. Six balanced rounds after warmup, per-revision allocated used/capacity, build, mutation, sequential scan (including boolean iterator control), and 4096 point checks; verify every slot and retained revisions through a real Node reader worker. No production schema integration, no format change, no claim of end-to-end gains. Bit enumeration is not the full viewport filter. If component wins beyond noise, integrate only after point/scan tradeoffs and full browser workflows including old/new root handoff, compaction and memory are tested. Do not repeat previous broad screens. Main and #100 draft/publication hold unchanged.


## Packed occupancy component decision — Nov 29

[Run 46215540831](https://github.com/natanelia/zerocopy/actions/runs/46215540831), exact head `747e1013ec2612399518da1c066ef0c60c70bcc5`, supersedes the failed iterator run. Two successful jobs, 36 measured cases, six balanced rounds per size/mode, all slot and retained worker checks passed. Recomputed from complete job-log JSON; [12.5k artifact](https://github.com/natanelia/zerocopy/actions/runs/46215540831/artifacts/15291422229), [100k artifact](https://github.com/natanelia/zerocopy/actions/runs/46215540831/artifacts/15291627649).

| Rows | Final used bytes boolean → packed | Sum mutation medians (ms) | Sum scan medians (ms) | Sum point medians (ms) |
|---|---:|---:|---:|---:|
| 12500 | 750928 → 90424 | 3.560 → 1.952 | 4.647 → 1.604 | 2.645 → 2.847 |
| 100000 | 6237568 → 240840 | 17.253 → 9.285 | 13.047 → 4.720 | 2.081 → 2.081 |

Packed wins all 12 paired mutation and scan comparisons. Median paired ratios at 12.5k/100k: mutation .555/.524, scan .301/.336, point 1.070/.977; point wins only 1/6 and 3/6. Boolean A/A mutation .942/1.022, scan .875/1.100, point 1.033/.860. Final used is occupancy-only in an isolated arena (88.0%/96.1% lower), including all allocated history, not whole schema memory or resident memory. At 100k, allocation growth is 5,358,848 → 149,664 B. No browser or whole-application speedup claim.

### Next gate: integrated occupancy only

Opt-in proof mode stores packed numeric occupancy, derives exact slots from the ID column, groups word patches and uses one word read per 32 slots in viewport scans. Distinct proof wire signature; preserve baseline boolean representation. Test partial words, deletion-only and mixed batches, old/fork/read-only roots, empty and repacked roots. Run same 100k heavy local/point four-reader browser workload with two independent writers, fixed compaction, selective JSON and A/A. Check full row digests, total and tail latency, peak arena bytes and sampled PSS, point cost and snapshot handoff. No production API or default. Main unchanged; #100 review/publication hold unchanged. Representative real trace and physical GPU remain outstanding.


## Integrated packed occupancy decision — Nov 29

[Run 46220619186](https://github.com/natanelia/zerocopy/actions/runs/46220619186), exact head `bd587177f3af3f363f28bc6d1d6803b2905bd809`: all four jobs succeeded; 64/64 measured executions verified (four balanced rounds per mode; round -1 excluded), including retained snapshot and expiry checks. Raw [Chromium local](https://github.com/natanelia/zerocopy/actions/runs/46220619186/artifacts/15294251485), [Chromium point](https://github.com/natanelia/zerocopy/actions/runs/46220619186/artifacts/15293369583), [Firefox local](https://github.com/natanelia/zerocopy/actions/runs/46220619186/artifacts/15293868159), [Firefox point](https://github.com/natanelia/zerocopy/actions/runs/46220619186/artifacts/15293887219). Recomputed medians from complete per-trial job-log JSON.

| Engine/workload | Total cycle boolean / packed / JSON / A/A (ms) | Overall p95 boolean → packed (ms) | Peak tracked publication upper bound boolean → packed (B) | Final current used boolean → packed (B) |
|---|---:|---:|---:|---:|
| Chromium local | 5457.35 / 5340.84 / 6779.04 / 5445.59 | 138.07 → 136.41 | 334102032 → 329422480 | 139050360 → 137248408 |
| Chromium point | 4149.73 / 4127.40 / 4125.82 / 4256.18 | 104.19 → 103.76 | 334647428 → 329942820 | 138108556 → 136369916 |
| Firefox local | 3433.18 / 3212.00 / 5906.63 / 3401.35 | 87.85 → 80.85 | 334102032 → 329422480 | 139050360 → 137248408 |
| Firefox point | 3857.67 / 3784.83 / 4725.91 / 3828.50 | 110.19 → 113.18 | 334647428 → 329942820 | 138108556 → 136369916 |

Packed wins 12/16 paired cycles; median totals improve 0.5–6.4%, A/A individual ratios .945–1.074. Peak tracked bytes fall ~1.4%, final used ~1.3%. Sampled browser-tree PSS medians vary (Chromium local 2274869 → 2279400.5 KiB; point 2141436.5 → 2094594.5; Firefox local 2533613.5 → 2593377.5; point 2632424.5 → 2574858.5), including full verification; do not claim resident memory savings. Chromium point p95 11.94 → 15.61 ms vs JSON 7.48; local cold build+first 763.44 → 806.94 ms. Firefox point overall p95 regresses 2.7%. The huge isolated occupancy reduction does not translate to a large application-level improvement. Keep the implementation as an optional proof arm; do not make it a production default or claim a general speedup. No rerun of this broad browser screen. Main and #100 hold unchanged.

### Next gate: ordinary existing-row edits, not another replacement/compaction sweep

Inspection of schema-runtime shows the existing-row planner validates every field and reads every coordinate to find changed values even when one metadata field changes; caller-side row materialization also copies geometry. Test whether this is a consequential cost before adding field-level edit APIs. New bounded Node diagnostic uses actual current packed schema and whole-record JSON map on existing-row metadata-only and one-coordinate edits, 12.5k and 100k rows, 24 revisions alternating 1/32/512 keys. Both paths read the previous row and create a full replacement row, then publish the immutable root; same generated IDs and patch semantics. Each process verifies all rows for initial, middle and final snapshots outside timed phases; no compaction, no new runtime code. Four paired measured rounds, one warmup per arm, duplicate schema A/A and a separate instrumented planner pass (not part of paired timing). Report get/build and write separately, per-batch timing and allocation, and phase attribution. This is an owner-only component diagnosis, not a worker or application benchmark. If planner/materialization is substantial, qualify explicit partial field updates against the strongest JSON selective approach and matched real worker publication, with bounds and retained root checks; otherwise move on. Representative real map traces, long-lived memory and physical GPU still outstanding. Do not promote a new public API or production PR until scope gates are resolved.


## Existing-row edit baseline decision — Nov 29

[Run 46224851574](https://github.com/natanelia/zerocopy/actions/runs/46224851574) at `04dfbb1b0215d14c9df72669619849d948838a4d`: all four jobs passed, 48 timed executions (four rounds per arm, warmup and profile excluded); all initial/middle/final rows verified. Recomputed medians of summed 24 revision timings from complete job-log JSON; raw [12.5k metadata](https://github.com/natanelia/zerocopy/actions/runs/46224851574/artifacts/15294968201), [12.5k vertex](https://github.com/natanelia/zerocopy/actions/runs/46224851574/artifacts/15295791230), [100k metadata](https://github.com/natanelia/zerocopy/actions/runs/46224851574/artifacts/15295267070), [100k vertex](https://github.com/natanelia/zerocopy/actions/runs/46224851574/artifacts/15295935710).

| Rows / edit | Total schema / JSON / A/A ms | Schema prepare / write ms | Growth schema / JSON B |
|---|---:|---:|---:|
| 12500 metadata | 111.79 / 88.40 / 102.89 | 48.86 / 62.93 | 897408 / 3288672 |
| 12500 vertex | 93.06 / 103.22 / 95.66 | 42.02 / 51.24 | 1903264 / 3292732 |
| 100000 metadata | 107.04 / 85.27 / 106.95 | 55.44 / 51.60 | 1262080 / 3671376 |
| 100000 vertex | 115.09 / 118.89 / 119.44 | 57.38 / 57.69 | 2149888 / 3673036 |

100k metadata replacement is ~26% slower than JSON despite 66% less arena growth. Separate instrumented schema metadata trial: prepare 54.68 ms, validate/lookup 11.41 ms, payload sizing 2.25 ms, planning 38.46 ms, applying actual column mutations 3.92 ms. Profiling overhead is not paired timing. 100k vertex is close to A/A variation. This confirms avoidable work on metadata edits; no browser/worker claim from this baseline.

### Next gate: scalar field patches with worker publication

Proof-only generic existing-row scalar patch, rejecting ID/array changes and duplicate/missing rows, validating complete batch before allocation, preserving unchanged roots and historical snapshots. Read the scalar being toggled rather than materializing geometry; JSON still must preserve and replace the full row. Compare full-row packed schema, same-code A/A, scalar patch, and current JSON map using two real Node readers, 12.5k/100k, same 24 revisions and matched immutable publication/query semantics. Record prepare/write/publication/answer separately, cold first answer, per-revision bytes, and verify changed rows plus complete digests of retained 0/12/24 roots in both workers. No compaction or viewport claim; this is a metadata-only component-to-worker qualification, not a default or public API. A vertex range edit requires separate bounds-aware design and evidence. Main/#100 hold unchanged.


## Scalar patch worker decision — Nov 29

[Run 46229043669](https://github.com/natanelia/zerocopy/actions/runs/46229043669), exact head `685050cc3ad9fb851f0b265a9a8fa1535b076d0a`: two successful jobs, 32 measured executions (four balanced rounds per mode/size; exclude round -1); all checks passed including six retained worker digests per trial. Raw artifacts [12.5k](https://github.com/natanelia/zerocopy/actions/runs/46229043669/artifacts/15297476935), [100k](https://github.com/natanelia/zerocopy/actions/runs/46229043669/artifacts/15297308194). Recomputed from complete per-trial job-log JSON. 100k sum of 24 edit-to-answer revisions, median of trial sums: full schema 164.33 ms, patch 61.52 ms, JSON 129.17 ms, schema A/A 164.74 ms; patch wins 4/4 versus both. 512-row p95 (median of per-trial nearest-rank p95, eight samples): 26.88 / 7.18 / 16.46 ms. Publication+answers alone ~31.4 ms full schema and patch, 27.2 ms JSON; cold first answer ~48 ms in all arms. Both schema arms grow by 1,262,080 B vs JSON 3,671,376 B, but final allocated arena is 81,938,296 B vs JSON 78,728,704 B, not a total-memory win. The 12.5k screen likewise favors patch in all four paired rounds (~60 vs ~162 ms schema, ~133 ms JSON). This is metadata-only Node owner and two readers, not full browser or GPU performance. Keep partial mutation opt-in in proof.

### Next gate: mixed browser replay with four readers

Same packed schema representation and fixed single writer in every schema arm, duplicate A/A, pinned #100 selective JSON scan control. 100k existing rows, 24 revisions alternating 1/32/512 changed rows, three quarters metadata-only and one quarter vertex changes (all modes full-row fallback for vertex). Real browser worker viewport validation every third revision and point reads every revision; old 0/12/24 snapshots held and fully digested by all four workers. Time owner preparation, write, publication, actual replies, first answer and build separately; record allocated bytes and sampled process memory separately (includes verification). No compaction or deletion policy changes; this is bounded synthetic application-like replay, not a production API, default, GPU or representative real-trace claim. No main changes or #100 merge/publication; retain draft hold. A true vertex patch requires separate bounds-aware design and qualification.


## Mixed browser scalar patch decision — Nov 29

[Run 46233523496](https://github.com/natanelia/zerocopy/actions/runs/46233523496), exact proof head `5be4cc7a7f937b50b7ac72929d1099835573db60` with pinned #100 selective JSON control. Chromium and Firefox jobs both succeeded. Recomputed from all 32 measured job-log JSON rows (four balanced rounds per arm and engine, warmup excluded); every trial verified 24 revisions, four readers' points/viewport answers, and 12 retained-snapshot digests. Raw [Chromium](https://github.com/natanelia/zerocopy/actions/runs/46233523496/artifacts/15298829159) and [Firefox](https://github.com/natanelia/zerocopy/actions/runs/46233523496/artifacts/15299062712).

| Engine | Total 24 edit-to-answer revisions, schema / patch / JSON / A/A (ms) | Owner prepare+write schema → patch (ms) | Per-trial p95 schema / patch / JSON (ms) | First worker answer schema / patch / JSON (ms) |
|---|---:|---:|---:|---:|
| Chromium | 336.32 / 307.08 / 717.64 / 341.06 | 81.66 → 40.09 | 42.36 / 40.59 / 97.40 | 78.99 / 92.67 / 167.78 |
| Firefox | 387.01 / 341.87 / 1607.73 / 375.91 | 105.19 → 53.73 | 50.43 / 42.10 / 208.48 | 149.70 / 150.00 / 299.71 |

Median of trial sums; p95 is median of trial nearest-rank p95 over all 24 revisions. Patch wins 8/8 paired totals against both controls (patch/schema individual ratios .812–.943 Chromium and .874–.921 Firefox; duplicate schema A/A .953–1.088 and .957–1.170). Patch is 8.7%/11.7% faster by median total than full-row schema, and 2.34x/4.70x versus selective JSON in this workload. Owner preparation+write roughly halves; worker replies still dominate (patch medians 266.46/289.14 ms), so Node metadata-only 2.67x does not generalize to mixed browser edits. Chromium first worker answer is ~17% slower versus full schema, and bulk-only p95 effectively unchanged (45.56 → 45.80 ms). Firefox bulk p95 55.63 → 47.81 ms. First answer is measured after construction, not cold build+first. Full-row fallback on vertex edits remains; no direct vertex-update claim.

Both schema arms allocate 80,676,216 → 82,212,088 B (1,535,872 B growth), JSON 75,057,328 → 78,729,304 B (3,671,976 B growth); ~58% lower growth but ~4.4% more final allocated arena, not a total-memory win. The raw ZIP reports include sampled process memory; the complete job-log summaries omit it, so this decision makes no PSS claim. No compaction, deletes, real trace, physical GPU or 1M claim. Keep scalar patch as qualified opt-in proof functionality, not a default or new public contract. The proof supports a future focused schema API, but the existing lane #100 is still draft (head `172839f20b24392d96ba21723fd300efa2e5ee8b`, formal reviews empty, main unchanged at `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`); no production PR, merge or publication under the outstanding scope gate.

Next: obtain a representative trace and inspect the retained process-memory report before making a production API decision. Focus on worker reply/viewport cost rather than another isolated scalar mutation speedup; consider a bounds-aware vertex patch only if a measured geometry-edit-heavy trace justifies it. Do not repeat this exact screen or promote fixture-specific policy. README-only evidence checkpoint deliberately skips CI; no new code or benchmark run.


## Mixed browser raw process-memory audit — Nov 29

Downloaded and parsed both retained ZIPs from run 46233523496 (Chromium 15298829159, Firefox 15299062712); their commit.txt both pin 5be4cc7a7f937b50b7ac72929d1099835573db60. All 32 measured trials have complete process-tree samples, zero incomplete samples. Exclude warmup. Medians below are from four trials per arm, with the same full verification workload. PSS is proportional set size of descendants of the Node benchmark driver (browser tree), sampled at nominal 250 ms plus collection time, not arena bytes or instantaneous maximum. No per-phase timestamps in the sampler; includes construction, worker replies and expensive full verification, so cannot attribute the peak to a particular phase.

| Engine | Peak sampled PSS schema / patch / JSON / A/A (KiB) | Cold build+first schema / patch / JSON / A/A (ms) | Sum scan-revision replies schema / patch / JSON (ms) | Sum point-only revision replies schema / patch / JSON (ms) |
|---|---:|---:|---:|---:|
| Chromium | 1375422 / 1421935.5 / 1440143.5 / 1336700.5 | 470.23 / 481.21 / 672.30 / 475.08 | 201.36 / 207.89 / 593.06 | 50.71 / 48.15 / 48.61 |
| Firefox | 1772784 / 1754167 / 1473083 / 1758423.5 | 651.54 / 661.98 / 1340.30 / 666.91 | 242.84 / 246.29 / 1451.75 | 38.43 / 40.21 / 34.05 |

Patch vs JSON median peak PSS: Chromium -1.3% (paired ratios .945–1.002, 2/4 lower), Firefox +19.1% (paired ratios 1.152–1.213, 0/4 lower). Full schema likewise has elevated Firefox PSS. Patch vs full schema median PSS +3.4% Chromium and -1.1% Firefox; no robust patch-specific memory improvement. Cold build+first is 1.40x / 2.02x faster than JSON but slightly slower than full schema; includes initial owner build and first round-trip, excludes fixture creation. Sum of replies on scan revisions (which also include point reads) dominates patch worker cost; point-only revision replies are broadly similar, with Firefox patch ~18% slower than JSON on that aggregate. Metadata patch is not responsible for the Firefox-specific schema-vs-JSON PSS gap based on this evidence. Neither a memory win nor a universal production default is qualified. Driver report metadata currently records unused default rounds/revisions/retention arguments; measured trial round values and events establish four rounds, 24 revisions and three retained snapshots. Do not use those report header defaults as workload facts.

Next bounded qualification: phase-labelled PSS samples and an independently representative edit trace, with verification outside the timed/memory observation window but still required. Keep separate memory observations for build+first, steady edit/reply, retained-root verification and reader release. Compare full schema, patch, pinned selective JSON and A/A without changing runtime; distinguish result materialization/validation from actual worker scans. Existing website city-demo is an illustrative simulation, not a recorded production trace; no authorized real application trace is available in this run. Do not repeat the exact prior benchmark, invent a trace, or promote the prototype before the memory tradeoff is understood. #100 still draft, formal reviews empty and publication hold unchanged. No new production PR, merge or publication. This evidence-only README update skips CI.


## Phase-separated browser memory decision — Nov 29

[Run 46247973938](https://github.com/natanelia/zerocopy/actions/runs/46247973938) at exact head `34cf9c7c2e8e743b83d95dfcbfdcd5e6a086f49f`: both engine jobs passed. Recomputed from complete per-trial job-log JSON, 16 measured trials per engine (four balanced rounds of four arms, warmup excluded), each verifying 24 revisions and 12 retained-root digests. Raw [Chromium](https://github.com/natanelia/zerocopy/actions/runs/46247973938/artifacts/15304737346), [Firefox](https://github.com/natanelia/zerocopy/actions/runs/46247973938/artifacts/15305245754). PSS is sampled process-tree proportional set size, not arena bytes. Medians of per-trial active-phase sampled peaks, KiB:

| Phase | Chromium full / patch / JSON / A/A | Firefox full / patch / JSON / A/A |
|---|---:|---:|
| Cold | 532204.5 / 521517.5 / 470511.5 / 535361 | 790351 / 784209 / 706569 / 792383 |
| Edits | 556007 / 555380.5 / 505879 / 554117.5 | 826697 / 822370.5 / 733759.5 / 831157 |
| Verification | 1311476.5 / 1374359.5 / 1472843 / 1365532.5 | 1731919 / 1745452 / 1530258 / 1710950 |
| Edits held | 558157.5 / 558726 / 505913 / 557879.5 | 828814 / 831148.5 / 736142 / 832250.5 |

Patch vs JSON active-edit median +9.8% Chromium, +12.1% Firefox; all eight paired ratios >1 (1.087–1.106 Chromium, 1.105–1.148 Firefox). Cold +10.8% and +11.0%; all paired cold ratios >1. Held samples corroborate the direction. Full schema and duplicate A/A are similar to patch. Verification dominates whole-run PSS and distorts comparisons (Chromium patch verification lower than JSON, Firefox higher). The memory gap exists before full verification; it is not solely a Firefox verification artifact. All phase samples complete, but active edit phases have only 2–4 samples in schema arms and 6–8 in JSON; boundary samples may straddle phases. Exact owner rows and worker replies are retained until verification, and fixture remains resident, so this is not steady-state production memory or a claim of leakage. Reader termination plus a 300 ms hold does not establish reclamation; no GC/RSS inference. Instrumented edit totals still favor patch (299.11 vs 716.94 ms Chromium, 227.15 vs 975.87 ms Firefox) but prefer previous uninstrumented timing for speed claims.

Decision: preserve opt-in proof, no production/default promotion on this evidence. Next isolate initial and retained storage overhead rather than adding another feature: inspect per-arena used/capacity and shared numeric list/index/geometry payload allocation at build and after edits, plus reader attach counts and retained root ownership. The prototype's packed build allocates temporary per-column arrays, so isolate builder scratch lifetime from reader attachment/steady-state cost; do not assume either explains PSS. If a plausible dominant avoidable allocation is found, qualify a single focused candidate against unchanged proof controls, with matched phase sampling and bounded reply retention, complete output verification outside memory windows, and no redundant broad runs. No authorized representative trace, no physical-GPU or 1M claim. #100 unchanged at exact draft head, no new production PR or merge/publication. README-only checkpoint intentionally skips CI.


## Cold allocation attribution checkpoint — Nov 29

Re-read the complete job-log summaries of run 46247973938. Fixture-only held median PSS is matched within ~1 MiB. Cold held median patch vs JSON is 541268 vs 475367 KiB Chromium and 798666.5 vs 705343 KiB Firefox, while initial allocated arena used bytes are 80,676,216 vs 75,057,328 (difference 5,618,888 B). Thus the used-byte difference alone is much smaller than the measured process-tree gap; capacity, builder scratch lifetime, worker attach overhead and browser behavior remain possible contributors. No inference of leak or precise memory attribution.

Inspection of schema-runtime buildPacked shows all typed scratch columns allocated simultaneously by packFreshRows before persistent column construction; this includes full Float64 geometry payloads. The next focused **baseline-only** diagnostic, commit `62b363048f6c3eca3f353b63d959473abfed3d53`, replaces the previous broad edit replay in the existing proof workflow with separate fixture, owner build/publication, first reader attachment, three additional readers, first actual queries, verification and release phases. Same 100k fixture, unchanged packed schema and pinned selective JSON, independent schema A/A, six balanced orders, separate held PSS samples and per-arena used/capacity/root names, computed exact numeric builder scratch allocation (not heap or PSS). Real four browser readers attach without point or scan work before the query phase; verify all point/viewport outputs plus complete owner and retained worker digests outside the measured phases. No edit replay, no new runtime candidate, no production changes. Do not rerun the broad mixed benchmark. If build dominates, test bounded field-at-a-time packing after baseline; if attachment dominates, inspect per-arena reader allocation/retained roots before changing code. This diagnostic has not yet been validated; consume its push-triggered run before starting another. #100 hold, main and deployment restrictions unchanged. README-only follow-up intentionally skips CI.


## Cold owner allocation decision — Nov 29

[Run 46257590290](https://github.com/natanelia/zerocopy/actions/runs/46257590290), exact head 62b363048f6c3eca3f353b63d959473abfed3d53, both engines successful; six measured trials per arm per engine, 36 in total, all owner and four retained worker digests and query outputs verified. Raw [Chromium](https://github.com/natanelia/zerocopy/actions/runs/46257590290/artifacts/15309340508) and [Firefox](https://github.com/natanelia/zerocopy/actions/runs/46257590290/artifacts/15308536765). Recomputed from job logs. Held sampled browser-tree PSS medians (KiB), schema / JSON, before verification:

| Engine | Fixture | Owner built | One reader | Four readers | First queries |
|---|---:|---:|---:|---:|---:|
| Chromium | 340392.5 / 339715.5 | 516437 / 446254 | 521562.5 / 451317.5 | 533364.5 / 463053 | 540629 / 478427 |
| Firefox | 575142.5 / 575663.5 | 768812 / 675315.5 | 773855 / 680641 | 791137.5 / 697656 | 795389.5 / 701232.5 |

Owner-held gap ~68.5/91.3 MiB; paired differences all positive (Chromium 68,206–71,364 KiB, Firefox 55,844–98,426 KiB). Median within-trial increase from owner to four attached readers: 16,984 vs 16,934.5 KiB Chromium; 23,532 vs 22,382 KiB Firefox. Thus the dominant gap precedes worker attachment; not evidence of per-reader copying. Arena capacity 80,740,352 vs 75,104,256 B. Numeric builder scratch allocation 68,324,616 B; does not prove residency or explain the whole gap. Construction median 452.84 vs 642.08 ms Chromium, 481.51 vs 857.36 ms Firefox. First queries 57.89 vs 134.48 ms and 46.47 vs 140.85 ms. A Chromium A/A trial has missing/incomplete samples (fixture through first attachment); exclude missing values rather than treating as zero. All schema/JSON held owner and attachment observations complete; a few active fixture samples incomplete. No forced GC or reclamation claim.

### Next single candidate: field-at-a-time cold packing

Keep the same validated schema, single writer, column order, one push per root and arena format. Allocate and publish one field's scratch at a time instead of retaining all fields' scratch together; no change to edit or reader paths. A large geometry field can still dominate scratch and GC may keep unreachable buffers resident. Compare original schema, same-code A/A, fieldwise candidate and pinned #100 JSON, eight balanced measured rounds per engine, same four readers/phase boundaries/verification. Record total allocated typed scratch and maximum simultaneously referenced numeric field scratch separately; neither is process memory. Require correct null/empty/Unicode/signed-zero behavior, packed occupancy, historical reader and subsequent edit parity. Candidate is unverified until exact-head results, not a production API or default. No publication/merge, #100 hold unchanged. No representative production trace available.


## Fieldwise construction qualification — Nov 29

[Run 46262308018](https://github.com/natanelia/zerocopy/actions/runs/46262308018), exact candidate head `88544fd1eb35516ffc979ea084b1bf6b39dde6ee`, both browser jobs succeeded. Recomputed the complete per-trial job-log JSON (eight measured rounds per arm per engine, 64 verified trials, warmups excluded). Raw [Chromium](https://github.com/natanelia/zerocopy/actions/runs/46262308018/artifacts/15311041488) and [Firefox](https://github.com/natanelia/zerocopy/actions/runs/46262308018/artifacts/15310208389). 100k rows, four readers, unchanged packed arena and query/edit formats. Medians, schema / fieldwise / pinned JSON / schema A/A:

| Metric | Chromium | Firefox |
|---|---:|---:|
| Held owner PSS (KiB) | 516212.5 / 456999.5 / 446415 / 515994 | 772750.5 / 712787 / 675886.5 / 773336 |
| Within-trial held owner minus fixture PSS (KiB) | 176052 / 116739 / 106028 / 175979 | 195884 / 135464.5 / 99354.5 / 197071 |
| Held first query PSS (KiB) | 540647.5 / 477618 / 476617.5 / 540856 | 799038 / 737873 / 702723 / 800356 |
| Build ms | 583.73 / 501.09 / 816.86 / 575.26 | 519.18 / 507.53 / 997.46 / 512.47 |
| First query round-trip ms | 74.97 / 74.59 / 183.76 / 72.18 | 43.92 / 44.97 / 165.45 / 44.79 |
| Build+publish+both attach walls+first query ms | 767.19 / 691.87 / 1107.86 / 769.88 | 713.57 / 688.13 / 1297.09 / 704.61 |

Fieldwise paired held-owner PSS ratios median .885 Chromium (8/8 lower), .922 Firefox (7/8 lower, one 1.085); fixture-subtracted median paired ratios .664 and .692 (8/8 lower each, Firefox max .993). A Firefox fieldwise fixture itself was elevated (paired fixture max 1.116); do not discard it. A/A held-owner ratios .998 (7 valid pairs, one missing sample excluded) and 1.002 (8 pairs). Build paired ratios .876/.982 (8/8 lower each), first query alone 1.003/1.027, cold ready .895/.978 (8/8 and 7/8 lower). All measured trial outputs verified, including four reader digests. Total numeric scratch allocated remains 68,324,616 B; maximum referenced field scratch 59,659,616 B vs 68,324,616 B. This does not explain the full observed PSS difference or establish exact GC behavior. Arena used bytes unchanged. Fieldwise held first-query PSS is near JSON in Chromium but ~34.3 MiB higher in Firefox. These are sampled browser-tree PSS, not RSS, JS heap, or exact instantaneous peaks; no claim of steady editing savings from this cold-only run.

Decision: retain fieldwise as preferred proof builder; no default/production claim. Cold owner overhead materially reduced in both engines. Do not repeat this run. Next qualify fieldwise against original and pinned selective JSON in the existing mixed edit replay, with phase-labelled PSS and A/A, bounded result retention and full verification; no new runtime change required. If residual Firefox gap persists, inspect the largest geometry scratch field and test bounded staging only with a new measured hypothesis (avoid multiplying persistent append paths or altering semantics). No representative production trace available. #100 remains the unchanged draft with formal review/publication hold; no production PR, merge, deployment or manual release. This README-only evidence checkpoint intentionally skips CI.


## Fieldwise mixed-edit qualification — Nov 29

[Run 46273153270](https://github.com/natanelia/zerocopy/actions/runs/46273153270), exact head `f155f46a44bbcf7e6aa030c6e611700863ebf9d9`, both browser jobs succeeded. Recomputed complete job-log JSON; 32 measured trials per engine (eight balanced rounds of four arms, warmups excluded), all 64 verified 24 revisions and 12 retained-root digests, no incomplete memory samples. Raw [Chromium](https://github.com/natanelia/zerocopy/actions/runs/46273153270/artifacts/15315232927) and [Firefox](https://github.com/natanelia/zerocopy/actions/runs/46273153270/artifacts/15315472832). 100k rows, four readers. Both schema modes use identical scalar patch and full-row geometry fallback. Medians, original patch / fieldwise / pinned selective JSON / original A/A:

| Metric | Chromium | Firefox |
|---|---:|---:|
| Held cold PSS (KiB) | 540633.5 / 476681.5 / 475999 / 539796.5 | 791670 / 728744.5 / 701516.5 / 792862.5 |
| Active edits peak sampled PSS (KiB) | 557483.5 / 490201.5 / 498801 / 555870 | 816308 / 752361.5 / 734509 / 816864 |
| Held edits PSS (KiB) | 557349 / 493081 / 498803 / 557405 | 817634 / 752361.5 / 734095 / 819696.5 |
| Build + first answer (ms) | 679.18 / 607.88 / 1026.86 / 680.70 | 799.24 / 759.64 / 1496.61 / 804.67 |
| Sum of 24 edit-to-answer times (ms) | 496.17 / 489.96 / 1212.55 / 503.93 | 389.16 / 374.01 / 1813.59 / 377.39 |
| Median trial nearest-rank p95 (ms) | 71.35 / 68.50 / 174.98 / 71.14 | 47.63 / 46.26 / 227.95 / 46.61 |
| Sum of point-only worker reply times (ms) | 67.45 / 71.19 / 53.49 / 59.40 | 49.16 / 44.85 / 33.72 / 48.35 |

Fieldwise held-edit PSS paired ratios vs original .884/.919 (8/8 lower each); active-edit PSS .879/.922 (8/8 lower each). Held-edit vs JSON median ratio .988 Chromium (8/8 lower) and 1.024 Firefox (0/8 lower); cold held vs JSON near parity Chromium and +3.7% Firefox. A/A held-edit ratios 1.000/1.001. Fixture held PSS matched. Fieldwise edit totals vs JSON paired median .408/.206 (8/8 lower each), but vs original .980/.964 with only 6/8 wins each; no independent steady throughput win attributable to the builder. Point-only reply times vs JSON remain worse in all 16 pairs, median paired ratios 1.350/1.296. Build+first vs JSON .587/.508 (8/8 lower each). Both columnar arms allocate exactly 80,676,216 → 82,212,088 B, JSON 75,057,328 → 78,729,304 B. Memory is sampled browser-tree PSS, not instantaneous peak or JS heap; bounded retained observations and synthetic fixture remain. No real trace, physical GPU, 1M or production memory claim.

Decision: retain fieldwise construction; its approximately 63 MiB held edit savings persist across this replay, with Chromium slightly below JSON and Firefox only ~18 MiB above JSON. Do not repeat this run or pursue another builder micro-optimization without a new measured hypothesis. Remaining high-impact gaps are representative insert/delete/churn plus retained revision reclamation and point-only reply/materialization cost. Inspect existing schema generation/compaction and point paths first; select a single bounded qualification against current controls, rather than stacking a new unmeasured runtime change or encoding fixture-specific thresholds. No representative production trace available. Main unchanged at 84ad23a76ee197f45cbc7316017f28b5bbe93d6c, #100 exact draft head and prior review/publication hold unchanged. No production PR, merge or publication. README-only decision deliberately skips CI.


### Next bounded gate: explicit metadata projection, not another full-row decoder

The fieldwise mixed result still has 30–35% worse paired point-only reply time versus JSON. Earlier full-row decoder tuning was rejected (run 46112290698); earlier compaction/recycling/sharding experiments have substantial unresolved tail and memory tradeoffs. Do not repeat either broad lane. Test a different, opt-in contract where an inspector only needs id, nullable roadName/speedLimit, reviewed and kind: compile scalar field descriptors once, one checked key-to-slot lookup, then read only those five columns. Never read geometry or links for point replies; full get, viewport validation, snapshot format, mutations and arena layout remain unchanged. Compare fieldwise schema full-get-then-project, schema selective, JSON full-get-then-project, JSON getView selective using pinned #100, and independent schema selective A/A. Both storage families return identical ordered scalar objects (including misses/nulls), not different payload sizes. Every worker requests 128 spread IDs plus changed rows and one miss per revision, four readers, 100k rows, same 24 revisions/scan cadence and three retained checkpoints, 10 balanced alternating rounds per engine plus excluded warmup. All changed owner rows, point projections, complete viewport output and full historical row digests are verified outside measured windows. Keep phase-labelled sampled PSS and point/scan/attach/wall timing separate. New test covers nullable Unicode, field order, invalid projection, collision, miss, detached results and old reader roots. This is a synthetic metadata-only point workload; a win would not imply ordinary full-row get acceleration, and overhead from retained exact observations remains. Compare both JSON controls, A/A, median and p95 before selecting; no unverified claim. Existing proof branch only; #100 hold and main unchanged. No production PR/merge or publication. The push-triggered workflow is the sole new run.


## Metadata projection decision — Nov 30

[Run 46284279855](https://github.com/natanelia/zerocopy/actions/runs/46284279855), exact head `9a1ed3b4c925197e864465ce0668b66562bfe4bf`. Both browser jobs succeeded. Parsed all complete per-trial JSON from the job logs: 50 measured cases per engine, 10 balanced rounds per arm, round -1 excluded, all 100 cases verified, 12 retained snapshot digests per case. Raw [Chromium](https://github.com/natanelia/zerocopy/actions/runs/46284279855/artifacts/15319198849) and [Firefox](https://github.com/natanelia/zerocopy/actions/runs/46284279855/artifacts/15319828480). Same 100k rows/four readers/24 edits, identical five-field output. Entries below are medians across trial statistics, not pooled latency percentiles; p95 is nearest-rank within trial.

| Metric | Chromium schema full / schema selective / JSON full / JSON selective / schema A/A | Firefox same order |
|---|---:|---:|
| Point-only reply median (ms) | 8.869 / 6.071 / 5.123 / 4.266 / 5.862 | 4.190 / 2.420 / 3.515 / 2.385 / 2.500 |
| Point-only reply p95 (ms) | 32.000 / 21.822 / 21.340 / 18.420 / 21.240 | 17.980 / 18.130 / 13.050 / 15.500 / 17.780 |
| Per-reader point work median (ms) | 4.594 / 1.377 / 2.640 / 1.318 / 1.327 | 1.920 / 0.875 / 2.260 / 0.935 / 0.950 |
| Per-reader point work p95 (ms) | 20.527 / 7.242 / 10.053 / 7.005 / 6.515 | 9.160 / 4.620 / 5.570 / 5.700 / 4.480 |
| Sum of 24 edit-to-answer times (ms) | 673.840 / 582.735 / 1518.975 / 1489.397 / 578.237 | 335.780 / 304.440 / 1340.400 / 1293.870 / 301.170 |
| Build+first (ms) | 710.255 / 722.460 / 1139.512 / 1141.638 / 715.470 | 639.100 / 616.200 / 1143.430 / 1129.620 / 631.970 |
| Held edits sampled PSS (MiB) | 501.597 / 485.000 / 506.010 / 482.613 / 483.298 | 772.716 / 747.724 / 738.847 / 726.588 / 751.302 |

Selective schema vs full schema: paired median ratios Chromium/Firefox point work .291/.453 (10/10 wins each), point reply .668/.605 (10/10 each), point reply p95 .672/1.070 (10/10 and 5/10), edit total .878/.909 (10/10 each). Held edit PSS .968/.967 (10/10 and 9/10 lower). Against strongest JSON selective, worker point work 1.031/.931, point reply 1.413/1.058 (0/10 and 4/10 wins), point reply p95 1.199/1.129 (3/10 and 4/10 wins). Mixed edit total .392/.237 (10/10 each), build+first .626/.542 (10/10 each), held edit PSS 1.005/1.028 (2/10 and 0/10 lower). A/A paired ratios point reply 1.096/.953 and total 1.004/1.017. Schema final used exactly 82,212,088 B vs JSON 78,729,304 B; projection does not alter persistent storage. Sampled PSS is not exact peak or JS heap. The reduction in local point work does not eliminate Chromium dispatch/reply overhead; attribution requires measurement, not subtraction of independently aggregated medians.

Decision: retain explicit projection as an opt-in proof API for metadata consumers; reject claims of universal point-read speedup or ordinary full-row get improvement. Strong mixed scan/edit benefits persist but selective JSON remains better for point-only reply latency, especially Chromium, and Firefox tail does not improve even against full schema. Do not repeat this replay or tune another full-row decoder. Next prioritize representative application workflow qualification with existing website/map editor fixture and the strongest JSON selective control: replay actual editor-style commands (selection, viewport validation, sparse edits, insert/delete, undo/retained revisions) with matched returned data and snapshot semantics. Separate owner mutation, worker compute, request dispatch/queue and response transfer with per-request timestamps, no cross-clock subtraction without calibration; report phase PSS and latency distributions. Keep previous heavy churn/compaction rejections and physical GPU gate; do not extrapolate synthetic replay to production. No authorized production trace available. Main `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`, #100 exact draft head `172839f20b24392d96ba21723fd300efa2e5ee8b`, green CI/Docs, no formal reviews or unresolved threads; prior approval/publication hold remains. #99 unchanged. No production PR, merge or publication. README-only decision skips CI.


## Editor command qualification (unverified) — Nov 30

Adapt the pinned #99 synthetic editor command sequence (workload.mjs at 768d9f059648a83e54fe9851a9f962fb17d45baa) to the existing mixed lane fixture, not a production trace or GPU/UI benchmark. Three local edit cycles (36 commands): selection/full selected geometry, drag, pan, vertex insertion, physical delete and undo, rejected-command no-op, new identity insertion/removal, scalar metadata change and restoration. Both storage families publish only confirmed changes, same four workers, point projections and viewport validation, request sequence separate from confirmed revision. Three held roots including deletion, final restored content and all reader/owner outputs verified after measured windows. Six balanced rounds plus excluded warmup at 10k and 100k, fieldwise selective schema, exact #100 selective JSON, schema A/A. Per-request postMessage duration, local worker attach/point/scan/service and same-clock round-trip residual (not pure dispatch, includes queue and response serialization); phase PSS, arena bytes, raw commands. No runtime changes or compaction; no renderer/TanStack transaction or invalid-edit validation claim (rejected command intentionally not published). Results unverified. Existing proof workflow only; #100 draft hold unchanged. No new production PR, merge or publication.


## Editor command qualification decision — Nov 30

[Run 46295509475](https://github.com/natanelia/zerocopy/actions/runs/46295509475), exact head `06ab3dbe75fbdded85c483cd25d54e77f0438a73`; all four jobs succeeded, including dynamic schema/generation tests. Parsed complete trial JSON from the four job logs: 72 measured cases (18 per engine/size, six rounds per arm), all verified, 36 commands/24 confirmed revisions and 12 retained reader snapshot digests per case; excluded round -1. Raw artifacts: [Chromium 10k](https://github.com/natanelia/zerocopy/actions/runs/46295509475/artifacts/15323856443), [Firefox 10k](https://github.com/natanelia/zerocopy/actions/runs/46295509475/artifacts/15323409646), [Chromium 100k](https://github.com/natanelia/zerocopy/actions/runs/46295509475/artifacts/15324256916), [Firefox 100k](https://github.com/natanelia/zerocopy/actions/runs/46295509475/artifacts/15324436033). Four real readers; strongest selective JSON control is pinned #100, not plain main. Medians across trials (p95 nearest rank of 36 command latencies within trial, then median across six trials):

| Metric (JSON -> schema) | Chromium 10k | Firefox 10k | Chromium 100k | Firefox 100k |
|---|---:|---:|---:|---:|
| Build + first answer ms | 226.24 -> 195.70 | 264.66 -> 196.68 | 863.06 -> 529.66 | 1398.43 -> 692.29 |
| Sum of 36 timed commands ms | 488.29 -> 238.67 | 461.93 -> 147.35 | 2143.08 -> 599.59 | 5064.61 -> 789.48 |
| Command p95 ms | 32.64 -> 16.50 | 23.92 -> 10.18 | 112.90 -> 50.00 | 219.58 -> 39.52 |
| Selection median ms | .755 -> 1.435 | 1.70 -> .79 | 1.723 -> 1.597 | 2.10 -> .79 |
| Pan median ms | 10.97 -> 5.08 | 14.16 -> 3.42 | 73.49 -> 17.10 | 179.60 -> 24.70 |
| Drag median ms | 15.72 -> 8.07 | 16.26 -> 5.69 | 84.30 -> 24.50 | 184.49 -> 30.27 |
| Active edits sampled PSS MiB | 262.15 -> 262.85 | 511.25 -> 519.02 | 491.75 -> 475.24 | 689.13 -> 724.84 |
| Held edits sampled PSS MiB | 260.39 -> 263.50 | 509.21 -> 519.49 | 491.78 -> 475.24 | 680.07 -> 724.88 |

Paired schema/JSON median ratios in same order: command sum .494/.315/.281/.154 (6/6 wins each), command p95 .501/.408/.434/.183 (6/6 each), startup .888/.732/.635/.501, held PSS 1.010/1.020/.966/1.068. A/A command sum .960/.991/1.010/1.010. Chromium 10k selection paired ratio 1.843 (only 1/6 wins) despite local point work .836 (6/6 wins); non-service residual 2.218 (only 1/6 lower). A/A selection ratio 1.013 at that size; residual includes queueing/response/transport, not a pure dispatch measurement. Chromium 100k selection paired .753 (4/6 wins), A/A .841; not a universal point-read win. Firefox selection paired .447/.415 (6/6 wins each). Arena used before edits 6.803 -> 7.793 MiB at 10k and 71.580 -> 76.939 MiB at 100k; growth ~.012 -> .041 MiB at 10k, .011 -> .039 MiB at 100k. Higher arena growth here is small in absolute terms and is not a measurement of heap or GC; only 24 confirmed edits. Active PSS is sampled, not exact peak; retained observations and synthetic fixture contribute.

Decision: advance the schema direction as experimental, not production-ready. This replay gives useful storage/validation evidence beyond scalar-only tests, but full scans over all rows are deliberately repeated by both arms, with no spatial index or incremental result reuse; the measured sum excludes setup and verification and does not represent UI frame times. Do not extrapolate to indexed editors, production traffic, long sessions, or ordinary get. Next qualification should use the existing #99 spatial/indexed viewport and incremental validation controls with equivalent revision/undo semantics and bounded memory, rather than optimize another scan-only path. First establish a matched JSON indexed baseline; keep columnar proof isolated and assess persistent spatial index maintenance and changed-row discovery separately from drawing. Include sparse edit, pan, delete/undo, missed revision/replaced arena, 10k point-only regression, dense fallback, and retained-history/reclamation pressure. No physical-GPU or production trace available; no universal speedup claim. No need to rerun this replay. Main remains `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`; #100 exact head unchanged, CI/Docs and CodeRabbit green, no formal reviews or unresolved threads, existing publication/approval hold remains. #99 unchanged. No production PR, merge, preview cleanup or publication. README-only checkpoint skips CI.


### Indexed editor qualification (unverified)

After full-scan editor proof 46295509475 at 06ab3db, compare the fieldwise columnar prototype against a stronger selective JSON baseline using the **same** worker-local 64 m grid, incremental changed-ID updates, and bounded 4096-entry validation cache in both arms. A second JSON arm is A/A. Cold grid construction uses only bounding-box fields from each attached snapshot (no owner-side prebuilt index); costs of index maintenance, worker communication and cache are included in command timings and phase PSS. The trusted, serial synthetic command source supplies changed IDs, not records; the reader fetches the new revision's records and invalidates affected validation results. No inferred snapshot diff or production indexing API. Retained snapshots bypass the mutable index and are fully verified as before; all viewport answers are independently compared to brute-force reference. Same 36 commands, sizes, four readers, browser matrix and six balanced rounds as earlier. Cold index cost, first-answer, per-command p95 and memory are gates; if advantage disappears, report it rather than defaulting to columnar. This is proof-only, synthetic grid geometry and bounded local cache; neither physical GPU nor real production trace. Existing #100 hold remains.


## Indexed editor qualification decision — Nov 30

[Run 46306765033](https://github.com/natanelia/zerocopy/actions/runs/46306765033), exact head `46cd5402bb295e856a903776fc2cf3436ea6db20`; all four jobs succeeded. Parsed complete trial JSON from job logs, 18 measured trials per engine/size, 72 total, all verified with 36 commands and 12 retained snapshot digests per trial. Six balanced rounds; warmups excluded. Same local grid and bounded validation cache; JSON A/A. Raw artifacts: [Chromium 10k](https://github.com/natanelia/zerocopy/actions/runs/46306765033/artifacts/15327873981), [Firefox 10k](https://github.com/natanelia/zerocopy/actions/runs/46306765033/artifacts/15328401214), [Chromium 100k](https://github.com/natanelia/zerocopy/actions/runs/46306765033/artifacts/15328186978), [Firefox 100k](https://github.com/natanelia/zerocopy/actions/runs/46306765033/artifacts/15328318113).

| Metric (JSON -> schema, medians) | Chromium 10k | Firefox 10k | Chromium 100k | Firefox 100k |
|---|---:|---:|---:|---:|
| Build + first answer ms | 287.06 -> 219.78 | 266.40 -> 191.73 | 1067.18 -> 671.36 | 1681.49 -> 877.47 |
| Slowest reader cold index ms | 93.55 -> 47.38 | 75.19 -> 38.45 | 505.49 -> 239.57 | 708.26 -> 308.80 |
| Sum of 36 commands ms | 61.31 -> 73.10 | 49.76 -> 57.24 | 213.91 -> 210.51 | 56.02 -> 61.13 |
| Command p95 ms | 5.70 -> 5.56 | 3.85 -> 4.82 | 17.21 -> 15.83 | 5.47 -> 5.07 |
| Active edits sampled PSS MiB | 269.40 -> 275.19 | 526.35 -> 530.73 | 634.40 -> 600.18 | 878.58 -> 895.65 |
| Held edits sampled PSS MiB | 273.42 -> 280.03 | 529.02 -> 538.99 | 634.97 -> 602.72 | 884.10 -> 900.33 |

Paired median schema/JSON command sum ratios 1.205/1.169/.984/1.090, wins 0/1/4/1 of six; A/A 1.009/.968/.944/1.008. Startup paired .772/.711/.633/.513 (6/6 wins each), A/A .978/1.001/.990/.987. p95 paired 1.010/1.068/.926/1.001, A/A .916/.785/1.107/.714; no robust tail win. Held PSS paired 1.024/1.018/.953/1.020, A/A .998/1.005/.997/1.000. Arena initial used 6.803 -> 7.793 MiB (10k), 71.580 -> 76.939 MiB (100k); growth 12,748 -> 43,048 B and 11,532 -> 40,788 B respectively. Sampled PSS not instantaneous peak, heap or GC.

Attribution from same raw rows: sum of owner write time medians JSON -> schema 2.47 -> 4.85, 1.73 -> 4.85, 2.53 -> 4.18, 1.65 -> 4.34 ms in above order. Sum across commands of slowest-reader attach times 7.78 -> 12.68, 5.45 -> 9.01, 15.31 -> 18.56, 6.04 -> 18.17 ms. Corresponding point work 12.59 -> 7.86, 11.64 -> 8.63, 10.46 -> 10.31, 15.96 -> 8.43 ms. These independently aggregated maxima are not additive critical-path attribution; Chromium 100k has particularly noisy reply/residual times. In schema-runtime.mjs, attach reconstructs the column dictionary and validates every root on each publication even with initWorker previous attachment; actual costs of initWorker vs schema checks not yet isolated. Shard generation reuse previously failed the total-work gate; do not repeat that screen. The current command driver already uses scalar patch for metadata toggle, so do not repeat the metadata-only optimization.

Decision: reject general steady-state editor speedup/default promotion on this stronger baseline. Retain experimental columnar construction/scan benefits and the verified cold-index advantage; optimized JSON spatial indexing is essential, not an optional weak baseline. Next bounded step: inspect and attribute per-publication root attachment and owner mutation overhead against the same indexed controls before proposing changes. Any future attachment optimization must preserve validation, independently attached/replaced arenas, missed revisions and historical snapshots; no unchecked trust in wire metadata. Consider profiling only within existing lane, not another broad scan or shard reuse benchmark. No production trace, physical GPU or 1M claim. Main still 84ad23a76ee197f45cbc7316017f28b5bbe93d6c; #100 still draft, no formal reviews or unresolved review threads, prior approval/publication hold unchanged. No production PR, merge or publication. README-only checkpoint skips CI.


### Indexed replay attribution (unverified) — Nov 30

After 46306765033, instrument the same indexed controls to distinguish initWorker from schema dictionary reconstruction and shape/padding validation, and owner validation/lookup, payload sizing, planning, column application and index writes. Preserve the existing bulk append fast path when diagnostics are requested (previous profile callers retain their fallback); scalar patches are unchanged and labelled separately. Count changed vs total wire descriptors outside timed command windows; descriptor equality is diagnostic only, not authorization to skip validation or reuse a wrapper. Retain JSON A/A, same fixture, 10k/100k, four readers, six balanced rounds, all historical and viewport verification. Timer calls and retained diagnostics perturb timings, particularly sub-ms phases; use only for coarse attribution, not speedup claims. No public API change or main change. Existing read-only bounded workflow; only this branch push triggers the diagnostic.


## Indexed replay attribution decision — Nov 30

[Run 46317559116](https://github.com/natanelia/zerocopy/actions/runs/46317559116), exact head `94af84981548c67c20a72fe195dffc452e82431e`: all four jobs passed. Parsed complete JSON trial rows from job logs: 18 measured trials per browser/size (six per arm, warmups excluded), 72 total, all verified. Raw artifacts: [Chromium 10k](https://github.com/natanelia/zerocopy/actions/runs/46317559116/artifacts/15332886121), [Firefox 10k](https://github.com/natanelia/zerocopy/actions/runs/46317559116/artifacts/15332352805), [Chromium 100k](https://github.com/natanelia/zerocopy/actions/runs/46317559116/artifacts/15332906551), [Firefox 100k](https://github.com/natanelia/zerocopy/actions/runs/46317559116/artifacts/15333006727).

| Metric (JSON -> schema, ms; medians of per-trial sums over 36 commands) | Chromium 10k | Firefox 10k | Chromium 100k | Firefox 100k |
|---|---:|---:|---:|---:|
| Command total | 61.71 -> 74.66 | 44.26 -> 53.58 | 179.83 -> 187.17 | 53.14 -> 64.63 |
| JSON A/A command total (control) | 61.82 | 43.61 | 178.57 | 58.65 |
| Owner write | 2.50 -> 5.18 | 1.80 -> 4.84 | 2.65 -> 6.87 | 1.62 -> 5.08 |
| Slowest-reader attach | 8.33 -> 13.39 | 5.73 -> 9.96 | 16.23 -> 23.13 | 5.93 -> 13.20 |
| Slowest-reader initWorker | 7.38 -> 12.70 | 5.01 -> 7.71 | 14.51 -> 22.53 | 4.88 -> 9.71 |
| Schema dictionary only | 0.23 | 0.60 | 0.20 | 3.30 |
| Schema shape validation only | 0.32 | 0.59 | 0.26 | 0.61 |
| Schema mutation planning only | 0.68 | 0.65 | 0.57 | 0.77 |
| Schema column application | 2.01 | 2.38 | 1.64 | 2.46 |

Independent per-command maxima and medians are not additive critical-path attribution. Instrumentation perturbs sub-ms timings; these are diagnostics, not performance proof. Typical edit changes 3 of 21 descriptors: metadata 1, drag/insert-vertex 3, delete 2, insert/undo-delete about 20. Source audit: initWorker creates fresh per-payload Arena/WASM instances and collection wrappers, not just a schema dictionary; registry and used bounds must remain snapshot-correct. Reusing wrappers based only on arena ID/root equality is unsafe for copied/replaced arenas and dependency graphs. Prior shard-reuse experiment did not meet total-time gate. Do not add a descriptor identity cache or skip validation for a few milliseconds of potential savings; owner writes are also small in absolute terms. Keep current implementation experimental.

### Next bounded qualification: owner-seeded cold spatial index

The robust benefit remaining from 46306765033 is cold startup, but both storage arms built a local index by reading the entire stored dataset independently in each reader. Real importers may already have normalized bounding boxes. Test a stronger JSON baseline that packs seven spatial fields once from the same normalized input, into an immutable-by-protocol shared Float64Array, and hydrates the identical existing worker-local grid without scanning serialized records. Include the pack in owner build time, send only at initial revision, release after first replies, and use the existing incremental changed-ID update path thereafter. This is proof-only trusted import input; it neither makes a shared mutable index nor proposes a production wire/API contract. Compare unseeded JSON, seeded JSON, seeded JSON A/A, seeded schema, 10k/100k and Chromium/Firefox, eight balanced rounds, four actual readers, 36 commands, final exact index field checks plus prior retained snapshot/viewport verification. No per-command diagnostic timers/descriptor serialization. Include seed bytes, pack time, first query, command p95 and sampled PSS; no precomputed work outside the cold timer. If cold columnar advantage disappears, qualify it only for workloads where data must be read as columns, not ordinary indexed editors. No production trace, GPU, 1M or default claim. Main remains 84ad23a76ee197f45cbc7316017f28b5bbe93d6c, #100 draft at 172839f20b24392d96ba21723fd300efa2e5ee8b with no formal reviews or unresolved threads; no scope-matched approval, production PR, merge, or publication.


## Owner-seeded spatial index decision — Nov 30

[Run 46324037271](https://github.com/natanelia/zerocopy/actions/runs/46324037271), exact head `5500f7280749d84d520c8be94409ee4080c994ff`: all four jobs passed. Parsed complete per-trial JSON from job logs (32 measured trials per cell, eight balanced rounds, warmups excluded; 128 total). Each measured trial reports verified=true, 36 commands and 12 historical snapshot checks; final index fields verified by the worker. Raw artifacts: [Chromium 10k](https://github.com/natanelia/zerocopy/actions/runs/46324037271/artifacts/15335406072), [Chromium 100k](https://github.com/natanelia/zerocopy/actions/runs/46324037271/artifacts/15335601587), [Firefox 10k](https://github.com/natanelia/zerocopy/actions/runs/46324037271/artifacts/15335351099), [Firefox 100k](https://github.com/natanelia/zerocopy/actions/runs/46324037271/artifacts/15335661907).

| Metric (unseeded JSON / seeded JSON / seeded schema; trial medians) | Chromium 10k | Chromium 100k | Firefox 10k | Firefox 100k |
|---|---:|---:|---:|---:|
| Build + first verified answer ms | 207.48 / 175.65 / 167.35 | 1542.36 / 1048.36 / 814.85 | 272.19 / 204.07 / 172.43 | 2158.70 / 1362.46 / 785.98 |
| Owner build incl. seed ms | 77.95 / 84.10 / 74.06 | 677.73 / 691.67 / 458.28 | 90.65 / 94.75 / 55.78 | 1055.55 / 1073.99 / 519.65 |
| Slowest first reader index ms | 74.19 / 29.08 / 37.56 | 743.82 / 272.80 / 274.67 | 73.50 / 15.80 / 17.79 | 956.49 / 130.65 / 136.84 |
| Sum of 36 commands ms | 47.97 / 52.38 / 60.17 | 233.19 / 302.97 / 319.16 | 48.46 / 49.02 / 60.96 | 70.21 / 67.50 / 77.16 |
| Command p95 ms | 4.70 / 5.04 / 4.98 | 24.78 / 29.82 / 36.03 | 3.08 / 3.01 / 4.71 | 5.49 / 4.87 / 5.99 |
| Active editing sampled PSS MiB | 269.94 / 268.72 / 276.36 | 634.87 / 619.43 / 629.36 | 527.86 / 521.33 / 523.77 | 871.20 / 824.66 / 855.46 |

Paired seeded JSON/unseeded JSON startup ratios .849/.683/.748/.631 (8/8 wins in every cell); editing ratios 1.087/1.256/1.005/.969 (0/0/3/7 wins); active sampled PSS ratios .994/.974/.987/.948. Seed is 560,000 or 5,600,000 bytes, built inside the owner timer; seeded JSON pack medians 1.20/5.53/1.11/10.36 ms. Seeded schema/seeded JSON paired startup ratios .956/.782/.862/.579 (8/8 each), edit 1.155/1.080/1.217/1.126 (0/2/0/0 wins), p95 .994/1.277/1.628/1.175, active PSS 1.028/1.015/1.006/1.041. Seeded JSON A/A startup 1.001/.993/1.051/.994; edit 1.004/1.068/1.042/.981; p95 .998/1.136/1.058/1.005; active PSS .998/.997/1.000/.996. Sampled process-tree PSS is not exact peak, JS heap or GC. Synthetic serial workload, not production/UI frame or WAN evidence.

Decision: owner seeding is a useful application-level startup technique independent of storage. Do not promote it as a universal optimization: Chromium editing regresses even for seeded JSON (8/8 pairs), and cold extraction may warm reader decode/cache/JIT paths; that explanation is only a hypothesis. Columnar retains a credible cold owner-construction advantage at 100k even when both readers receive the same seed, but no steady editing advantage and slightly higher sampled editing PSS versus seeded JSON. Reject default adoption; no new runtime or production PR. Do not repeat broad scan/index/shard/compaction sweeps or optimize attachment by bypassing validation. Next bounded question if continuing this proof: separate cold ingestion from pre-existing JS row materialization using a representative actual public map tile with normalized input already available, including packed-input construction/validation, four-reader first actionable answer and later editing; compare both arms with identical spatial seed and no hidden preprocessing. If representative input cannot be obtained, record the limitation rather than running another synthetic variation. Main unchanged at 84ad23a76ee197f45cbc7316017f28b5bbe93d6c; #100 formal reviews and unresolved threads empty, CodeRabbit green, existing scope approval hold remains. #99/#96 untouched; no merge/publication. README-only checkpoint, no benchmark rerun requested.


## Real road qualification decision — Nov 30

[Run 46340946475](https://github.com/natanelia/zerocopy/actions/runs/46340946475), head `435c1dba74aa9e88afc9ec1b5a2af483dcbd1b5d`: all four jobs passed including schema/patch/index tests. Parsed complete per-trial JSON from job logs; six measured trials per arm and cell (72 total, 12 warmups excluded), verified=true, 36 editing commands, 12 historical root checks each. All trials had nonempty viewport queries (61 at 10k, 70 at 100k). Pinned normalized input and direct-JSON #100 control as documented in ROAD-INPUT.md. Raw artifacts: [Chromium 10k](https://github.com/natanelia/zerocopy/actions/runs/46340946475/artifacts/15341877425), [Chromium 100k](https://github.com/natanelia/zerocopy/actions/runs/46340946475/artifacts/15342102556), [Firefox 10k](https://github.com/natanelia/zerocopy/actions/runs/46340946475/artifacts/15341449825), [Firefox 100k](https://github.com/natanelia/zerocopy/actions/runs/46340946475/artifacts/15342506859).

| Trial median (JSON / JSON A/A / schema) | Chromium 10k | Chromium 100k | Firefox 10k | Firefox 100k |
|---|---:|---:|---:|---:|
| Input + build + first reply, ms | 333.86 / 334.60 / 348.91 | 1526.12 / 1542.18 / 1428.16 | 403.03 / 393.94 / 361.68 | 1887.96 / 1878.14 / 1596.50 |
| Owner build incl. seed, ms | 75.10 / 73.60 / 70.02 | 523.37 / 521.40 / 385.27 | 94.37 / 92.24 / 65.60 | 599.52 / 597.56 / 314.41 |
| First query step, ms | 176.97 / 181.69 / 184.67 | 596.61 / 589.56 / 636.14 | 201.44 / 190.54 / 197.11 | 570.98 / 581.14 / 594.90 |
| Sum of 36 command times, ms | 78.27 / 77.98 / 71.14 | 368.39 / 397.77 / 301.60 | 66.10 / 65.39 / 72.51 | 62.83 / 60.64 / 70.57 |
| Command p95 (nearest rank), ms | 7.43 / 7.10 / 6.31 | 55.26 / 49.05 / 38.43 | 4.18 / 4.56 / 5.76 | 5.37 / 5.07 / 6.45 |
| Held editing sampled PSS, MiB | 280.24 / 279.56 / 280.14 | 659.22 / 653.58 / 575.80 | 563.39 / 565.46 / 570.06 | 1192.93 / 1192.22 / 1188.37 |

Startup here is sum of instrumented input fetch/parse/validate + buildMs (already includes seedMs; do not add twice) + firstMs; not a contiguous navigation or paint measurement. FirstMs begins after creating workers. Paired schema/JSON median ratios in column order above: startup 1.056/.937/.933/.825 (2/6, 6/6, 6/6, 6/6 wins), editing .903/.820/1.106/1.101 (6/6, 6/6, 1/6, 2/6), held PSS 1.003/.869/1.014/.996. A/A ratios startup 1.004/1.002/.982/.978, editing .995/1.071/.999/.956, held PSS 1.000/.992/1.004/.999. Chromium 100k p95 is noisy (A/A paired median .910, schema .719 with 5/6 wins); Firefox 100k p95 median of trial p95s is worse but paired median ratio .948 with 3/6 wins, not a robust improvement. Editing active sampling very sparse (one sample in most cells; one Chromium 10k A/A trial has none); use held measurements as labelled, not true peak or GC. Chromium 100k active sampled PSS also 663.48 -> 575.24 MiB, 6/6 paired wins; Firefox no meaningful process-memory reduction.

Final logical arena used bytes 7,101,404 -> 4,139,468 (10k) and 71,955,784 -> 40,632,972 (100k), identical across trials; about 42%/44% less. This is not allocated/resident RAM, and doesn't include separate JS indexes/seed/fixture/browser or prove reclamation. Net arena used growth through 36 restored commands is 11,908 -> 33,448 bytes at 10k and 16,360 -> 36,580 bytes at 100k; schema is smaller overall but grows faster during this brief editing trace. Owner write sums at 100k Chromium 3.37 -> 7.20 ms and Firefox 1.56 -> 7.33 ms. Real centerlines with simulated edits, not a production trace or rendering/GPU/WAN benchmark.

Decision: credible memory and mixed-workload improvement for large Chromium data, owner build benefit in both engines, but no universal win. Firefox editing regression persists; Chromium 10k startup does not improve. Retain experimental opt-in scope, no default or new production PR. Next bounded question: use these same pinned road inputs to measure whether the arena advantage survives long-lived repeated realistic geometry changes and retained undo roots. Measure cumulative arena used and live reachable bytes separately, matched JSON controls, long-geometry edits and scalar-only/sparse controls; identify variable-length payload vs directory/index/occupancy allocation costs before proposing compaction or storage change. Include reader holding old root across compaction only if prototype supports safe relocation; no claim of reclaimability otherwise. Avoid another 36-command broad replay or 1M expansion before growth is understood. Main unchanged at 84ad23a76ee197f45cbc7316017f28b5bbe93d6c, #100 exact draft head and no formal reviews/unresolved threads; existing scope-specific merge/publication hold remains. #99/#96 untouched. README-only checkpoint, no new CI.


## Sustained real-road churn qualification (unverified) — Nov 30

Follow up 46340946475 without changing runtime storage. Use the same verified public road inputs (10k and 100k) and pinned #100 JSON control. Fresh Node 22 process per arm; two actual reader workers, 2,048 confirmed edits, eight rolling undo attachments and full retained snapshots at 0/1024/2048. Compare JSON, independently built JSON A/A and existing packed schema in six balanced rounds (warmup excluded); separate scalar-only and mixed geometry/metadata/delete-undo workloads. Every eighth geometry cycle selects from the longest 32 observed roads; other targets follow a deterministic stride through the geographic ordering. Each publication checks both readers' current point, rolling historical point, revision and count against the independent row reference. Verify full three checkpoint roots against independent SHA-256 digests on owner and readers. No rendering or full viewport scans in this narrower diagnostic. Record raw per-edit owner write and reader round-trip times, coordinate lengths, used/capacity by distinct arena, and logical coordinate slots versus live coordinates. RSS sampled at replies, includes the fixture and diagnostic reference, not peak PSS or exact GC.

After the timed trace, measure current-root primitive compactMany packed used bytes (retains logically unused slots/ranges) separately from existing semantic live-row repack/JSON compact used bytes and elapsed time. Neither is an exact reachable-byte measurement of the original layout or all retained roots. Verify the rebuilt current content and old-reader/current-reader handoff including held original root. Count combined distinct old/new arena used during handoff, not process memory or actual freed RAM; owner still retains historical roots until trial exit. No compaction policy change. If geometry growth is dominated by appended payload lengths, distinguish it from persistent block/path copy overhead; map/index arena vs remaining arenas and logical payload counts are coarse attribution only, not exact per-column allocator attribution. Further per-root allocation instrumentation is warranted only if this screen supports it. No 1M, no public API, no merge/publication. Existing approval hold unchanged.


## Sustained real-road churn decision — Nov 30

[Run 46353956240](https://github.com/natanelia/zerocopy/actions/runs/46353956240), exact head `2f5d83084001a8f5c41efc55914050df1e8b4e3e`: four successful Node 22 jobs. Downloaded and audited all four ZIPs: [geometry 100k](https://github.com/natanelia/zerocopy/actions/runs/46353956240/artifacts/15347413340), [scalar 100k](https://github.com/natanelia/zerocopy/actions/runs/46353956240/artifacts/15347094642), [geometry 10k](https://github.com/natanelia/zerocopy/actions/runs/46353956240/artifacts/15347481629), [scalar 10k](https://github.com/natanelia/zerocopy/actions/runs/46353956240/artifacts/15346669681). All four commit.txt files matched; 72 measured trials (12 warmups excluded), 147,456 measured edit/publication events, six paired rounds per cell, all verified, matching independent checkpoint hashes across arms in every round. Both real workers verified current and rolling historical point reads and full 0/1024/2048 roots; handoff checked old and rebuilt current and initial roots. Geometry checkpoint hashes intentionally coincide because eight-operation cycles restore their row; individual intermediate edits are checked by point reads, not full-root digests at every edit.

| Metric (JSON / JSON A/A / schema; median across trials) | Scalar 10k | Scalar 100k | Geometry 10k | Geometry 100k |
|---|---:|---:|---:|---:|
| Sum of owner edit + two-reader reply ms | 575.00 / 575.11 / 785.31 | 644.04 / 639.11 / 660.97 | 869.96 / 867.51 / 1214.19 | 860.18 / 865.39 / 993.27 |
| Per-event combined p95 ms (nearest rank) | .663 / .678 / .730 | .870 / .867 / .639 | .906 / .907 / 1.083 | 1.268 / 1.291 / .997 |
| Owner edit sum ms | 61.86 / 61.82 / 42.68 | 86.38 / 86.57 / 34.82 | 91.16 / 89.68 / 128.20 | 117.82 / 117.39 / 121.79 |
| Two-reader reply sum ms | 513.79 / 514.19 / 742.77 | 556.66 / 551.24 / 628.01 | 780.08 / 777.42 / 1085.67 | 741.67 / 747.55 / 871.48 |
| Sampled process RSS before full verification MiB | 231.29 / 232.40 / 232.54 | 401.73 / 402.27 / 367.86 | 239.01 / 237.16 / 261.37 | 400.38 / 399.71 / 388.79 |

Combined event timing excludes payload construction, reference checks, allocation diagnostics, digests and repack; not end-to-end UI elapsed time. Median paired schema/JSON total ratios 1.367/1.033/1.385/1.153 and p95 ratios 1.129/.708/1.197/.778; A/A total .994/1.007/.987/1.006, p95 .989/1.002/.998/1.025. At 100k, lower p95 does not imply lower total latency. The 100k scalar owner path is faster but reader overhead largely offsets it.

| Arena used MiB (JSON -> schema; identical within arm) | Scalar 10k | Scalar 100k | Geometry 10k | Geometry 100k |
|---|---:|---:|---:|---:|
| Initial | 6.76 -> 3.92 | 68.61 -> 38.72 | 6.76 -> 3.92 | 68.61 -> 38.72 |
| Final | 11.87 -> 4.92 | 81.19 -> 39.97 | 11.32 -> 6.65 | 79.46 -> 42.96 |
| Additional used | 5.11 -> 1.00 | 12.58 -> 1.25 | 4.56 -> 2.74 | 10.86 -> 4.25 |
| Primitive compact current only | 6.80 -> 3.84 | 68.61 -> 38.30 | 6.80 -> 4.61 | 68.61 -> 40.25 |
| Semantic repack current only | 6.80 -> 3.92 | 68.61 -> 38.72 | 6.80 -> 3.92 | 68.61 -> 38.72 |
| Combined distinct old/new during semantic handoff | 18.66 -> 8.83 | 149.80 -> 78.68 | 18.12 -> 10.57 | 148.07 -> 81.68 |
| Semantic repack median ms | 13.92 -> 61.63 | 90.58 -> 311.59 | 15.82 -> 89.63 | 103.93 -> 416.83 |

100k geometry: final schema used 45,049,480 vs 83,322,800 bytes (45.9% smaller), additional used 4,453,088 vs 11,383,376 bytes (60.9% less). Of schema growth, 69,672 bytes are index arena and 4,383,416 other arena; 246,710 unused numeric geometry coordinate slots in current logical layout (1,973,680 raw Float64 bytes, not exact allocator attribution), versus 94,910 at 10k. Scalar workload adds no geometry slots or index bytes. Primitive compact output retains logical dead ranges; semantic repack rebuilds live rows only, not all retained roots. Handoff figures count logical high-water marks, not process RSS, or memory freed on release; owner retains historical roots until trial exit. Sampled RSS is not true peak memory or GC and includes input/reference data. Small geometry RSS increases even with smaller arena.

Decision: the initial arena-space advantage survives this longer real-road trace; the earlier brief trace's faster schema growth was not universal. Keep opt-in experimental: 10k total latency and geometry RSS regress, 100k total geometry latency regresses, semantic rebuild costs roughly 3.4–5.7x JSON. No eager global repack policy or 1M claim. Source audit: this schema mode already invokes range-copy repack with gathered numeric columns, adjacent payload coalescing and a full rebuilt index; do not repeat prior synthetic range/shard/reuse screens. The narrow next architecture question is whether retaining immutable variable-length payload segments separately from frequently edited scalar/offset blocks lets the writer reclaim a bounded generation without rebuilding the entire index or materializing unrelated columns. First establish a real-road retained-root cost model for that separation (per-root logical live/obsolete ranges, immutable aliases across generations, index/column rebuild time breakdown, retained vs current-only outputs). Include permanent geometry edits in addition to restoring cycles, and verify all retained revisions before/after a candidate handoff, not merely the current snapshot. Do not implement public lifetime/reuse semantics from logical unused bytes or optimize untrusted attachments by skipping validation. If the cost model does not justify a structural change, stop this compaction investigation rather than run another broad sweep. Main still 84ad23a76ee197f45cbc7316017f28b5bbe93d6c; #100 exact draft head, CI/Docs and CodeRabbit green, formal reviews and threads empty, scope approval hold unchanged. #99/#96 untouched. README-only decision, no benchmark rerun, merge or publication.


## Retained geometry separation cost model (unverified) — Nov 30

Follow up 46353956240 on the same proof branch, without a new layout or reclamation policy. Use the verified road fixtures, packed schema and existing compaction primitives. Three fresh measured Node processes per size/pattern plus warm-up; 2,048 edits, three deliberately retained full roots (0/1024/2048), two actual readers for the full retained-root handoff. The restoring geometry control and permanent geometry trace use the same spatially distributed/long-road selection; permanent moves and some inserts persist. These traces omit whole-row deletion and per-edit worker transport; earlier road-churn covers those. Check each edited row and independent full hashes for all retained roots on owner and both readers, before and after existing retained primitive compaction. Compare current-only primitive, retained primitive and current-only semantic rebuild, with diagnostic gather, field packing and index-build timing. These are diagnostic times, not new speedups; no A/A performance gate or production candidate. Count per-root live/obsolete coordinate address ranges and their union separately; same offsets can hold different values across persistent roots, so the union is not physical sharing or reachable allocator bytes. Model 256 KiB/1 MiB immutable whole-geometry append-only segments from the exact edits, without content deduplication; count raw live versions, pinned segment payload bytes and wholly unreferenced segment payload bytes for current vs three retained roots. This is an analytical payload-only model, not actual allocated memory, and does not include block sharing, offsets, allocator overhead, capacity slack, GC or release semantics. Use it to decide whether segment separation merits implementation, not to claim reclaimability. Main, #100 draft and its approval hold, #99/#96 untouched; no production change or publication.


## Retained geometry cost model decision — Nov 30

[Run 46366442067](https://github.com/natanelia/zerocopy/actions/runs/46366442067), exact head `14b7fb71fedcb8a8f761d56ef49f964478994666`: all four Node 22 jobs passed, all 16 trial summaries verified (12 measured plus four warmups), three retained roots and two real readers per trial. Recomputed medians from complete job-log JSON, excluding warmups; artifacts retained: [permanent 100k](https://github.com/natanelia/zerocopy/actions/runs/46366442067/artifacts/15352117868), [restore 100k](https://github.com/natanelia/zerocopy/actions/runs/46366442067/artifacts/15351759917), [permanent 10k](https://github.com/natanelia/zerocopy/actions/runs/46366442067/artifacts/15352207818), [restore 10k](https://github.com/natanelia/zerocopy/actions/runs/46366442067/artifacts/15352791695). Restore hashes coincide by design; permanent hashes differ. The two readers checked all old and new primitive-compacted roots. This is a cost model, not a paired candidate qualification.

| Metric (100k; bytes exact, ms median) | Permanent | Restore |
|---|---:|---:|
| Original arena used | 45,492,712 | 45,561,416 |
| Current-only primitive compact used / ms | 42,773,752 / 125.42 | 42,830,344 / 125.76 |
| Three-root primitive compact used / ms | 90,531,784 / 152.89 | 88,992,744 / 160.64 |
| Distinct old+new retained handoff used | 136,024,496 | 134,554,160 |
| Current-only semantic rebuild used / ms | 40,600,616 / 388.11 | 40,596,392 / 404.07 |
| Semantic enumerate/validate ms | 168.50 | 157.13 |
| Semantic gather ms | 135.34 | 153.45 |
| Semantic column packing ms | 42.70 | 43.52 |
| Semantic index rebuild ms | 47.45 | 45.67 |

Phase medians are independent, not an additive decomposition of the median total. The retained primitive output is roughly 2x original arena used, not a reclamation win; current-only semantic rebuild is not equivalent to retaining all three revisions. Handoff used bytes are logical high-water accounting, not RSS, physical memory or bytes actually released.

At 100k both patterns, both model segment sizes (256 KiB and 1 MiB) pin every segment, even for current-only roots; whole-segment reclaimable payload is zero. Same result at 10k. At 100k permanent, model allocated 22,733,104 bytes raw coordinate payload, of which 2,565,552 are obsolete but pinned with all three roots (3,874,128 current-only). Restore: 22,788,800 allocated, 2,625,344 obsolete but pinned retained (3,933,920 current-only). These hypothetical whole-geometry append versions do not deduplicate equal content, and do not model actual allocations, vector path-copy sharing, offsets or process memory. Do not extrapolate these results to every possible segment layout.

**Decision:** reject naive append-only whole-geometry segment separation as a reclamation strategy for this distributed edit trace. Stop this compaction lane rather than repeat segment-size sweeps or implement reclamation without a lifetime contract. The existing columnar real-road memory advantage remains supported by 46353956240, with editing regressions unresolved. No eager retained rebuild.

Next independently justified question on this same proof branch: binary input delivery from already structured upstream data, avoiding initial JS row materialization and JSON parsing, rather than another optimization to packing existing JS objects. First inspect whether a direct validated column/offset ingestion interface is already present; if not, measure the actual input parse/validation and row-materialization cost from the real-road trace before implementing. Compare pre-encoded binary transport and optimized JSON with identical rows, nulls, UTF-8, geometry precision, source identities, viewport results and retained revision correctness. Include encoding cost separately (do not hide it if producer starts with JSON), wire bytes and cold fetch/decode/build/first verified reply, and held/sampled memory. Reuse pinned data and strongest indexed JSON, no duplicate acquisition or previous build-only screen. Only pursue if the real end-to-end budget supports it. Main still `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`; #100 exact draft head unchanged, CodeRabbit success, formal reviews and threads empty; existing publication/review hold remains. #99 and #96 untouched. README-only decision, no CI rerun, production PR, merge or publication.


## Binary delivery qualification (unverified) — Nov 30

Reexamined existing 46340946475 raw JSON logs, six measured seeded-JSON 100k trials per engine (warmups excluded). Independent phase medians: Chromium fetch/text 202.49 ms, JSON parse 156.85 ms, validation 44.76 ms; Firefox 377.59/302.20/22.94 ms. These are phase medians, not additive paired end-to-end estimates; enough parse/materialization cost to justify one bounded binary-delivery screen. Existing buildPacked takes JS rows and does not provide direct named column ingestion.

On this same proof branch, add an internal validated dense-column builder and deliberately fixture-specific little-endian binary delivery. It preserves dense surrogate identities (original source mapping stays pinned), float64 coordinates and bounds, nullable/empty/UTF-8 road names, kind and active. Missing source speed/links and initial review state are implicit; reject unsupported producer rows rather than dropping data. Not a public serialization format, Arrow compatibility or zero-copy promise: input is copied into existing persistent SharedLists, names are decoded, key index and spatial seed built inside the measured owner phase. No mutable shared external input or new runtime arena contract. Unit tests cover corrupt wire, offsets, flags, UTF-8, canonical nulls, duplicates, edits, historical attachment and scratch non-aliasing.

Compare seeded JSON, JSON A/A, schema from JSON, and schema from binary in fresh Chromium/Firefox, 10k/100k, eight balanced measured rounds per cell plus warmup. Same pinned real roads, four readers, same 36 simulated editor actions and full retained-root digests; independently load the original JSON oracle after measured phases in binary arm, and verify every source row. Producer JSON parse and encode time, byte counts and input SHA-256 reported separately; no claim that converting JSON upstream is free. Loopback uncompressed transport only. Report fetch/text or bytes, JSON parse plus validation or binary decode inclusive of validation, owner build/seed, first reply and editing; phase sum is not navigation/paint. Held and active sampled PSS are not exact peak and server holds both representations throughout, common to all arms. No rerun of previous broad compaction tests. No runtime/public API, no default or performance claim until exact-head evidence. Main and #100 draft approval hold unchanged, #99/#96 untouched.


## Binary delivery qualification decision — Nov 30

[Run 46382511488](https://github.com/natanelia/zerocopy/actions/runs/46382511488), exact head `d028993c98d098ee05d97a15e3a883ddfa6e4ea5`: all four jobs succeeded; recomputed from downloaded results.json in [Chromium 100k](https://github.com/natanelia/zerocopy/actions/runs/46382511488/artifacts/15360295638), [Firefox 100k](https://github.com/natanelia/zerocopy/actions/runs/46382511488/artifacts/15360081680), [Chromium 10k](https://github.com/natanelia/zerocopy/actions/runs/46382511488/artifacts/15359446599), [Firefox 10k](https://github.com/natanelia/zerocopy/actions/runs/46382511488/artifacts/15359197176). All 128 measured trials verified, plus 16 warmups excluded; 4,608 measured commands and 1,536 retained-root reader verifications. Eight paired rounds per engine/size. The CPUs differ between browser jobs; comparisons are within each job, not cross-engine rankings.

100k median per trial, milliseconds; decode includes validation, cold sum = fetch + decode/validation + owner build + seed + first verified four-reader reply (not contiguous navigation/paint):

| Engine / metric | Seeded JSON | JSON A/A | Columnar JSON | Columnar binary |
|---|---:|---:|---:|---:|
| Chromium cold sum | 1381.08 | 1393.66 | 1284.79 | 910.00 |
| Chromium fetch | 192.81 | 182.61 | 192.91 | 42.48 |
| Chromium decode | 191.20 | 193.86 | 190.79 | 74.83 |
| Chromium owner build | 470.26 | 472.79 | 346.73 | 238.70 |
| Chromium first reply | 528.96 | 542.29 | 534.37 | 549.78 |
| Chromium edit sum | 345.69 | 331.33 | 262.63 | 265.37 |
| Firefox cold sum | 1768.16 | 1726.84 | 1514.19 | 908.81 |
| Firefox fetch | 345.67 | 336.86 | 348.04 | 79.83 |
| Firefox decode | 305.62 | 302.58 | 320.46 | 42.25 |
| Firefox owner build | 556.90 | 527.77 | 297.40 | 240.30 |
| Firefox first reply | 550.66 | 544.35 | 541.47 | 544.26 |
| Firefox edit sum | 74.51 | 74.15 | 63.01 | 61.43 |

100k binary vs seeded JSON median paired cold-sum ratio .655 Chromium and .514 Firefox (8/8 wins each); vs columnar JSON .709/.596 (8/8). JSON A/A .010 above parity in Chromium, .010 below in Firefox. First-reply ratio vs seeded JSON 1.051 Chromium (0/8 wins), .979 Firefox (6/8); binary does not solve reader index initialization. Edit sum ratio .774 Chromium (8/8), .891 Firefox (5/8). At 10k, cold sum JSON/columnar JSON/binary 253.19/264.39/206.19 Chromium and 292.39/279.24/223.76 Firefox, paired binary/JSON ratios .826 (8/8) and .753 (7/8), A/A 1.040/1.013. Firefox 10k edit sum binary/JSON ratio 1.115 (0/8 wins), so no universal edit win.

100k uncompressed wire 67,003,317 -> 23,960,480 bytes (64.24% less); producer JSON parse 420.72/406.09 ms and encode 138.49/125.81 ms on respective runners, separate from client times. On-demand conversion from JSON is not free, compression and WAN not measured. Arena 68.61 -> 38.72 MiB, identical for both columnar arms. Sampled active browser-tree PSS during cold phase (median trial peak) Chromium JSON 637.10 MiB vs binary 546.37 MiB (binary 7/8 valid; round 3 has no complete samples; paired ratio .869, 7/7 wins); Firefox 1177.90 -> 836.37 MiB (8/8, paired ratio .740). Columnar JSON 544.60/1177.09 MiB respectively. This is sampled phase PSS, not exact process peak or logical arena memory. Verification phase loads independent JSON oracle and is excluded from these numbers.

**Decision:** qualify pre-encoded binary input as a promising opt-in architecture for large structured datasets, not a production API or zero-copy format. Do not ship fixture-specific wire or claim full navigation/render speedups. Keep smaller Firefox edit regression and retained compaction limitations visible. No rerun of this screen.

Next bounded hypothesis: the residual first verified reply is dominated by duplicated per-reader spatial index construction despite the existing shared seed. Median slowest of four readers' indexMs for binary 100k is 486.47 ms Chromium, 444.24 ms Firefox, compared to first reply 549.78/544.26 ms (independent medians, not additive). Inspect the current shared seed and existing #99 cursor/overlay work before designing anything; consider immutable prebuilt spatial postings shared by readers with revision-safe sparse overlay, compare owner build cost plus first verified answer against the existing seeded index, not merely attach latency. Require exact query results, edits/delete/undo, retained roots, memory and dense controls. Do not start a separate production lane; no public wire or lifetime contract change. Main remains `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`; #100 draft, formal review list empty, CodeRabbit success and exact-head CI/Docs success, approval hold unchanged. No merge, publication, or duplicate benchmark.


## Shared immutable grid qualification decision — Nov 30

[Run 46399718997](https://github.com/natanelia/zerocopy/actions/runs/46399718997), exact tested proof head `de0df6ceaeb6e44e116127caaff20a520b1b83df`: all four jobs succeeded; recomputed from the complete per-trial JSON records in each job log (Chromium 100k 141782722441; Firefox 100k 141782722723; Chromium 10k 141782722856; Firefox 10k 141782722800). Raw artifacts [Chromium 100k](https://github.com/natanelia/zerocopy/actions/runs/46399718997/artifacts/15369139169), [Firefox 100k](https://github.com/natanelia/zerocopy/actions/runs/46399718997/artifacts/15369708754), [Chromium 10k](https://github.com/natanelia/zerocopy/actions/runs/46399718997/artifacts/15368598435), [Firefox 10k](https://github.com/natanelia/zerocopy/actions/runs/46399718997/artifacts/15369885015). All 128 measured trials verified, 4,608 simulated commands and 1,536 historical reader snapshot verifications; exclude 16 warmups. Four actual workers; eight balanced rounds per engine/size, two identical arms for local and two for shared (A/A controls). Same pre-encoded binary input, schema storage, grid cell size, query and edit semantics. No cross-engine comparison of absolute times.

Median per trial (milliseconds unless KiB). Cold sum = fetch + binary decode/validation + owner build (already includes seed/grid construction) + first verified four-reader reply, not browser navigation/paint. Index is the median of four readers within each trial, then median across trials. Editing p95 is nearest-rank p95 of 36 command-to-all-reader total times in each trial, then median across trials.

| Engine / rows | Cold sum local → shared | First reply | Owner build | Reader index | Edit sum | Edit p95 | Active edit sampled PSS KiB |
|---|---:|---:|---:|---:|---:|---:|---:|
| Chromium 100k | 1100.89 → 840.15 | 651.56 → 95.19 | 302.84 → 602.08 | 550.03 → 0.14 | 308.33 → 82.66 | 41.93 → 8.08 | 578660 → 379365 |
| Firefox 100k | 843.74 → 768.90 | 509.40 → 97.34 | 228.04 → 574.47 | 403.50 → 0.04 | 59.74 → 54.08 | 4.61 → 3.96 | 890247 → 679947 |
| Chromium 10k | 247.95 → 219.37 | 157.49 → 90.74 | 61.41 → 100.02 | 62.93 → 0.16 | 66.23 → 54.29 | 5.29 → 5.10 | 266375 → 236763 |
| Firefox 10k | 184.41 → 180.05 | 131.55 → 91.06 | 32.54 → 65.90 | 39.95 → 0.04 | 47.94 → 49.09 | 2.55 → 2.80 | 552228 → 517745 |

At 100k, median paired shared/local cold-sum ratios .764/.905 (8/8 wins each); first reply .146/.193 (8/8); edit sum .263/.906 (8/8 and 7/8); edit p95 .195/.835 (8/8 both); active edit PSS .655/.763 (8/8 both), cold active PSS .660/.766 (8/8 both). Cold-sum A/A control/primary ratios local/shared .997/1.019 and 1.013/1.022; edit sum A/A 1.002/1.005 and .960/.995. All primary arms had complete sampled cold and edit PSS for all eight rounds. PSS is sampled browser-tree proportional set size, not exact process peak or logical arena memory. Shared seed+grid is 9,422,400 bytes vs seed alone 5,600,000 bytes at 100k. Owner seed/grid phase median 310.62 vs 4.21 ms Chromium, 343.01 vs 2.63 ms Firefox; not additive to owner build again. At 10k Firefox cold ratio .973 (6/8), edit sum 1.023 (3/8), p95 1.063 (3/8), so no universal win. Chromium 100k insert-vertex command-group sum also worsened 16.70 → 18.43 ms; the large aggregate edit win is dominated by reply time, not proven faster mutation or GPU rendering. Per-command timing is diagnostic, not causal GC evidence.

**Decision:** shared immutable spatial postings are a strong opt-in candidate for the measured large four-reader workload. Keep the local-index control and the current prototype; do not ship the fixture-specific dense ID assumption or infer a default policy. Historical snapshot validation reads roots directly, not a historical spatial index. No blanket claims for wide queries, long-lived overlay growth, small/one-reader workloads, or production browser frame latency. No repeat of this completed sparse screen.

Next qualification on the same proof lane: current implementation first constructs a JS Map/Set grid, sorts entries, then packs postings, and shifts 300–346 ms of work onto the owner at 100k. Before changing the builder, measure the worker-count crossover (1/2/4/8 readers, same pinned input) and dense/full-extent query and sustained scattered replacement/deletion/undo traces. Include old snapshot roots, newly started and lagging readers, base revision mismatch, overlay size and memory after churn; separate temporary owner construction peak, worker ready, steady query, and owner+first verified answer. Shadow entries currently grow until base replacement; measure against local controls before adding policy or lifetime complexity. If owner construction remains the bottleneck, profile hydrate/sort/pack separately and compare direct typed postings build or prebuilt upstream postings only with explicit validation/producer cost and same semantics. No speculative production work, no universal threshold from the sparse trace. Main remains `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`; #100 draft exact head `172839f20b24392d96ba21723fd300efa2e5ee8b` has green CodeRabbit, CI and Docs, formal reviews empty, approval hold unchanged; #99/#96 untouched. #90 already closed. README-only update does not match the proof workflow push path filter.


## Shared grid crossover and churn qualification (unverified) — Nov 30

Follow up 46399718997, same pinned binary 100k real roads and unchanged local/shared spatial algorithms from `de0df6ceaeb6e44e116127caaff20a520b1b83df`. Fresh Chromium/Firefox jobs at 1/2/4/8 primary readers; four position-balanced measured rounds of local, shared and their duplicate A/A controls, plus warmups. Preserve original 36 commands, then 48 dispersed 32-row batch publications (permanent move, delete, undo to moved row; 512 distinct additional identities, 1,536 row operations), one wide query at step 72 and full-extent by kind at step 84. Record owner/first verified reply, active and held sampled PSS, command latencies separated by query class, shadow/overlay/cache counts and arena usage. Verification includes complete output for each reader, every edited owner row, three retained roots and final full owner digest. On round zero per arm, a separate late reader replays retained publications, rejects skipped and stale revisions, checks all answers and retained roots. Late replay is outside primary timers; it is not concurrent lag during the measured workload or random access to historical spatial indexes. Dense results and verification observations are held in both arms; PSS includes those allocations, and sampled PSS is not exact peak. No grid-builder/runtime change, no default crossover threshold or speed claim until evidence. Do not rerun the completed sparse qualification. #100 remains exact draft head with empty formal reviews and approval hold; no production merge or publication.


## Shared grid crossover results and Firefox recovery — Nov 30

[Run 46418837574](https://github.com/natanelia/zerocopy/actions/runs/46418837574), original proof head `3cd94f89dbfa286950a67c09322fffb8c4c1a5f2`. All four Chromium jobs succeeded, each 16 measured trials (4 balanced rounds, four arms), 64 total; 5,376 measured commands, 720 historical reader-root checks, and all 16 separate late-reader replays rejected both mismatches and checked all answers. Raw per-trial results and logs retained in run artifacts; medians recomputed from complete JSON records in job logs (1/2/4/8 readers: 141848422357/141848421875/141848422416/141848422315). Warmups excluded.

Primary local → shared arm medians, milliseconds except sampled PSS in MiB. Cold sum includes owner seed/grid construction exactly once, plus fetch/decode and first worker reply; not navigation/paint. Viewport p95 is nearest rank within each trial then median across trials; wide/full are one command each, not latency distribution estimates.

| Readers | Cold sum | First reply | Owner build | All edit sum | Viewport p95 | Wide | Full extent | Active edit PSS MiB |
|---|---|---|---|---|---|---|---|---|
| 1 | 663.23 → 735.91 | 246.84 → 37.33 | 286.98 → 566.30 | 1042.63 → 898.11 | 8.45 → 3.74 | 29.23 → 29.48 | 791.15 → 749.86 | 471.68 → 489.59 |
| 2 | 787.13 → 799.19 | 344.25 → 61.63 | 297.78 → 599.27 | 1256.22 → 1004.84 | 14.72 → 5.14 | 48.17 → 37.59 | 850.28 → 808.10 | 569.42 → 508.48 |
| 4 | 742.65 → 569.40 | 463.16 → 68.35 | 193.39 → 415.54 | 1145.31 → 735.82 | 19.01 → 5.29 | 64.74 → 29.55 | 614.71 → 542.28 | 719.15 → 528.86 |
| 8 | 1535.09 → 745.21 | 1191.23 → 138.71 | 231.52 → 498.21 | 2303.83 → 1365.90 | 44.28 → 11.51 | 125.70 → 43.64 | 1061.04 → 942.05 | 1143.47 → 720.93 |

Median paired shared/local cold ratios 1.109/1.028/.771/.485 (wins 0/1/4/4 out of four), edit sum .855/.796/.642/.582 (4/4 each), viewport p95 .491/.359/.299/.245 (4/4 each), active edit PSS 1.042/.889/.737/.624 (wins 1/4/4/4). Cold A/A medians local controls 661.93/761.31/737.30/1510.68 and shared controls 752.12/774.40/561.81/745.88. Wide query is noisy, notably local 2-reader control 39.38 vs primary 48.17 ms and 4-reader control 51.39 vs 64.74; do not infer precise wide speedup. Full extent remains costly and dominates aggregate edit sums; the shared index does not solve per-row materialization. Shadow grows to 518 and active overlay to 515 rows, not evidence of bounded lifetime. PSS sampled, not exact peak; different reader-count jobs are separate runners, so use within-job comparisons only. No universal crossover policy from this evidence.

All four Firefox jobs failed at the first measured local-arm late replay with the same diagnostic `late reader accepted mismatched revision` (warmups passed). Source inspection: worker checks request/publication sequence and stale root before mutation, but serializes only `Error.stack` when available; Firefox stack formatting can omit the message. Harness tests the error text with a regex, conflating a rejection with missing message and actual acceptance. This is a suspected harness bug, not demonstrated correctness of Firefox. Fix worker error envelope to preserve message independently of stack, and make the negative assertion require the exact expected rejection reason, distinguish unexpected rejection from acceptance, and still verify subsequent valid replay. No index or storage changes. Requalify only the four failed Firefox matrix cells with the same fixtures, commands and timing; do not repeat Chromium. Until Firefox passes, no cross-browser qualification claim. Main and #100 approval hold unchanged. No production merge or publication.


## Firefox crossover recovery and direct builder screen — Nov 30

[Run 46428679033](https://github.com/natanelia/zerocopy/actions/runs/46428679033), exact head `b540e6fab0a18a9fb6d85a9812f54f8a9a53ed83`: all four Firefox jobs succeeded after error-message envelope correction, with no grid/storage changes. Recomputed from complete per-trial JSON records in job logs (1/2/4/8 readers: 141882259618/141882259625/141882258831/141882259698); artifacts 15383911848/15385001809/15383367522/15382988479. 64 measured trials, 5,376 commands, 720 retained snapshot verifications. All 16 separate late-reader replays verified 85 requests and three retained snapshots, rejected both mismatches for the exact expected reason and then accepted valid replay. Warmups excluded.

Primary local → shared medians, ms except PSS MiB. Same definitions as Chromium above; sampled active editing PSS, not exact peak; wide/full each one command per trial.

| Readers | Cold sum | First reply | Owner build | All edit sum | Viewport p95 | Wide | Full extent | Active edit PSS MiB |
|---|---|---|---|---|---|---|---|---|
| 1 | 552.37 → 595.39 | 246.38 → 33.98 | 206.32 → 464.54 | 1428.06 → 1327.14 | 2.85 → 2.52 | 19.21 → 19.80 | 1323.74 → 1218.81 | 723.27 → 774.90 |
| 2 | 746.55 → 770.76 | 358.49 → 58.40 | 254.94 → 578.92 | 1809.68 → 1761.01 | 4.84 → 4.39 | 28.11 → 28.45 | 1652.14 → 1601.55 | 834.66 → 846.05 |
| 4 | 1139.48 → 1014.84 | 683.16 → 144.40 | 300.63 → 723.09 | 2240.97 → 2236.43 | 8.27 → 7.73 | 36.85 → 37.45 | 1973.72 → 1960.65 | 1040.32 → 880.86 |
| 8 | 1709.69 → 993.61 | 1308.64 → 221.20 | 255.77 → 638.47 | 2188.12 → 1933.79 | 9.38 → 12.29 | 78.81 → 61.75 | 1773.53 → 1543.55 | 1550.34 → 1035.99 |

Median paired shared/local cold ratios 1.143/1.020/.891/.594 (wins 1/1/4/4 of four); first replies .143/.165/.208/.167 (4/4 each); edit sums .928/.973/1.009/.887 (4/3/1/4); viewport p95 .890/.929/.964/1.299 (2/3/2/0); PSS 1.077/1.015/.823/.665 (1/2/4/4). Cold A/A medians local 545.86/743.39/1107.81/1681.42, shared 660.34/760.06/996.69/1000.75 ms. At eight readers the viewport tail regression is consistent in the primary pairs; local control p95 11.06 and shared control 11.31 ms, so magnitude is variable, but do not waive the regression. Four-reader editing results are within variability. Full extent dominates edit sum; no universal latency gain or default policy. Shadow 518 and active overlay 515, not evidence of bounded long-term lifetime. Owner seed/grid cost median 270.12/326.55/415.95/379.64 ms, local seed 2–3 ms, already included in build. No repeat of completed browser matrix.

**Decision:** keep shared grid opt-in. Next narrowly scoped proof replaces the temporary JS row/cell Map/Set construction with a two-pass typed open-addressed cell counter and sorted compact postings fill. It preserves the exact existing grid descriptor, including membership ordering, signed coordinates, overflow and inactive semantics. The owner cost is the remaining construction bottleneck. Before changing any runtime or selecting defaults, compare exact legacy and typed descriptors for the pinned pre-decoded road seed at 1k/10k/100k, six order-balanced fresh-process rounds with legacy A/A; separate cold/warm build and phase profiling. Record process/arrayBuffer metrics as diagnostics only, not scoped peak memory. No browser or application gain can be inferred from this owner-only Node screen. If useful, next qualify actual browser cold startup, temporary memory and editing tails on same storage and grid format. This does not resolve the Firefox eight-reader tail issue. No new production lane or public API change. Main remains `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`; #100 remains draft exact head `172839f20b24392d96ba21723fd300efa2e5ee8b` with empty formal review list and existing merge/publication hold. #99/#96 untouched. No release or Pages publication.


## Direct typed postings builder results and browser qualification — Nov 30

[Run 46431609339](https://github.com/natanelia/zerocopy/actions/runs/46431609339), tested head `d7a82ededaf7e10c1b30a4d56ad389c040a498f8`, [raw artifact 15385153971](https://github.com/natanelia/zerocopy/actions/runs/46431609339/artifacts/15385153971), job 141892560537. All six tests passed. Recomputed medians from all 54 complete measured child-process JSON records (18 per size, six order-balanced rounds of legacy, typed, legacy A/A) plus six separate profiling records. Exact descriptor SHA-256 matched across every cold/warm build, including seed, postings keys, offsets, memberships, overflow and active count.

| Roads | Legacy cold ms | Typed cold ms | Legacy warm ms | Typed warm ms | Legacy A/A cold ms |
|---:|---:|---:|---:|---:|---:|
| 1k | 4.283 | 5.470 | 3.624 | 4.312 | 4.428 |
| 10k | 52.245 | 27.620 | 38.715 | 17.297 | 52.646 |
| 100k | 322.621 | 101.670 | 304.243 | 101.561 | 335.536 |

Median paired typed/legacy cold ratios 1.276/.532/.317 (wins 0/6/6 of six); warm 1.188/.444/.332 (2/6/6). A/A cold ratios 1.026/1.028/1.036. At 100k, legacy hydration dominates one separately profiled cold build (242.5 ms of 324.3 ms), while typed count/sort/fill take 40.9/29.6/28.1 ms respectively, plus 2.5 ms allocation/prefix. Published descriptor exactly 9,422,400 bytes in both arms (78,003 cells, 565,555 memberships). Cold heapUsed after-minus-before median 108,997,628 → 8,188,692 bytes; this is a GC-sensitive allocation diagnostic, not peak memory. Process maxRSS medians 270,298 → 270,446 KiB; high-water includes pre-decoding input preparation, so no RSS reduction established. Profiled final typed temporary array capacities 3,245,464 bytes (excludes growth overlap and engine scratch). Typed arrayBuffers delta can be negative due to GC of prior input allocations; do not use it as peak. Scope: owner construction only, on Node22 and pre-decoded real road seed. No browser gain claimed yet.

**Decision:** preserve the candidate and its smaller-workload regression; do not default-select from these three sizes. Next bounded screen uses the exact same 100k fixture and existing 84-command browser harness with four position/carryover-balanced measured rounds, warmups and four arms (worker-local seeded, legacy shared, typed shared, duplicate legacy shared A/A). Chromium and Firefox at one and eight workers only: one-reader startup was previously worse than local, and eight-reader Firefox viewport p95 regressed. No repeat of the entire prior 1/2/4/8 matrix. The builder is the only algorithm change between shared arms; worker index, storage and revision handling remain unchanged. Report existing cold sum and new in-browser appColdMs (input preparation including extent + owner/worker creation/first step, excluding harness pauses and module import), grid construction time, command p95 by class, full extent, sampled cold/edit PSS and retained roots/replay checks. Owner-only PSS attribution uses complete sample windows inside the owner build on the same runner wall clock; missing samples stay null and cannot establish peak. Results are simulated editor data-service latency, not navigation or rendering. Do not treat the builder as a direct fix for steady-state Firefox tails: the shared descriptor and reader algorithm are identical. No automatic crossover policy, public API or runtime changes, new production PR, merge or publication. #100 remains draft with empty formal reviews and unresolved publication authorization; main unchanged.


## Typed shared grid browser decision and dense-query experiment — Nov 30

[Run 46432413922](https://github.com/natanelia/zerocopy/actions/runs/46432413922), exact head `d7834cbd9e93b49aef02650e5a790df699919a55`; all four jobs passed. Raw artifacts 15386945498 (Chromium 1), 15387305123 (Chromium 8), 15385946443 (Firefox 1), 15385856760 (Firefox 8). Recomputed from the complete measured JSON log records in jobs 141895364296/141895364093/141895364155/141895363617. 64 measured trials, 5,376 commands, 864 retained snapshot checks, 16 late-reader replays of 85 requests and three historical snapshots each, all rejecting both revision mismatches. Four balanced rounds per job; exclude warmups.

Primary arm medians, milliseconds except sampled PSS MiB. Local / legacy shared / typed shared respectively:

| Engine/readers | App startup | Grid build (legacy → typed) | All editing sum | Viewport p95 | Full extent command | Active editing PSS |
|---|---|---|---|---|---|---|
| Chromium 1 | 572.14 / 654.42 / 460.85 | 268.76 → 79.85 | 911.05 / 761.56 / 777.60 | 11.10 / 2.70 / 2.68 | 701.08 / 648.77 / 668.23 | 505.83 / 488.17 / 444.44 |
| Chromium 8 | 1301.57 / 647.13 / 453.11 | 224.30 → 60.37 | 2018.61 / 1153.98 / 1160.02 | 39.14 / 10.63 / 10.59 | 895.20 / 763.51 / 778.96 | 1137.30 / 710.50 / 661.48 |
| Firefox 1 | 844.97 / 953.10 / 703.27 | 402.36 → 136.00 | 2492.43 / 2479.91 / 2597.37 | 3.90 / 4.19 / 3.97 | 2330.05 / 2304.95 / 2427.36 | 735.56 / 824.06 / 731.22 |
| Firefox 8 | 1329.20 / 727.55 / 568.16 | 272.16 → 80.58 | 1739.17 / 1635.98 / 1646.82 | 8.97 / 11.05 / 10.10 | 1383.61 / 1313.11 / 1319.63 | 1466.40 / 1026.29 / 961.84 |

App startup includes in-browser input preparation, owner build, worker creation and first verified step, excludes navigation/imports/harness pauses. Paired typed/legacy shared app ratios .705/.697/.728/.791 (4/4 each); grid build ratios .303/.264/.329/.293 (4/4 each). Typed/local app ratios .797/.350/.812/.434 (4/4); typed/legacy shared PSS ratios .917/.937/.888/.945 (4/4,4/4,4/4,3/4). Typed/local edit PSS .880/.583/.937/.657. Sampled owner-window PSS medians local/legacy/typed: Chromium1 277.87/351.15/306.27, Chromium8 277.98/345.53/278.07, Firefox1 551.03/674.21/594.57, Firefox8 531.73/625.94/550.93 (all primary trials have at least one complete in-window sample; variable window lengths, not exact peak). Shared A/A paired app ratios 1.012/1.012/.983/1.029. Typed/local Firefox1 wide command was 36.53 vs 29.83 ms (0/4 wins), all edit sum +4.2% by medians and paired +7.2%; typed/local Firefox8 viewport p95 ratio 1.124 (1/4 wins), versus earlier 1.299 for legacy shared; same shared algorithm, so do not claim a causal tail fix. Firefox8 slowest-reader non-service viewport p95 diagnostic 4.21 → 5.15 ms, all four pairs worse; slowest scan p95 1.16 → 1.06 ms, 3/4 wins. These are separate per-trial percentile summaries, not additive or causal GC attribution. Whole edit comparisons between typed and legacy shared are near noise or worse, not a demonstrated steady-state optimization. Full extent commands remain a major share of measured time, with maximum reader scan median 615/713/2267/1182 ms in typed arms. The tested queries return full per-row validation/metadata tuples, not a count.

**Decision:** direct typed builder is a meaningful large-data opt-in startup improvement, not a universal default or production API. Same descriptor, no repeat of builder qualification. Existing 1k regression and Firefox dense/viewport tail caveats stand. Next bounded experiment examines the full-extent materialization cost using the already-qualified typed shared builder in all arms: original indexed cached query, identical indexed query without cache insertion on explicitly requested full-extent queries (hits reused, misses do not evict hot viewport entries), existing direct columnar slot scan for the same explicit broad query, and cached A/A. Preserve exact output and ordinary viewport code. Extend the prior 84-command trace with four query-only commands after the last churn: narrow, repeat same full extent, narrow, narrow. All eight readers, Chromium/Firefox, four balanced rounds. Full-extent detection is explicit in this proof harness, not a proposed automatic threshold. Coarse candidate/materialize/sort phases on full indexed queries and whole column scan timer on direct arm, report cache hits/misses, cache occupancy, first/repeated full query and subsequent narrow latency separately, process-tree sampled PSS and verified output/revision/retained roots. No per-row profiler overhead or assertion reduction. Direct slot scan is the existing implementation (not a new runtime algorithm); if neither alternative beats indexed baseline, use evidence to prioritize actual row materialization, not a cache policy. Do not infer a Firefox tail fix from full-query optimization, and do not generalize simulated validation to rendering. Main remains `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`, #100 draft exact head unchanged, merge/publication hold intact. No new production PR, deployment or release.


### Dense replay recovery — Nov 30

[Run 46435873863](https://github.com/natanelia/zerocopy/actions/runs/46435873863), head `fa628e5879a07f72ad47f1a8f25b420e44db90f8`: Chromium and Firefox both passed all 30 tests and four complete verified warmups. Both stopped in the first measured arm's late-reader negative check with `late reader rejected for unexpected reason: stale reader` (jobs 141907596329/141907596607). No complete measured rounds; do not use warmups as performance evidence. The extra query-only requests 85–88 mean `replayMessages.at(-1)` no longer carries a publication wire. The supposed out-of-order publication was actually a stale no-wire request, correctly rejected by the worker, so this is a harness fixture error. Select an actual later publication with revision >1 for the publication-sequence negative case, retaining the independent stale no-wire test, exact rejection reasons and subsequent full valid replay. No runtime, strategy, timing, oracle, fixture data, or test assertion changes. Re-run only the two failed cells; same four balanced arms and 88 commands. Do not start a competing experiment or infer a performance result from failure. Main and #100 approval hold unchanged.


## Dense-query decision and bounded block validation — Nov 30

[Run 46439109219](https://github.com/natanelia/zerocopy/actions/runs/46439109219), exact head `03942b53689428e2746184446d56454c4bb93ed8`: both recovery jobs succeeded; raw artifacts 15389027784 (Chromium), 15390365248 (Firefox). Recomputed from complete measured JSON records in jobs 141919007722/141919006840. Four balanced rounds per engine, four arms, 32 measured trials, 2,816 commands, 768 retained-root checks. Eight late readers replayed 89 requests, rejected both mismatches for exact expected reasons and checked all three retained roots. Exclude warmups and failed prior run.

Median trial values, ms except sampled active editing PSS MiB. Cached / no-insert / existing direct column scan:

| Engine | First full extent (84) | Repeated full extent (86) | All edit/query sum | Ordinary viewport p95 before dense | Active edit PSS |
|---|---|---|---|---|---|
| Chromium | 967.07 / 725.65 / 670.70 | 803.57 / 564.50 / 545.07 | 2241.64 / 1789.83 / 1687.21 | 12.93 / 13.23 / 11.18 | 809.60 / 638.77 / 618.96 |
| Firefox | 2566.63 / 871.21 / 851.68 | 2347.91 / 823.01 / 841.75 | 5462.06 / 2241.89 / 2233.37 | 15.86 / 15.78 / 17.70 | 976.82 / 933.45 / 964.65 |

Median paired first-full ratios no-insert/column .743/.697 Chromium, .340/.333 Firefox; repeat .689/.680 and .351/.354; all four pairs win each. Editing sum ratios .786/.753 and .410/.407 (4/4). Cached A/A first full 1.014/.992, repeat 1.031/1.040, edit 1.017/.994. Editing PSS ratios .794/.770 and .969/.978; Firefox memory benefit limited, sampled not exact peak. Each trial full query produces 200k returned row tuples across eight readers (by kind), and identical complete trace output counts 412,628. First full max reader materialize median cached → no-insert 828.08 → 580.62 ms Chromium, 2330.68 → 581.49 Firefox; max candidate 31.26 → 38.18 and 54.54 → 60.79, max sort 4.72 → 4.13 and 9.05 → 19.09. Max phases can come from different workers, not additive. No-insert removes cache eviction work, not the majority of row decoding: repeat aggregate hits 1488 → 7220 (out of 200k), and preserves hot entries (return-viewport step 87 hits 38 → 64 of 64). Chromium return step 87 median 13.87/19.95/19.72 ms (A/A 16.69); Firefox 13.50/1.71/1.51. Single commands are noisy, not p95 distributions. Firefox ordinary pre-dense viewport paired ratios no-insert 1.047, column scan 1.128 (0/4 wins), despite identical code before strategy activation; preserve noise/regression caveat, do not infer causal tail fix.

**Decision:** explicit broad-query no-insert or existing column scan is justified for this measured query workload; no universal threshold, do not replace viewport index or claim rendering gains. Both avoid cache pollution, but full-row materialization remains the major reader cost. Next proof uses the exact existing typed shared storage and 88-command trace: existing direct scan (baseline and A/A), indexed no-insert, bounded block projection. The new path resolves numeric field descriptors once, copies numeric slot blocks (1024 rows), uses a private 8192-value coordinate window to amortize range copies, validates geometry synchronously, and reads only scalar/connection metadata for matches. Oversized single geometry uses a one-off exact copy; no geometry view escapes in returned validation tuples. It preserves null/empty distinctions, occupancy, sort order, bounds validation, exact degenerate segment counts and historical snapshots. Tests include large coordinates array, window/block boundaries, Unicode/nulls, inactive and deleted rows, metadata edits, fork and actual attachment. This is private proof code; not zero-copy, not a public API, and not used for narrow queries. Report complete query-to-all-readers latency, copy counts/values and scratch allocation diagnostic (not peak), memory, repeated full and return viewport latency. Four balanced rounds, eight actual readers in Chromium/Firefox. No rerun of old matrix, no production changes. #100 draft and approval hold unchanged; main still `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`. No publication.
