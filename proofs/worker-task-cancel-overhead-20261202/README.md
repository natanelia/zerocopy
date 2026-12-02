# Worker cancellation allocation and latency proof — Dec 2 SGT

This is an isolated, read-only performance qualification for PR #102. It does not change production files or the PR branch.

Pinned comparison:
- Baseline runtime: \`main\` at \`84ad23a76ee197f45cbc7316017f28b5bbe93d6c\`.
- Candidate runtime: \`proof/worker-task-cancel-overhead-20261202\` at \`2112db30dedda5741d68f8cb8d1f2f0050ba79bc\`. The PR's later commits change only the browser demo/test and the deterministic Node test handshake; \`worker-tasks.ts\` is unchanged from this candidate runtime.
- Node 22, Bun 1.4.2, repository Rust/WASM toolchain and browser-independent actual Node worker threads.

The benchmark uses the public \`connect\` / \`serve\` task API and real Worker threads sharing a read-only ZeroCopy state. It separates:
1. Worker connect + first correct reply.
2. Steady small-task round trips with no options, a non-aborted AbortSignal, a non-expiring timeout, and both options.
3. A synchronous scan that polls \`isCancelled\`, under the same non-aborted option variants. This includes both the per-call cancellation-buffer allocation/transport and the handler's polling cost.
4. A deterministic four-worker cancellation burst. Each worker announces its first completed iteration and blocks at an Atomics gate. The parent then aborts or lets the timeout expire before releasing the gate. This guarantees the handler is running before cancellation. It records caller rejection separately from actual handler settlement and verifies every worker's final iteration count and cancellation state.

Six rounds, two independent replicas per arm, alternating baseline/candidate order. The analyzer reports paired candidate/baseline ratios and within-arm A/A ratios. p95 is descriptive per-process nearest-rank p95; paired ratios are across 12 matched round/replica pairs. Raw JSONL is retained as a workflow artifact.

This proof does not measure browser scheduling, GPU frame time, general task workloads, or process-memory savings. A material steady-state regression, incorrect interruption, missing sample, or unstable A/A result blocks promotion. No release, deployment, Pages publication, PR merge or settings change is performed by this workflow.
