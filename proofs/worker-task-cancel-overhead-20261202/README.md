# Worker cancellation allocation and latency proof — Dec 2 SGT

This is an isolated, read-only performance qualification for PR #102. It does not change production files or the PR branch.

Pinned comparison:
- Baseline runtime: \`main\` at \`84ad23a76ee197f45cbc7316017f28b5bbe93d6c\`.
- Candidate runtime: \`proof/worker-task-cancel-overhead-20261202\` at \`2112db30dedda5741d68f8cb8d1f2f0050ba79bc\`. The PR's later commits change only the browser demo/test and the deterministic Node test handshake; \`worker-tasks.ts\` is unchanged from this candidate runtime.
- Node 22.23.5 on Linux x64 was measured using actual Node worker threads. Bun 1.4.2 was installed by the workflow but not used for a benchmark. The repository-pinned Rust/WASM toolchain was used for both builds.

The benchmark uses the public \`connect\` / \`serve\` task API and real Worker threads sharing a read-only ZeroCopy state. It separates:
1. Worker connect + first correct reply.
2. Steady small-task round trips with no options, a non-aborted AbortSignal, a non-expiring timeout, and both options.
3. A synchronous scan that polls \`isCancelled\`, under the same non-aborted option variants. This includes both the per-call cancellation-buffer allocation/transport and the handler's polling cost.
4. A deterministic four-worker cancellation burst. Each worker announces its first completed iteration and blocks at an Atomics gate. The parent then aborts or lets the timeout expire before releasing the gate. This guarantees the handler is running before cancellation. It records caller rejection separately from actual handler settlement and verifies every worker's final iteration count and cancellation state.

Six rounds, two independent replicas per arm, alternating baseline/candidate order. The analyzer reports paired candidate/baseline ratios and within-arm A/A ratios. p95 is descriptive per-process nearest-rank p95; paired ratios are across 12 matched round/replica pairs. Raw JSONL is retained as a workflow artifact.

This proof does not measure browser scheduling, GPU frame time, general task workloads, or process-memory savings. A material steady-state regression, incorrect interruption, missing sample, or unstable A/A result blocks promotion. No release, deployment, Pages publication, PR merge or settings change is performed by this workflow.

## Completed Node worker overhead result — Dec 2

[Workflow 46884115555](https://github.com/natanelia/zerocopy/actions/runs/46884115555) passed its six alternating rounds and retained 24 raw records (12 paired baseline/candidate replicas). The pinned baseline is main `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`; the candidate runtime is `2112db30dedda5741d68f8cb8d1f2f0050ba79bc`. Comparing that candidate with PR #102's final tested head `65eb4d892de6cbd1ccbb1d19c94a626efcc0552c` shows only demo/browser-test and proof-harness files changed afterward; `worker-tasks.ts` is unchanged. All 24 records used Node `v22.23.5`, Linux x64. Bun 1.4.2 was installed by the workflow but **no Bun benchmark was executed**.

The deterministic four-worker burst interrupted all 96 signal calls and all 96 timeout calls on the candidate; the baseline interrupted none. Caller rejection was measured separately from actual handler settlement.

| Cancellation path | Baseline settlement median / p95 | Candidate settlement median / p95 | Paired median ratio |
|---|---:|---:|---:|
| AbortSignal | 13.50 / 15.49 ms | 0.54 / 0.78 ms | 0.040 |
| Timeout | 12.47 / 19.32 ms | 0.28 / 0.42 ms | 0.023 |

That is roughly 25× faster median handler settlement for AbortSignal and 43× for timeout in this deliberately blocked synchronous-worker test. Candidate handlers stopped after the first iteration once the flag was set; baseline handlers completed all 2,000,000 iterations before observing message cancellation. This is a real cancellation-path result, not a general workload speedup.

The important tradeoff is polling cost. This harness's scan stress case calls the cancellation check on **every iteration** of a 200,000-iteration loop:

| Non-aborted scan options | Baseline median / p95 | Candidate median / p95 | Paired median ratio |
|---|---:|---:|---:|
| None | 0.322 / 1.974 ms | 0.912 / 4.204 ms | 2.77 |
| AbortSignal | 0.321 / 1.837 ms | 1.713 / 4.755 ms | 5.33 |
| Timeout | 0.310 / 1.821 ms | 1.673 / 4.786 ms | 5.38 |
| Both | 0.316 / 1.739 ms | 1.752 / 4.694 ms | 5.40 |

Small-task ping medians were close: paired ratios were 0.991 (no options), 1.037 (signal), 1.040 (timeout), and 1.022 (both). Their p95 ratios were noisier, ranging from 0.895 to 1.130. Cold connect-plus-first-reply medians were within about 2.5% across arms.

**Do not interpret the per-iteration scan ratio as the application's expected cost.** The actual columnar scanner polls once per bounded 256-row block, not once per row. The existing four-engine columnar proof confirms that the public API can interrupt at this block boundary, but its drain/poll/cancel arms all use the candidate runtime and therefore do not compare that polling cost with main. A pinned main-versus-candidate 256-row block scan is still needed before promotion. A proof-harness extension for 256/1024-row block polling was attempted at commit `5671bad8`, but [CI 46907049297](https://github.com/natanelia/zerocopy/actions/runs/46907049297) failed at JavaScript parsing (`SyntaxError: Unexpected string`) before producing measurements. That extension was reverted; no runtime file changed. A pinned main-versus-candidate block-poll comparison remains pending.

The workflow installs Bun but only runs `node` for the 24 records, so this run supplies no Bun evidence. It also records no process-memory measurements. Raw evidence and paired summary: [artifact 15603272782](https://github.com/natanelia/zerocopy/actions/runs/46884115555/artifacts/15603272782). PR #102 should remain draft until the 256-row main-vs-candidate cost is measured and the remaining review finding is addressed.



## Repeat run and noise check

A second six-round run, [46908237869](https://github.com/natanelia/zerocopy/actions/runs/46908237869), used the same pinned runtime commits and unchanged benchmark source; only this README differed from the first run. It reproduced the cancellation result (AbortSignal 15.62 → 0.56 ms median settlement; timeout 15.84 → 0.28 ms) and the per-iteration scan cost (2.96× with no options; 6.32–6.68× with signal/timeout). Small-task ping medians varied by 9–12% in this run, and the candidate no-options ping A/A median ratio reached 1.442, so ping overhead is inconclusive and should not be used as a promotion claim. Raw repeat artifact: [15619204087](https://github.com/natanelia/zerocopy/actions/runs/46908237869/artifacts/15619204087).
