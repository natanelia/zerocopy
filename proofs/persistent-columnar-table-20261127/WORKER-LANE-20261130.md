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


## Actual columnar cancellation browser gate — Dec 1 SGT

Pinned parent `cf12ee79e5bfa2f74b0b11768111e7d01f03bfdf` (prior queue and standalone worker protocol). Isolated successor branch `proof/viewport-atomic-browser-20261201`, not the serial columnar proof or production main. Main inspected at `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`; #99/#100 current exact-head CI and Docs success rechecked, separate holds remain. Existing bounded block and latest-wins browser evidence already consumed; no duplicate qualification. The serial result-wire and storage lifetime experiments are unchanged.

Candidate modifies only proof-local queue, worker and block scanner, and uses a separate viewport-atomic-browser harness. Cancellation checks a request-local shared 32-bit flag before each existing block and after scanning/before returning. Only superseded pure broad queries can be cancelled. Parent settles superseded consumers, then waits for a matching cancelled acknowledgement before the next publication; no partial rows returned, no skipped publication, no reuse of flags. Poll-only control uses identical flag allocation, shared transport and block instrumentation but never sets the flag. Cancellation may race result delivery and does not preempt a single long geometry or sort. Narrow queries and confirmed edit installation are unchanged.

Screen: Chromium/Firefox, eight readers (highest contention; four-reader follow-up only if useful), same 100k-road fixture and same requested burst cadence as prior queue proof. Four balanced rounds, four arms: latest drain, latest drain A/A, poll-only, cancel. Checks all completed visible tuples against independent JSON, all promise outcomes, newest revision across all readers, no pending requests, every retained root and final index; cancelled replies must have matching identity and flag, no partial data, finite cancel-to-receipt timing; at least one measured cancellation must occur. Report newest useful answer, settlement, completed/aborted queries, blocks visited, receipt latency and sampled PSS. The block counts are diagnostic, not time saved; sampled PSS includes oracle and setup; requested cadence is not fixed actual arrival time. The polling control includes counter instrumentation, so its overhead is not pure Atomics.load cost. Four pairs and 12 bursts per arm are exploratory, not definitive p95 evidence.

New deterministic queue tests cover flag set once, no publication flag, acknowledgement barrier, next revision and rejection of impossible poll-control cancellation. Prior real Node worker protocol and queue tests included in the planned job. Local checkout remains blocked by DNS (git ls-remote failed). Code source transformations checked for exact single matches; no runtime, syntax, full suite or browser result claimed on the new head yet. Bounded proof workflow uses the prior exact fixture hashes and existing build steps, read-only contents/actions permissions, no credentials persisted, separate branch and YAML-only trigger; no publish/deploy. Do not rerun while pending. No production PR or merge. Consume actual results before deciding any integration.


## SharedWorker copied-arena qualification — Dec 2 SGT

Pinned proof branch `proof/columnar-sharedworker-copy-20261202`, final tested head `7a071d81c7bf7342c9c70e510b687be18e400109`. Final browser run: [46847803096](https://github.com/natanelia/zerocopy/actions/runs/46847803096). The earlier capability diagnostic is [46847384122](https://github.com/natanelia/zerocopy/actions/runs/46847384122).

**Result: current SharedWorker copy attachment is blocked in both Chromium and Firefox.** The page passed its cross-origin-isolation and SharedArrayBuffer checks. Inside the SharedWorker, both browsers reported `crossOriginIsolated=false` and `SharedArrayBuffer=false`. Removing that overly strict probe guard and exercising the real `connectSharedSession` path then failed in both browsers with `SharedArrayBuffer is not defined` while the reader attempted to attach the copied snapshot to the shared-WASM arena. No query, publication, latency or memory result was produced.

This distinguishes transport from storage: `copy:true` and `transferCopies:true` change how the owner sends arena bytes, but the receiving reader still constructs shared WebAssembly memory. Copying the bytes does not make the current engine usable in a SharedWorker that cannot create that memory. It also does not make the library a fallback for a non-isolated page; the page itself must still create the shared-WASM owner arena.

The harness was corrected before the final run: page-evaluated dependencies are self-contained, round-trip time is measured at the sender, small-reader samples are reported as maxima rather than mislabeled p95, and each SharedWorker port now retains its own revision map. The workflow verifies the pinned 100k TIGER/Line fixture, builds WASM/browser bundles, runs syntax checks and 34 schema/geometry/snapshot tests (34/34 passed in each browser job). The first two workflow attempts stopped before the browser proof (shallow-checkout parent lookup and missing page-evaluation closure variables); they are harness failures, not product results. The final run reached the actual browser attach and is the compatibility result to use.

Topology note: the harness creates **one SharedWorker instance with 4 or 8 MessagePort reader connections**, not 4 or 8 independent worker instances. The attach failure occurs before the reader workload starts, so it does not qualify multi-port query performance.

**Actionable handoff to the serial maintainer:** reconcile the SharedWorker copy example in `docs/workers.md` and the SharedWorker claim in merged #98 with this browser evidence. Either explicitly mark the current SharedWorker path unsupported with a clear capability error, or investigate a copy-only reader mode backed by non-shared WASM memory. Do not treat transferable ArrayBuffers as a fix for the receiving engine's shared-memory requirement. A support claim needs a real Chromium/Firefox attach-and-query proof before it is relied on.

No production runtime source, public API, main, PR, release or deployment was changed. This is proof-only evidence; no performance gain is claimed.
