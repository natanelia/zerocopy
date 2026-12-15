# Collection timings on December 15, 2026

[All 60 collection workloads](../../docs/benchmarks.md#performance) · [Compressed samples](samples.json.gz) · [Table generator](report.mjs)

These local measurements compare [8bcc341c](https://github.com/natanelia/zerocopy/commit/8bcc341c124024da4542936f79730b93ae006e97) with the revised source on Apple M3 Pro, macOS arm64, Bun 1.4.2, Node.js 22.23.3 and Immutable.js 5.1.9. The run date uses Singapore time. Raw timestamps use UTC. Lower milliseconds per workload are better. Ratios divide baseline time by revised time. Clock frequency and CPU affinity were uncontrolled.

The [collection driver](../readme-libraries.ts) recorded these SHA-256 identifiers for the TypeScript and Rust inputs and the compiled kernel. The archive includes the ordered file lists, driver hashes and all measured samples. Both versions used Rust 1.100.0 and the same kernel.

| Input | SHA-256 |
|---|---|
| Before | `93b249874306a8824c93cd4801e894eed46313814854f7fee9c7b92d4753d724` |
| Shared | `b55fccbc55238b9c59e6bf7878602e367de1395c5321a4710664a61cbd554513` |
| persistent-core.wasm | `2d2f46ae88e7d5a26e55c9b5b5ac9be4b91471b36b9742643069136388978f6d` |

## Reproduce

Run `node proofs/collection-timings-20261215/report.mjs` from the project root to recompute the tables from the archive. For new measurements, prepare separate clean baseline and revised checkouts with the [pinned dependencies](../../CONTRIBUTING.md). In each checkout run `bun run build:wasm` and `bun run build:browser`. From the revised root, pass the baseline checkout and a new output path.

```sh
bash proofs/collection-timings-20261215/record.sh "$BASE" "$OUTPUT"
node proofs/collection-timings-20261215/report.mjs "$OUTPUT"
```

The script runs the [library](../readme-libraries.ts), [cold and mixed](../hot-path-workloads.ts) and [scalar write](../run-map-set.mjs) drivers. The library and cold workloads alternate checkout order across rounds. Reference columns use the revised checkout's runs. The scalar driver rotates both checkouts with the references and compares allocation counts and payload hashes outside timing. The portable driver copies its case file into the baseline checkout. The same file exists at the recorded baseline revision.

## Portable build controls

The [portable driver](../run-map-set-cross-runtime.mjs) loads built JavaScript with embedded WASM. Each case uses 20 warm-ups and 15 samples in each of three process rounds with rotated variants. Insertions build 10,000 entries. Updates change 1,000 keys while keeping the original base. The fork case retains another live branch. Native updates copy once. Only the cold insertion includes arena creation. These cases use different strings and key ordering from the collection tables. The driver verifies published values through an independent reader.


| Workload | Before | Shared | Before / Shared | Immutable.js | Native |
|---|---:|---:|---:|---:|---:|
| bun insert-string | 1.3888 | 1.5268 | 0.91× | 3.2805 | 0.1684 |
| bun insert-shuffled-string | 1.6030 | 1.5147 | 1.06× | 4.0887 | 0.2042 |
| bun insert-number | 0.9668 | 0.9685 | 1.00× | 3.7178 | 0.1636 |
| bun update-string | 0.2255 | 0.2361 | 0.96× | 0.6423 | 0.0400 |
| bun update-number | 0.1499 | 0.1534 | 0.98× | 0.3912 | 0.0365 |
| bun mixed-number | 0.2165 | 0.1648 | 1.31× | 0.6126 | 0.0473 |
| bun insert-unicode | 2.1714 | 1.8191 | 1.19× | 3.7862 | 0.1607 |
| bun insert-long | 2.4552 | 2.4048 | 1.02× | 7.4140 | 0.1699 |
| bun fork-update-string | 0.2325 | 0.2251 | 1.03× | 0.4725 | 0.0428 |
| bun cold-insert-string | 1.8932 | 1.8655 | 1.01× | 3.4605 | 0.1647 |
| node insert-string | 1.6453 | 1.7241 | 0.95× | 2.1098 | 0.4653 |
| node insert-shuffled-string | 1.7730 | 1.8624 | 0.95× | 2.4328 | 0.5570 |
| node insert-number | 1.5487 | 1.5950 | 0.97× | 2.1447 | 0.4883 |
| node update-string | 0.2135 | 0.2077 | 1.03× | 0.3467 | 0.5233 |
| node update-number | 0.1787 | 0.1677 | 1.07× | 0.3430 | 0.5069 |
| node mixed-number | 0.2856 | 0.1783 | 1.60× | 0.4516 | 0.5336 |
| node insert-unicode | 2.4234 | 1.9419 | 1.25× | 2.1851 | 0.4690 |
| node insert-long | 3.4943 | 3.5414 | 0.99× | 3.9710 | 0.5226 |
| node fork-update-string | 0.2209 | 0.2122 | 1.04× | 0.3733 | 0.5440 |
| node cold-insert-string | 1.6932 | 1.7570 | 0.96× | 2.1100 | 0.4623 |

## Consecutive scans

The [scan control](scan.mjs) starts with a fresh shared-memory reader on each pair, alternates version order and records the four passes separately. Each median covers 21 samples after eight warm-up pairs. Each timed pass collects all 10,000 keys and, for ordered maps, their string values. Every returned element is checked outside timing. The second scan records its traversal and strings. The third and fourth reuse them.

| Runtime and operation | Version | First | Second | Third | Fourth |
|---|---|---:|---:|---:|---:|
| bun SharedOrderedMap | Before | 0.7037 | 0.6397 | 0.6649 | 0.6111 |
| bun SharedOrderedMap | Shared | 0.6633 | 0.9055 | 0.0760 | 0.0715 |
| bun SharedSortedMap | Before | 0.7225 | 0.6231 | 0.6092 | 0.6110 |
| bun SharedSortedMap | Shared | 0.6934 | 0.7713 | 0.1644 | 0.1566 |
| node SharedOrderedMap | Before | 1.2072 | 1.1216 | 1.0394 | 1.0381 |
| node SharedOrderedMap | Shared | 0.8312 | 0.9882 | 0.1990 | 0.1965 |
| node SharedSortedMap | Before | 1.2465 | 1.2112 | 1.1568 | 1.1863 |
| node SharedSortedMap | Shared | 1.0984 | 0.9710 | 0.1553 | 0.1503 |

## Paired sequence builds

The [sequence control](sequence.mjs) loads both portable builds in the same process and alternates which goes first. Each process does 20 warm-up pairs and 45 measured pairs. Three processes give 135 pairs per runtime and method, reversing module load order in the middle process. Each timed build starts with an initialized empty collection, performs 10,000 scalar updates and is checked in full afterward. The ratio is the median of individual pair ratios, which can differ from the ratio of the two medians.

| Workload | Runtime | Before | Shared | Median paired ratio |
|---|---|---:|---:|---:|
| SharedList.push | bun | 0.3938 | 0.4125 | 0.97× |
| SharedStack.push | bun | 0.2716 | 0.2790 | 0.98× |
| SharedQueue.enqueue | bun | 0.3668 | 0.4096 | 0.92× |
| SharedLinkedList.append | bun | 0.3872 | 0.3682 | 1.14× |
| SharedDoublyLinkedList.append | bun | 0.3883 | 0.3895 | 1.05× |
| SharedList.push | node | 0.6792 | 0.6980 | 1.00× |
| SharedStack.push | node | 0.5926 | 0.5973 | 1.01× |
| SharedQueue.enqueue | node | 0.6851 | 0.6858 | 1.01× |
| SharedLinkedList.append | node | 0.6947 | 0.7065 | 0.99× |
| SharedDoublyLinkedList.append | node | 0.8641 | 0.8081 | 1.04× |
