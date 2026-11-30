# Worker lane — overlapping requests and lifecycle, Nov 30

## Evidence and scope

Main inspected at `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`; proof at `13d0daec1ad3f124107ab2e970abf4df3e143597`. Query and mutation handoffs own batched metadata and sparse vertex moves respectively; this is an independent integration gap, not a kernel experiment.

Both Chromium and Firefox jobs in [bounded block validation 46442779083](https://github.com/natanelia/zerocopy/actions/runs/46442779083) passed, and I read the full raw job logs and verified the artifact metadata (15391686179/15390559674). The [query handoff](./QUERY-LANE-20261130.md) already records the paired timings and return-viewport caveat; no duplicate run. Each measured step awaits all eight reader replies before the next step; late replay is also sequential. The two negative tests exercise an out-of-order publication and a stale no-wire request, followed by correct sequential replay. These are valuable but not evidence for concurrent requests to one reader, cancellation, or out-of-order completion.

At exact proof head `c344802941b696f3e064e0a4f2f14502df412801`, [worker handler](https://github.com/natanelia/zerocopy/blob/c344802941b696f3e064e0a4f2f14502df412801/proofs/persistent-columnar-table-20261127/grid-scale-worker.mjs#L8-L82) checks sequence before awaiting attach, then commits request at the end. The [parent ask](https://github.com/natanelia/zerocopy/blob/c344802941b696f3e064e0a4f2f14502df412801/proofs/persistent-columnar-table-20261127/road-grid-scale-browser.mjs#L74-L83) installs a message listener per call, with no correlation ID. Timeout removes listeners but does not cancel remote work.

## Deterministic source-level counterexamples (executed)

Executed the exact checked-in handler with imports substituted by deterministic dependency stubs in a JavaScript runtime, not a real browser or actual WASM. Used a controlled unresolved attach promise, and the exact extracted parent ask with a fake event target. No runtime algorithm changes.

1. Send valid initial publication step 0/revision 0; hold attach pending. Send step 1/revision 0 without wire. Observed `request sequence` error followed by step 0 success on release. Thus ordinary overlapping requests are not supported by this harness.
2. Send two distinct payloads both claiming step 0/revision 0 while first attach is pending. Resolve the second attach then the first. Both were accepted: replies `[0,0,"duplicate"], [0,0,"first"]`; subsequent no-wire step 1 read `"first"`. This is a controlled duplicate-publication race, not a demonstrated production vulnerability.
3. Invoke parent ask twice on one fake worker, deliver only the first reply. Both promises resolved with step 0; both listeners removed. This proves the dispatcher cannot correlate overlapping replies. A late response after timeout could likewise satisfy a new ask; that timeout case is a source-level inference, not separately executed.

Minimal reproduction (Node 22, run from a checkout of the exact proof SHA; the stubs intentionally do not model actual storage):

```js
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const p='proofs/persistent-columnar-table-20261127/';
const code=readFileSync(p+'grid-scale-worker.mjs','utf8').replace(/^import .*;\n/gm,'');
const replies=[], pending=[];
const self={postMessage:x=>replies.push(x)};
const attach=(_,wire)=>new Promise(resolve=>pending.push(()=>resolve(wire)));
new Function('self','attach','get','scan','scanMixedBlocks','size','pointMetadata',
  'spatialRows','ViewportIndex','SharedBaseViewportIndex','digest','mixedMatches',
  'validateMixed','spatialFields','hydrateSpatialSeed','performance',code)(
  self,attach,(_,s)=>s.id,()=>[],()=>[],()=>1,(_,s)=>s.id,()=>[],
  class {},class {},()=>null,()=>true,()=>true,[],()=>{},{now:()=>0});
const msg=(step,revision,wire)=>({mode:'schema',step,revision,wire,ids:['x'],
  geometryId:'x',indexed:false});
const a=self.onmessage({data:msg(0,0,{id:'first'})});
const b=self.onmessage({data:msg(0,0,{id:'duplicate'})});
pending[1](); await b; pending[0](); await a;
await self.onmessage({data:msg(1,0,undefined)});
assert.deepEqual(replies.map(r=>[r.step,r.revision,r.selected]),
  [[0,0,'duplicate'],[0,0,'first'],[1,0,'first']]);

const src=readFileSync(p+'road-grid-scale-browser.mjs','utf8')
  .split('\n').slice(73,84).join('\n');
const handlers=new Map();
const worker={
  addEventListener(k,h){if(!handlers.has(k))handlers.set(k,new Set());handlers.get(k).add(h)},
  removeEventListener(k,h){handlers.get(k).delete(h)},postMessage(){}
};
const ask=new Function('performance','setTimeout','clearTimeout',src+'\nreturn ask;')(
  {now:()=>0},()=>1,()=>{});
const x=ask(worker,{step:0}),y=ask(worker,{step:1});
for(const h of [...handlers.get('message')])h({data:{step:0,revision:0,serviceMs:0}});
assert.deepEqual((await Promise.all([x,y])).map(r=>r.answer.step),[0,0]);
```

## Handoff / next bounded qualification

Do not invalidate existing sequential benchmark results or add speculative complexity to storage. Keep the current harness explicitly sequential; a one-in-flight invariant and terminal timeout/disconnect is enough for that harness. For a new interactive proof, separate publication from query identity: serialize publication installation (and validate before committing state), attach an opaque request ID to every success/error response, capture the exact immutable root and matching index/revision for each query, and accept a result only if its job ID, generation and revision still match the consumer's desired job. Cancellation must settle the caller, remove its pending entry, and ignore late replies. A synchronous query cannot be interrupted merely by sending a cancel message; distinguish cancellation of consumption from actual CPU reclamation. Do not silently coalesce confirmed deltas unless a self-contained checkpoint covers the gap. Retain old roots only as long as required, then release.

Use a separate browser proof/test and workflow path if needed, not the existing block-scan workflow. Test a real 100k-road fixture, four/eight actual readers, overlapping wide and narrow jobs, delayed attachment and out-of-order replies, duplicate publications, timeout then new query, worker disconnect/reconnect, and old-root retention/release. Compare same-policy FIFO control versus latest-wins consumption under a burst of actual viewport queries. Verify final visible tuples against independent oracle, every applied result's revision, every cancelled/rejected promise, no leaked pending requests, and final snapshot. Report first useful result after newest request, time to settle, p95, stale work and sampled process-tree PSS; distinguish CPU cancellation and stale-result suppression. No fixed timing-based correctness assertions; use deterministic barriers for failure cases. No performance claim from the source-level reproduction.

## PR / CI handoff

#99 exact head `768d9f059648a83e54fe9851a9f962fb17d45baa` CI/Docs succeeded (45941945962/45941945916); remains experimental, including physical GPU and latency gates. #100 exact head `172839f20b24392d96ba21723fd300efa2e5ee8b` CI/Docs green (45965538073/45965538048), Bun evidence and automated review recorded in its [latest substantive comment](https://github.com/natanelia/zerocopy/pull/100#issuecomment-7215920958); remains draft with publication gate separate from routine merge authorization. #101 TypeScript tooling draft has latest Docs failure [46453844513](https://github.com/natanelia/zerocopy/actions/runs/46453844513) and queued CI [46453844343](https://github.com/natanelia/zerocopy/actions/runs/46453844343) at inspected head `4284c841dddfead519f5dec3f9bf20365b5c9151`; leave that to its owner. No change to production or workflow, no duplicate CI, PR, merge, release or publication. Existing proof workflow push filter targets its YAML only.


## Single-flight latest viewport proof — Dec 1 SGT

Isolated branch [proof/viewport-queue-20261201](https://github.com/natanelia/zerocopy/tree/proof/viewport-queue-20261201) at `f101416dde6afa758cfbf240b14a05a3c88a4344`, pinned to result-wire proof `1747689349cc3d176948fd69b0c42acd842bc83f`. No changes to shared storage, reader kernel, existing benchmark, production code or workflow. The adapter serializes publication and query requests through the existing sequential protocol (one in flight, step assigned at dispatch); validates returned step/revision; never skips a publication; supersedes obsolete pure viewport requests, including those queued ahead of a newer publication. It immediately settles superseded consumer promises, but drains the in-flight remote work before dispatching the next request. Timeout/transport failure is terminal: remove listeners, settle all pending promises, terminate and require a fresh worker with replay/checkpoint. Messages must be immutable after submission; use one queue per worker and only apply `applied` results for the current application generation (publication replies are not viewport results). The queue alone is not a complete multi-reader UI coordinator; verify all reader results against the current desired generation at the aggregation boundary. No actual CPU cancellation claimed.

Executed the exact implementation and test functions in an isolated JavaScript runtime with deterministic fake transport/timers: 41 assertions passed (publication barrier order and duplicate rejection, FIFO control, active and queued supersession, stale revision and side-effect rejection, mismatched reply, disconnect, timeout, late reply and cleanup). Reproduce in a checkout with `node proofs/persistent-columnar-table-20261127/viewport-queue.test.mjs`. Local checkout unavailable (DNS resolution for GitHub failed), so repository Node/Bun/build/lint and browser suite have not been run for this candidate. No performance claim or production readiness. Do not merge this proof-only branch. Next step: separate bounded actual-browser FIFO/latest comparison using the pinned real fixture and existing grid worker; integrate the existing result-wire decoder before resolving results, check exact tuples and all-reader aggregation generation, use deterministic barriers, count dispatched vs superseded vs completed-stale work, report newest-request latency, total settlement and sampled memory. Compare identical submission trace and publication semantics, no renderer or GPU inference. Avoid changing the serial benchmark or triggering its workflow.

Consumed existing [result-wire run 46457857919](https://github.com/natanelia/zerocopy/actions/runs/46457857919) job logs (141985646228/141985646754) and artifact metadata (15398630299/15395224814), not a new run. 16 measured trials per engine, all verified. Median first/repeated full query baseline → numeric transfer/reconstruction: Chromium 459.58 → 455.76 / 316.31 → 350.71 ms; Firefox 249.08 → 179.82 / 235.37 → 167.56 ms. Median 88-command sum 1402.16 → 1408.41 and 816.59 → 680.54 ms; sampled peak active edit PSS 556.47 → 588.65 and 867.14 → 882.87 MiB. These are medians, not paired ratios, and the A/A controls are retained in the original run. Transport improvement is browser-dependent; no universal default and no duplicate transport experiment. #101 exact inspected head `5e19feaa9b596f86e7e46351fbdacfa90a519387` Docs passed, [CI failed](https://github.com/natanelia/zerocopy/actions/runs/46454583542); tooling owner handles this separately. #99/#100 heads and holds unchanged. No competing PR, duplicate CI, deployment or merge.


## Actual-browser scheduler qualification — Dec 1 SGT
Main still `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`; #99/#100 exact heads and holds unchanged, #101 latest exact-head CI failure remains its tooling owner's responsibility. The completed [matched architecture gate](https://github.com/natanelia/zerocopy/actions/runs/46468569094) and query-lane handoff show broad query/storage gains but viewport p95 regressions; avoid repeating that comparison. No prior workflow run on the queue branch was present before this change.

New isolated [browser harness](https://github.com/natanelia/zerocopy/blob/5e794c832aec63e4570798c9979b3737731bb117/proofs/persistent-columnar-table-20261127/viewport-queue-browser.mjs) uses the existing real 100k road fixture, actual columnar WASM owner, existing shared grid and reader worker. Same-code FIFO vs latest policy, four balanced fresh-browser measured pairs after warmup, Chromium/Firefox with four/eight workers. Three nine-request bursts at requested 8 ms cadence (actual timing may vary), beginning with a broad block scan and including one real edit/publication per burst. Checks every remotely executed visible tuple against independent JSON rows at its exact revision (including suppressed answers), newest result across all readers, all promise outcomes, no pending queues, all four retained roots per worker and final index. Captures newest-request-to-all-reader-answer, burst settlement, remote query/service counts, per-request round trips and sampled whole-trial process-tree PSS. This is a simulated interaction trace, not production usage or GPU/frame evidence. Diagnostic output is retained until each burst is checked, and oracle data remains alive; whole-trial PSS includes setup/verification and cannot establish production memory savings. No remote CPU cancellation or interruption is claimed.

Exact proof workflow head `6d567b89b2b3f5999736d2ab85d6ab0cc7a5acb5`, [run 46477752721](https://github.com/natanelia/zerocopy/actions/runs/46477752721) recorded queued; consume exact-head raw results on next iteration, do not re-trigger while pending. Workflow is bounded to 25 minutes per public Ubuntu runner, read-only contents/actions permissions, no deployment, separate branch/path trigger, reuses SHA-verified existing fixture artifact. Inspected CI, docs and npm workflow triggers; they do not match this proof push. Browser harness parsed as JavaScript before commit; local clone still blocked by DNS, no actual browser, build, or full repository tests performed on this head in this run. Do not claim a speedup or readiness before completed paired evidence. No production code change or PR; no merge, publication or manual release.


## Completed viewport queue screen — Dec 1 SGT

[Run 46477752721](https://github.com/natanelia/zerocopy/actions/runs/46477752721) succeeded on all four actual-browser jobs at exact artifact workflow head `6d567b89b2b3f5999736d2ab85d6ab0cc7a5acb5`. Source and workflow inspected; parsed all 40 raw per-trial JSON log lines, excluding eight warmups. Four alternating fresh-browser pairs per engine/worker count, 3 bursts per trial, 12 measured bursts per policy/cohort. All 32 measured trials passed the real visible-tuple oracle for every executed query (3,877 total), publication ordering and newest revision, promise settlement, empty queues, and 768 retained-root checks (four per reader). 41 deterministic transport assertions also passed on each job. Artifact metadata confirms exact head: [Chromium 4](https://github.com/natanelia/zerocopy/actions/runs/46477752721/artifacts/15405782882), [Chromium 8](https://github.com/natanelia/zerocopy/actions/runs/46477752721/artifacts/15406118581), [Firefox 4](https://github.com/natanelia/zerocopy/actions/runs/46477752721/artifacts/15406662056), [Firefox 8](https://github.com/natanelia/zerocopy/actions/runs/46477752721/artifacts/15406217749). Full artifact ZIP contents not independently downloaded/reparsed; these aggregates are recomputed from job logs, with raw artifacts available for follow-up.

| Browser/readers | Remote queries FIFO → latest | Newest median ms FIFO → latest | Newest p95 ms FIFO → latest | Median paired newest ratio (latest/FIFO) | Median settle ms FIFO → latest | Median sampled peak PSS MiB FIFO → latest |
|---|---:|---:|---:|---:|---:|---:|
| Chromium 4 | 432 → 271 | 93.52 → 86.90 | 143.89 → 146.89 | .913 | 166.24 → 160.84 | 974.65 → 981.90 |
| Chromium 8 | 864 → 272 | 287.29 → 283.63 | 358.60 → 348.43 | .988 | 368.58 → 363.57 | 1052.09 → 1070.12 |
| Firefox 4 | 432 → 276 | 241.71 → 242.83 | 293.14 → 303.80 | 1.028 | 327.03 → 327.29 | 1068.33 → 1069.14 |
| Firefox 8 | 864 → 466 | 214.44 → 230.62 | 273.10 → 259.02 | 1.068 | 309.38 → 314.95 | 1162.28 → 1179.78 |

Median pools the 12 measured burst values per policy; p95 is nearest-rank (maximum with only 12 observations), not a robust tail estimate. Paired ratio is median of four within-round ratios of the respective three-burst medians. PSS is median of four per-trial sampled peaks, includes oracle and setup, not exact peak or arena bytes. Cold initial publication medians (same order) 504.60→501.39, 683.15→680.63, 720.10→749.40, 599.41→594.22 ms. Raw per-pair newest ratios: Chromium4 [1.381,.741,.947,.878], Chromium8 [.932,.988,.999,.988], Firefox4 [.977,.926,1.078,1.122], Firefox8 [1.075,.844,1.331,1.061]. No statistically robust universal latency or memory gain. The number of remote queries fell 2592→1285 overall (50.4% fewer), not measured CPU time or cancelled in-flight work; each cohort dropped 36.1–68.5%. Firefox8 median newest latency worsened despite fewer calls; do not present this as fixing the architecture gate viewport regression.

**Decision:** keep the queue as integration correctness/backpressure evidence and optional application policy, not a production performance win. The actual proof still drains an active synchronous wide scan before sending the queued publication/newest viewport. The 8 ms setTimeout trace is requested cadence, not fixed actual arrivals; browser main-thread scheduling and publication work may delay submissions. This benchmark is not frame/GPU evidence, and lacks real-worker injected transport failures and independent A/A noise control. Next distinct investigation, only if not already owned: use existing per-query round-trip and service-time artifacts to attribute the critical path; then consider bounded cooperative scan chunks with a revision/generation guard at chunk boundaries, without changing snapshot or index semantics. Avoid immediately repeating this screen or introducing cancellation that loses a confirmed edit. Actual task-level failure/reconnect and WebKit compatibility remain open.

Live main remains `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`. #99 exact-head CI/Docs green 45941945962/45941945916; #100 exact-head CI/Docs green 45965538073/45965538048, holds unchanged. #101 exact-head CI 46454583542 failed; Docs 46454583383 passed; tooling owner. Mutation lane's [input lifetime gate 46485302642](https://github.com/natanelia/zerocopy/actions/runs/46485302642) Chromium completed, Firefox still running when inspected; do not duplicate. Only this worker handoff is updated; no runtime code, CI trigger, production PR, merge or publication.
