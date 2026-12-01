# Packed schema: integrated decision (2026-12-01)

Exact proof head `b3555f35dcdbee4a3f680428fb9db1b586f3d7ba`, [run 46558657950](https://github.com/natanelia/zerocopy/actions/runs/46558657950). Recomputed medians directly from the four successful job logs; 64 fresh-process trials, 384 full retained-root digest checks, 29 contract tests. Four balanced rounds per runtime/size, optimized JSON A/A control; Node shared and Bun copy are distinct transport/runtime combinations. Raw artifacts 15445525117, 15445250381, 15445075643, 15443334661.

100k medians (JSON / unpacked hardened / packed hardened):
- Final used arena bytes: 21,216,736 / 26,880,388 / 24,227,236 (packed saves 9.87% against unpacked, still 14.19% above JSON).
- 1% mixed edit arena growth: 245,004 / 1,453,336 / 1,198,616 bytes (17.53% improvement against unpacked, still 4.89x JSON).
- Node startup 380.64 / 935.89 / 928.66 ms; sum of eight edit command latencies 140.83 / 152.38 / 151.93 ms. Bulk write 3.42 / 24.32 / 24.22 ms.
- Bun startup 330.14 / 661.22 / 661.61 ms; eight commands 516.05 / 829.37 / 763.04 ms. Bulk write 3.41 / 24.33 / 23.32 ms.
- Sampled process RSS does not consistently improve. Paired median packed/unpacked command ratios .980 Node and .926 Bun; JSON A/A ratios 1.018 and 1.037 respectively. Only four rounds; not a universal latency claim.

At 10k final arena 2,181,148 / 2,899,224 / 2,601,496 bytes; Node cold 155.62 / 249.02 / 241.51 ms, Bun 54.41 / 91.80 / 92.61 ms. Packed flags are useful component-level storage reduction, but do not solve the broad workload's cold or edit regression. Keep experimental; no production PR or default. Do not rerun this screen unchanged.

Specialist coordination: [keyed gather 46543952698](https://github.com/natanelia/zerocopy/actions/runs/46543952698) 100k six rounds each, summed query-wall median baseline 182.74 ms vs gather 194.79 and sorted 201.05 (A/A 184.02); no general gather adoption. [Worker recovery 46547902498](https://github.com/natanelia/zerocopy/actions/runs/46547902498) both copied and shared checkpoint tests passed, not a performance claim. Main remains 84ad23a76ee197f45cbc7316017f28b5bbe93d6c; #100 remains draft and the separate TypeScript migration #101 has failing CI. Do not compete on those branches.

Next: phase attribution for the dominant cold-build regression. Measure descriptor-based boundary capture, second storage validation, generation creation, staging, persistent column construction, and key index construction separately without changing the public contract. The diagnostic has an uninstrumented packed control to estimate measurement overhead and JSON control, six fresh-process rounds and full row equality. This is a targeted construction profile, not a replacement for end-to-end worker proof; if boundary capture dominates, investigate a safe single-pass owned ingress instead of disabling validation. If column persistence or index dominates, prioritize the actual primitive. No claim until output is checked.
