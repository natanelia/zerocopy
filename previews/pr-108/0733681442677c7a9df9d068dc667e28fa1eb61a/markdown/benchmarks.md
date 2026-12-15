# Benchmarks

[README](https://natanelia.github.io/zerocopy/previews/pr-108/0733681442677c7a9df9d068dc667e28fa1eb61a/) · [Documentation](https://natanelia.github.io/zerocopy/previews/pr-108/0733681442677c7a9df9d068dc667e28fa1eb61a/docs/) · [Reproduction and raw samples](https://github.com/natanelia/zerocopy/blob/main/proofs/collection-timings-20261215/README.md) · [September timings](https://natanelia.github.io/zerocopy/previews/pr-108/0733681442677c7a9df9d068dc667e28fa1eb61a/docs/benchmarks/#september-2026-collection-timings) · [Memory measurements](https://natanelia.github.io/zerocopy/previews/pr-108/0733681442677c7a9df9d068dc667e28fa1eb61a/docs/benchmarks/#memory-shared-vs-immutablejs-vs-native)

## Performance

**Run the browser benchmarks** with the [product catalog](https://natanelia.github.io/zerocopy/previews/pr-108/0733681442677c7a9df9d068dc667e28fa1eb61a/investigation-benchmark/) or the [map transport lab](https://natanelia.github.io/zerocopy/previews/pr-108/0733681442677c7a9df9d068dc667e28fa1eb61a/lab/). The catalog separates the first local read, repeat reads, edits and the time from construction to the first answer. The lab times publishing a numeric map through the last worker reply. Both export individual samples and check both readers at the default settings.

The local collection timings below were recorded before the follow-up changes to worker lookups and JSON handling. They exclude worker communication.

**Repeated scans improved most.** For 10,000 items, ordered `forEach` fell from 0.4605 to 0.0506 ms and sorted `keys` from 0.7409 to 0.1643 ms. Ordered iteration finished ahead of Immutable.js and close to native Map. Sorted key iteration finished ahead of native Map plus sorting. The [bounded scan cache](https://natanelia.github.io/zerocopy/previews/pr-108/0733681442677c7a9df9d068dc667e28fa1eb61a/docs/memory/#storage-choices) takes work to populate. On Bun the second traversal was slower in a separate four-pass test. Both scans were faster by the third pass.

**Point reads and writes depend on the workload.** First reads improved by 18% in throughput but still took 1.0227 ms versus 0.6496 ms for Immutable.js. The 32,768-key read finished ahead of Immutable.js. Inserting Unicode keys and values was 1.42× as fast as before. Warm map reads took 0.1256 ms versus 0.1154 ms before. Mutable native construction still wins most build comparisons.

**Sequence results varied.** Queue construction took 0.7281 ms versus 0.4862 ms before in the initialized benchmark. Stack and linked-list builds also had slower rows. In [alternating same-process builds](https://github.com/natanelia/zerocopy/blob/main/proofs/collection-timings-20261215/README.md#paired-sequence-builds), the median paired throughput ratio for enqueue was 0.92× on Bun and 1.01× on Node. Small differences on this machine may reflect runtime or scheduling variation.

### How to read these results

Measured December 15, 2026 (Singapore time) on an Apple M3 Pro running macOS arm64, Bun 1.4.2, Immutable.js 5.1.9 and the Rust 1.100.0 WASM kernel. **Before** is [8bcc341c](https://github.com/natanelia/zerocopy/commit/8bcc341c124024da4542936f79730b93ae006e97). **Shared** is the revised library identified by the [recorded source hashes](https://github.com/natanelia/zerocopy/blob/main/proofs/collection-timings-20261215/README.md). All times are **milliseconds per complete workload**, with lower times better. A ratio above 1 means Shared was faster than Before. A dash means the driver has no comparable Immutable.js case.

Each cell is the median of 45 samples from three process rounds with ten warm-ups per case. The drivers rotate library order and validate outputs and retained bases outside timing. Native builds use a mutable Map or Array. Updates to an existing native collection copy once per workload unless indicated. Shared and Immutable.js produce persistent versions at each scalar update. These local timings exclude worker dispatch and transfer.

### Initialized collections

Builds create 10,000 items with individual calls. Reads, peeks and scans repeat on an unchanged 10,000-item snapshot. Each non-build sample averages 20 workloads. Removals change ten items. The linked-list reads cover the first 100 positions or 50 at each end. Map and ordered-map values are strings. Sequence and sorted-map values are numbers. Native sorted iteration includes sorting. Ordered iteration counts callbacks. The [scan control](https://github.com/natanelia/zerocopy/blob/main/proofs/collection-timings-20261215/README.md#consecutive-scans) also consumes and verifies every returned key and value.

| Workload | Before | Shared | Before / Shared | Immutable.js | Native |
|---|---:|---:|---:|---:|---:|
| SharedMap.set | 1.5448 | 1.5664 | 0.99× | 2.6376 | 0.1651 |
| SharedMap.get | 0.1154 | 0.1256 | 0.92× | 0.5297 | 0.0726 |
| SharedMap.has | 0.2395 | 0.2427 | 0.99× | 0.8286 | 0.2342 |
| SharedMap.delete | 0.001879 | 0.002042 | 0.92× | 0.002619 | 0.0246 |
| SharedMap.setMany(100) | 0.0219 | 0.0223 | 0.98× | 0.0295 | 0.0261 |
| SharedList.push | 0.7012 | 0.8387 | 0.84× | 0.8300 | 0.0252 |
| SharedList.get | 0.0470 | 0.0495 | 0.95× | 0.0819 | 0.0248 |
| SharedList.pop | 0.000321 | 0.000458 | 0.70× | 0.001194 | 0.0146 |
| SharedList.forEach | 0.0227 | 0.0247 | 0.92× | 0.1137 | 0.0168 |
| SharedStack.push | 0.3654 | 0.4498 | 0.81× | 0.1065 | 0.0256 |
| SharedStack.peek | 0.0771 | 0.0787 | 0.98× | 0.0758 | 0.0724 |
| SharedStack.pop | 0.000352 | 0.000354 | 0.99× | 0.000502 | 0.0125 |
| SharedQueue.enqueue | 0.4862 | 0.7281 | 0.67× | — | 0.0262 |
| SharedQueue.peek | 0.1046 | 0.1018 | 1.03× | — | 0.0287 |
| SharedQueue.dequeue | 0.000260 | 0.000263 | 0.99× | — | 0.0196 |
| SharedQueue.enq+deq(100) | 0.005212 | 0.005162 | 1.01× | — | 0.0249 |
| SharedLinkedList.prepend | 1.9127 | 2.0330 | 0.94× | — | 6.8004 |
| SharedLinkedList.append | 0.6217 | 0.8800 | 0.71× | — | 0.0259 |
| SharedLinkedList.get(0-99) | 0.002525 | 0.003429 | 0.74× | — | 0.000279 |
| SharedLinkedList.removeFirst | 0.001054 | 0.001404 | 0.75× | — | 0.0243 |
| SharedDoublyLinkedList.prepend | 2.0770 | 2.0555 | 1.01× | — | 6.5988 |
| SharedDoublyLinkedList.append | 0.5401 | 0.7785 | 0.69× | — | 0.0222 |
| SharedDoublyLinkedList.get(front) | 0.001673 | 0.001844 | 0.91× | — | 0.000148 |
| SharedDoublyLinkedList.get(back) | 0.002285 | 0.002069 | 1.10× | — | 0.000154 |
| SharedDoublyLinkedList.removeFirst | 0.001002 | 0.001108 | 0.90× | — | 0.0270 |
| SharedDoublyLinkedList.removeLast | 0.000465 | 0.000460 | 1.01× | — | 0.007394 |
| SharedOrderedMap.set | 1.9413 | 1.9871 | 0.98× | 4.3357 | 0.2468 |
| SharedOrderedMap.get | 0.1871 | 0.1815 | 1.03× | 0.9240 | 0.2237 |
| SharedOrderedMap.has | 0.2432 | 0.2416 | 1.01× | 1.1612 | 0.2434 |
| SharedOrderedMap.delete | 0.001756 | 0.001846 | 0.95× | 0.004452 | 0.0180 |
| SharedOrderedMap.forEach | 0.4605 | 0.0506 | 9.10× | 0.1853 | 0.0511 |
| SharedSortedMap.set | 2.0495 | 2.0410 | 1.00× | — | 0.3075 |
| SharedSortedMap.get | 0.2408 | 0.2521 | 0.96× | — | 0.1697 |
| SharedSortedMap.has | 0.3365 | 0.2489 | 1.35× | — | 0.1713 |
| SharedSortedMap.delete | 0.002410 | 0.002208 | 1.09× | — | 0.0342 |
| SharedSortedMap.keys(sorted) | 0.7409 | 0.1643 | 4.51× | — | 0.4117 |

### Builds including arena creation

These builds time the reset, memory and WASM instance creation together with the same 10,000 updates. Each sample builds one collection. All modules have already loaded.

| Workload | Before | Shared | Before / Shared | Immutable.js | Native |
|---|---:|---:|---:|---:|---:|
| SharedMap.set | 2.2134 | 2.2114 | 1.00× | 2.6443 | 0.1651 |
| SharedList.push | 1.2282 | 1.2148 | 1.01× | 0.7206 | 0.0272 |
| SharedStack.push | 0.9510 | 0.8544 | 1.11× | 0.1012 | 0.0270 |
| SharedQueue.enqueue | 1.1787 | 1.1485 | 1.03× | — | 0.0232 |
| SharedLinkedList.prepend | 2.6371 | 2.5225 | 1.05× | — | 6.5681 |
| SharedLinkedList.append | 1.2723 | 1.1607 | 1.10× | — | 0.0230 |
| SharedDoublyLinkedList.prepend | 3.2119 | 2.7177 | 1.18× | — | 6.5129 |
| SharedDoublyLinkedList.append | 2.8842 | 1.7289 | 1.67× | — | 0.0176 |
| SharedOrderedMap.set | 4.3727 | 4.3116 | 1.01× | 4.7098 | 0.2381 |
| SharedSortedMap.set | 4.8803 | 4.9571 | 0.98× | — | 0.3203 |

### Cold reads, large maps and mixed access

Each cold scan starts with an attached reader and empty caches. The large scan reads 32,768 keys, twice the entry limit of the primary value cache. Mixed access changes 1,024 distinct values and immediately calls `get` and `has` on each. The fork scan alternates 10,000 reads between two retained versions.

| Workload | Before | Shared | Before / Shared | Immutable.js | Native |
|---|---:|---:|---:|---:|---:|
| cold.get | 1.2052 | 1.0227 | 1.18× | 0.6496 | 0.1544 |
| beyond-cache.get | 2.4726 | 1.9343 | 1.28× | 2.3075 | 0.5247 |
| mixed.set-get-has | 0.2281 | 0.1594 | 1.43× | 0.3615 | 0.0896 |
| forks.get | 0.2560 | 0.2565 | 1.00× | 0.7601 | 0.2425 |

### Scalar writes on shuffled keys

These independent processes use a fixed shuffle. Inserts build 10,000 distinct entries. Overwrites and mixed chains change 1,000 entries. The fork case creates 64 independent updates from the same retained base and copies the native map once per fork. Only `build.first-use` times arena creation. All ten Shared cases produced byte-identical published data and unchanged arena allocation counts versus the baseline.

| Workload | Before | Shared | Before / Shared | Immutable.js | Native |
|---|---:|---:|---:|---:|---:|
| build.string | 1.1789 | 1.1866 | 0.99× | 3.2379 | 0.1309 |
| build.number | 1.0620 | 1.0347 | 1.03× | 3.4115 | 0.1308 |
| build.unicode | 2.1121 | 1.4869 | 1.42× | 3.3384 | 0.1319 |
| build.long-prefix | 3.7260 | 3.7068 | 1.01× | 11.7205 | 0.1625 |
| overwrite.string | 0.1653 | 0.1737 | 0.95× | 0.3638 | 0.0401 |
| overwrite.number | 0.1605 | 0.1553 | 1.03× | 0.8639 | 0.0392 |
| overwrite.after-read | 0.1972 | 0.1948 | 1.01× | 0.7169 | 0.0344 |
| forks.set | 0.0422 | 0.0378 | 1.12× | 0.0240 | 2.1292 |
| mixed.set-get-has | 0.2372 | 0.1790 | 1.32× | 0.9461 | 0.0608 |
| build.first-use | 1.9401 | 1.2434 | 1.56× | 3.3695 | 0.1383 |

## Worker benchmarks

The [product-catalog worker benchmark](https://natanelia.github.io/zerocopy/previews/pr-108/0733681442677c7a9df9d068dc667e28fa1eb61a/investigation-benchmark/) separates cold full-object `.get()`, cached reads, selective `.get()`/`getView()` queries and construction through first answer. Its preserved legacy control measures four baseline cases (SharedMap plus incremental-copy native Map, Immutable.js Map and Immer Map) across all phases. It adds **full copy** (the entire updated dataset to both readers) only for **Publish the edited revision** and **Replace and publish 100 products**, listing the full-copy cases immediately after SharedMap. The [SharedMap memory report](https://natanelia.github.io/zerocopy/previews/pr-108/0733681442677c7a9df9d068dc667e28fa1eb61a/docs/memory-comparison/) preserves an earlier workload using incremental copies only. View results describe their explicitly different API; historical tables and memory bars are not refreshed by rebuilding the library.

## September 2026 collection timings

The following historical timings and memory measurements retain their original source, platform and methodology. The December run above uses a different machine and kernel. Compare versions within each run.

**Zerocopy vs Immutable.js vs native collections.** `Shared` means zerocopy. Times cover complete workloads, not single calls. Lower times are better. Ratios compare Shared with the named reference.

Measured on September 14, 2026, in the [GitHub validation run](https://github.com/natanelia/zerocopy/actions/runs/34801792862). The runner used Bun 1.4.2, Immutable.js 5.1.9, AssemblyScript 0.28.20, Linux x64, and an AMD EPYC 7763 processor. Each result is the median of 45 samples across three process rounds, with ten warm-ups per case and rotated library order. Results and retained bases are checked outside timing.

**The first tables exclude arena creation and use repeated reads.** Every build creates a fresh collection through individual persistent updates. First-use results below include arena creation. Native builds use a fresh mutable Map or Array. Updates to an existing native collection include one copy per workload to preserve its base, then apply changes to that copy. Shared and Immutable.js return new versions at each scalar update.

Build, read, peek, and scan rows process 10,000 items unless stated otherwise. Removal rows apply ten removals to a 10,000-item base. `setMany(100)` changes 100 entries; Immutable.js uses persistent `set`, not `withMutations`. `enq+deq(100)` performs 100 enqueue/dequeue pairs. Linked-list indexed reads cover 100 positions; front/back reads cover 50 each. Map and ordered-map values are strings. Sequence and sorted-map values are numbers. Sorted keys use a fixed shuffled insertion order; native sorted iteration includes sorting.

### Benchmark Results (N=10000)

<!-- library-timing-tables:start -->
**SharedMap vs Immutable.Map vs Native Map**
| Operation | Shared | Immutable | vs Imm | Native | vs Native |
|-----------|--------|-----------|--------|--------|-----------|
| set | 3.8413ms | 5.6149ms | 1.46x faster | 0.4119ms | 9.33x slower |
| get | 0.2339ms | 0.9340ms | 3.99x faster | 0.1553ms | 1.51x slower |
| has | 0.5369ms | 1.2964ms | 2.41x faster | 0.4811ms | 1.12x slower |
| delete | 0.006908ms | 0.006835ms | 1.01x slower | 0.1233ms | 17.84x faster |
| setMany(100) | 0.0746ms | 0.0569ms | 1.31x slower | 0.1094ms | 1.47x faster |

**SharedList vs Immutable.List vs Native Array**
| Operation | Shared | Immutable | vs Imm | Native | vs Native |
|-----------|--------|-----------|--------|--------|-----------|
| push | 0.7539ms | 1.5979ms | 2.12x faster | 0.0521ms | 14.47x slower |
| get | 0.1263ms | 0.1030ms | 1.23x slower | 0.0381ms | 3.32x slower |
| pop | 0.000648ms | 0.003137ms | 4.84x faster | 0.0392ms | 60.58x faster |
| forEach | 0.0549ms | 0.1764ms | 3.21x faster | 0.0240ms | 2.29x slower |

**SharedStack vs Immutable.Stack vs Native Array**
| Operation | Shared | Immutable | vs Imm | Native | vs Native |
|-----------|--------|-----------|--------|--------|-----------|
| push | 1.0043ms | 0.2010ms | 5.00x slower | 0.0611ms | 16.45x slower |
| peek | 0.1310ms | 0.1313ms | 1.00x faster | 0.1144ms | 1.15x slower |
| pop | 0.000732ms | 0.001400ms | 1.91x faster | 0.0373ms | 50.94x faster |

**SharedQueue vs Native Array**
| Operation | Shared | Native | vs Native |
|-----------|--------|--------|-----------|
| enqueue | 1.2133ms | 0.0482ms | 25.17x slower |
| peek | 0.2426ms | 0.0661ms | 3.67x slower |
| dequeue | 0.000509ms | 0.0359ms | 70.45x faster |
| enq+deq(100) | 0.0116ms | 0.0425ms | 3.65x faster |

**SharedLinkedList vs Native Array**
| Operation | Shared | Native | vs Native |
|-----------|--------|--------|-----------|
| prepend | 5.4781ms | 9.2912ms | 1.70x faster |
| append | 1.3051ms | 0.0465ms | 28.08x slower |
| get(0-99) | 0.006275ms | 0.000666ms | 9.43x slower |
| removeFirst | 0.003049ms | 0.0393ms | 12.89x faster |

**SharedDoublyLinkedList vs Native Array**
| Operation | Shared | Native | vs Native |
|-----------|--------|--------|-----------|
| prepend | 5.8770ms | 9.3235ms | 1.59x faster |
| append | 1.3110ms | 0.0538ms | 24.39x slower |
| get(front) | 0.005538ms | 0.000344ms | 16.12x slower |
| get(back) | 0.005599ms | 0.000343ms | 16.34x slower |
| removeFirst | 0.003077ms | 0.0376ms | 12.24x faster |
| removeLast | 0.000863ms | 0.0259ms | 29.99x faster |

**SharedOrderedMap vs Immutable.OrderedMap vs Native Map**
| Operation | Shared | Immutable | vs Imm | Native | vs Native |
|-----------|--------|-----------|--------|--------|-----------|
| set | 6.3215ms | 10.2688ms | 1.62x faster | 0.7616ms | 8.30x slower |
| get | 0.4301ms | 1.6793ms | 3.90x faster | 0.6198ms | 1.44x faster |
| has | 0.5580ms | 1.9326ms | 3.46x faster | 0.5494ms | 1.02x slower |
| delete | 0.006266ms | 0.0104ms | 1.65x faster | 0.0776ms | 12.38x faster |
| forEach | 1.5027ms | 0.2105ms | 7.14x slower | 0.0998ms | 15.06x slower |

**SharedSortedMap vs Native Map**
| Operation | Shared | Native | vs Native |
|-----------|--------|--------|-----------|
| set | 6.6242ms | 0.6876ms | 9.63x slower |
| get | 0.7011ms | 0.4880ms | 1.44x slower |
| has | 0.6468ms | 0.4476ms | 1.45x slower |
| delete | 0.006447ms | 0.0729ms | 11.32x faster |
| keys(sorted) | 2.4290ms | 0.9531ms | 2.55x slower |
<!-- library-timing-tables:end -->

The string `SharedMap.set` workload is 1.46x faster than Immutable.js in this run. Results near 1.00x are not established improvements. These are Bun microbenchmarks, not application, browser, or worker-transfer speed guarantees.

### First-use builds, including arena creation

This table includes Shared arena reset, new WebAssembly memory, and WASM instance creation inside the timed workload. Inputs and sample counts are the same as above. Immutable.js and native collections have no equivalent arena initialization cost.

| Workload | Shared | Immutable | vs Imm | Native | vs Native |
|---|---:|---:|---|---:|---|
| SharedMap.set | 9.3940ms | 5.8996ms | 1.59x slower | 0.4128ms | 22.75x slower |
| SharedList.push | 6.9694ms | 1.6735ms | 4.16x slower | 0.0940ms | 74.18x slower |
| SharedStack.push | 6.6314ms | 0.1973ms | 33.61x slower | 0.0840ms | 78.96x slower |
| SharedQueue.enqueue | 7.0335ms | N/A | N/A | 0.0492ms | 143.07x slower |
| SharedLinkedList.prepend | 11.3363ms | N/A | N/A | 9.3290ms | 1.22x slower |
| SharedLinkedList.append | 8.1099ms | N/A | N/A | 0.0453ms | 179.09x slower |
| SharedDoublyLinkedList.prepend | 11.7740ms | N/A | N/A | 9.1520ms | 1.29x slower |
| SharedDoublyLinkedList.append | 8.1714ms | N/A | N/A | 0.0371ms | 220.26x slower |
| SharedOrderedMap.set | 12.2661ms | 10.0788ms | 1.22x slower | 0.7581ms | 16.18x slower |
| SharedSortedMap.set | 11.5702ms | N/A | N/A | 0.6686ms | 17.31x slower |

### Scalar map writes across different keys

These tests call ordinary `set` for every update. They do not use a bulk builder, `withMutations`, or repeated changes to a few keys. The insert order is a fixed shuffle. Overwrite rows change 1,000 distinct keys in a 10,000-item base. The long-prefix case uses a shared 128-character key prefix. The fork row creates 64 separate snapshots from one base; native copies once per fork. All returned versions are immediately readable and shareable.

Each workload and library runs in an independent process for each round. There are 45 timed samples per cell. Setup and full output checks are outside timing, except arena creation in the explicitly marked first-use row.

| Workload | Shared | Immutable | vs Imm | Native | vs Native |
|---|---:|---:|---|---:|---|
| Insert 10,000 new string values; shuffled keys | 3.4796ms | 6.9285ms | 1.99x faster | 0.3104ms | 11.21x slower |
| Insert 10,000 new numeric values; shuffled keys | 2.6059ms | 6.3545ms | 2.44x faster | 0.3160ms | 8.25x slower |
| Insert 10,000 Unicode keys and values | 8.7007ms | 6.7029ms | 1.30x slower | 0.3389ms | 25.68x slower |
| Insert 10,000 keys with a long shared prefix | 7.5466ms | 20.2847ms | 2.69x faster | 0.3452ms | 21.86x slower |
| Change 1,000 distinct string entries | 0.3678ms | 0.6531ms | 1.78x faster | 0.1198ms | 3.07x slower |
| Change 1,000 distinct numeric entries | 0.3335ms | 0.8786ms | 2.63x faster | 0.0963ms | 3.46x slower |
| Change 1,000 numeric entries after a full read | 0.4374ms | 0.6407ms | 1.46x faster | 0.1059ms | 4.13x slower |
| 64 independent updates from one retained base | 0.0599ms | 0.0443ms | 1.35x slower | 9.6084ms | 160.32x faster |
| 1,000 changed set/get/has sequences | 0.5443ms | 0.8430ms | 1.55x faster | 0.1466ms | 3.71x slower |
| Insert 10,000 strings including arena creation | 3.7682ms | 7.1686ms | 1.90x faster | 0.3706ms | 10.17x slower |

Numeric insertion and dispersed numeric overwrites exceed 2x Immutable.js in this run. String insertion reaches 1.99x. Unicode construction and independent forks are slower than Immutable.js. There is no general 2x scalar-write advantage.

### Cold reads, larger key sets, and mixed updates

A repeated read can use a bounded process-local cache. The first-read case attaches an empty read cache before each timed scan. The 32,768-key case exceeds the value-cache entry limit. The mixed case changes a key, reads its new value, and checks membership 1,024 times. The final case alternates reads between two retained snapshots. Each cell has 45 samples.

| Workload | Shared | Immutable | vs Imm | Native | vs Native |
|---|---:|---:|---|---:|---|
| First read of 10,000 numeric keys | 2.5339ms | 1.1957ms | 2.12x slower | 0.3142ms | 8.07x slower |
| Read 32,768 numeric keys | 5.1745ms | 5.5349ms | 1.07x faster | 1.2018ms | 4.31x slower |
| 1,024 set/get/has sequences | 0.8499ms | 0.6452ms | 1.32x slower | 0.4404ms | 1.93x slower |
| 10,000 reads alternating two snapshots | 0.5495ms | 1.4999ms | 2.73x faster | 0.6843ms | 1.25x faster |

These fixed-order workloads differ from the independent-process shuffled write suite. Warm lookup gains are not uncached lookup gains; the mixed-update rows measure different access patterns.

### Evidence

The [recorded summary](https://github.com/natanelia/zerocopy/blob/main/proofs/results/map-set-index-summary.json) contains scalar-write medians, memory results, source and driver checksums, and test counts. The [September 14 validation run](https://github.com/natanelia/zerocopy/actions/runs/34801792862) records the original workflow.

The raw archive expired on December 13, 2026. It held 1,800 paired scalar-write timing samples, 4,005 original-table samples, 1,080 first-use samples, 540 extra read-workload samples, 108 isolated memory measurements, and test logs. The committed summary omits the individual timing samples and test logs.

The [scalar-write report](https://github.com/natanelia/zerocopy/blob/main/proofs/map-set-performance.md) explains the comparison with the same engine without the writer index. [Earlier experiments](https://github.com/natanelia/zerocopy/blob/main/proofs/README.md) retain their own source versions, raw data, and results; they are not measurements of the current source.

## Memory: Shared vs Immutable.js vs native

Lower memory is better. One MiB is 1,048,576 bytes. These measurements use the same validated source and runner as the speed tables. They compare libraries, not different zerocopy releases.

The metric is **incremental post-GC V8 heap use plus full retained backing buffers**. It includes Shared's JavaScript keys, values, caches, wrappers, auxiliary buffers, and unused space in active WASM memory. It is not a comparison of Shared payload bytes with another library's complete storage.

Node.js v22.23.2 runs each library, type, size, and scenario in an isolated process with `--expose-gc`. Results are medians of three independent processes. Library imports, warm-up, and empty default arenas precede the heap baseline. Startup, code memory, total process RSS, and peak temporary memory are excluded.

### One retained collection after reads

Maps use string keys and string values. Lists and stacks use numbers. Construction uses scalar writes. All values are checked before measurement, so Shared's read-cache cost is included. Only the latest handle is retained, but Shared arenas still contain allocated intermediate nodes.

| Collection and workload | Shared | Immutable | vs Imm | Native | vs Native |
|---|---:|---:|---|---:|---|
| Map, 10,000 items | 1.966 MiB | 2.050 MiB | 4.1% less | 0.898 MiB | 118.9% more |
| List, 10,000 items | 0.297 MiB | 0.258 MiB | 15.3% more | 0.079 MiB | 274.5% more |
| Stack, 10,000 items | 0.292 MiB | 0.409 MiB | 28.6% less | 0.078 MiB | 272.9% more |
| OrderedMap, 10,000 items | 2.159 MiB | 2.938 MiB | 26.5% less | 0.898 MiB | 140.4% more |
| Map, 100,000 items | 14.770 MiB | 19.104 MiB | 22.7% less | 8.081 MiB | 82.8% more |
| List, 100,000 items | 1.922 MiB | 1.994 MiB | 3.6% less | 0.876 MiB | 119.3% more |
| Stack, 100,000 items | 1.669 MiB | 3.843 MiB | 56.6% less | 0.875 MiB | 90.6% more |
| OrderedMap, 100,000 items | 16.276 MiB | 27.210 MiB | 40.2% less | 8.081 MiB | 101.4% more |

The 10,000-item map uses 4.1% less than Immutable.js in this run, while the 100,000-item map uses 22.7% less. Treat the small difference at 10,000 items with care because heap measurements vary. Shared still uses more memory than native Map. The writer index adds no reserved backing memory: its scratch area fits in the prefix already reserved by each arena.

### Compacted collections and retained history

Compacted rows rebuild Shared's live data in a fresh arena. The source and its default arena reference are released, then all live values are checked again. The other libraries use their normal GC-managed representations. Compaction time and peak memory while both arenas coexist are not included in retained size.

History rows keep 32 snapshots of a 10,000-key map while changing one key. Shared and Immutable.js retain versions; native Map retains 31 shallow copies plus its original. Only the changed key is checked in these history cases. Their cache state differs from the full-read cases above.

| Collection and workload | Shared | Immutable | vs Imm | Native | vs Native |
|---|---:|---:|---|---:|---|
| Map, 10,000 items; Shared compacted | 1.645 MiB | 2.051 MiB | 19.8% less | 0.898 MiB | 83.2% more |
| Map, 10,000 items; 32 snapshots | 1.054 MiB | 2.048 MiB | 48.5% less | 14.463 MiB | 92.7% less |
| OrderedMap, 10,000 items; Shared compacted | 1.747 MiB | 2.938 MiB | 40.6% less | 0.898 MiB | 94.5% more |
| OrderedMap, 10,000 items; 32 snapshots | 1.248 MiB | 2.912 MiB | 57.1% less | 14.463 MiB | 91.4% less |

Compaction is explicit, not automatic reclamation. Old snapshots, workers, payloads, nested values, or default references can keep the source arena alive. An arena reserves at least 128 KiB. The tables do not imply that every Shared collection is smaller than every alternative. Only directly corresponding Map, OrderedMap, List/Array, and Stack/Array representations are measured here. Missing Immutable.js types are not substituted with unrelated types.

### Batched List writer allocation

The additive `SharedList.setMany(entries)` API copies each affected branch and leaf once per batch. The diagnostic below compares **append-only WASM writer allocation** for one complete numeric batch against a loop of scalar `set` calls at baseline `a4265a0608ec25eec5719496225212db6b251989`. Both versions retain the original List and return the same final values; intermediate scalar snapshots are not retained. This measures newly allocated writer bytes, including intermediate paths left in the scalar arena. It excludes JavaScript objects, garbage collection, backing-buffer capacity, and process RSS, so it does not use the total retained-memory metric of the tables above.

| Complete numeric edit batch | Scalar `set` loop | One `setMany` call | Fewer writer bytes |
| --- | ---: | ---: | ---: |
| 256 clustered edits in a 32,768-item List | 131,072 B | 2,688 B | 97.95% |
| 256 submitted edits at 16 indexes in a 32,768-item List | 131,072 B | 512 B | 99.61% |
| 256 scattered edits in a 32,768-item List | 131,072 B | 62,848 B | 52.05% |
| 1,024 scattered edits in a 65,536-item List | 654,976 B | 216,448 B | 66.95% |
| 4 scattered edits in a 32,768-item List | 2,048 B | 1,664 B | 18.75% |

More than 4,096 distinct edits also allocate staging records in the append-only arena. The 4,096-edit boundary case allocates 33,792 B; the 4,097-edit case allocates 82,960 B, including 49,168 B of staging. These are measured allocation totals with full source/result checks and an independent node-count model. Fewer allocated bytes alone do not establish faster calls, especially for small or scattered batches.

The [before record](https://github.com/natanelia/zerocopy/blob/main/proofs/list-set-many-20261108/results/allocation-before.json), [after record](https://github.com/natanelia/zerocopy/blob/main/proofs/list-set-many-20261108/results/allocation-after.json), and [batch proof report](https://github.com/natanelia/zerocopy/blob/main/proofs/list-set-many-20261108/README.md) contain every case, the exact scope, and reproduction instructions. The existing cross-library memory tables remain separate measurements.

### Reproduce the timing and memory comparisons

From the project directory:

```sh
bun install
bun run build:wasm
bun run build:browser
bash proofs/run-hot-path-evidence.sh
```

This records the eight timing tables for initialized arenas, first-use builds with arena creation, cold and mixed reads, and the three-library memory comparison. All variants retain the same inputs and validate their results. Raw JSON and generated tables are written below `proofs/results/hot-path/` and `proofs/results/cold-build/`.

Run the independent-process scalar-write comparison:

```sh
node proofs/run-map-set.mjs proofs/results/map-set.json
```

Run only the memory comparison after the portable build:

```sh
node proofs/library-memory.mjs proofs/results/library-memory.json
```

The driver starts isolated child processes with explicit garbage collection. It saves samples, heap measurements, backing-buffer totals, library versions, and checksums. Later runtimes or different hardware can produce different results. Keep new runs separate from the recorded summary.
