# Direct owned-row capture qualification — Dec 2 SGT

Supporting mutation-lane experiment, branched from serial proof head `d6ed5d6b1f030ecd2733ec236bd04b561c884530`. It isolates one source-level hypothesis after the owned-row validation result: avoid the per-field entry arrays and mapped entries array created by `Object.fromEntries(fields.map(...))` during each existing-row upsert.

The candidate uses a private `Object.create(null)` row and a simple loop over the already compiled schema fields. It retains the same `Object.keys` shape check, own data-descriptor reads, finite-number and UTF-16 checks, indexed array capture, signed-zero canonicalization, and independent array ownership. The existing owned-row WeakSet validation shortcut is held constant in both baseline and candidate. The null-prototype object never crosses the boundary; reads still materialize ordinary objects with `Object.prototype`.

This is a distinct capture representation test, not a new storage kernel, public API, wire format, borrowed-buffer path, or production change. It does not assume the source-level 130,000 temporary array constructions are actual heap allocations. The candidate may regress downstream property access; measure the full edit and query path, not only capture time.

## Qualification plan

- Pin 100k public road inputs, exact PR #100 JSON control, storage code and WASM build from the parent proof.
- Six balanced fresh-process rounds across six arms: JSON, owned-validation baseline, direct-capture candidate, owned-validation A/A, and separate instrumented baseline/candidate.
- Preserve the same two shared Node readers, sparse/mixed geometry trace, 10k same-length edits, 1k geometry, 32 changed-length, 1k metadata patch, no-op, retained roots, and full query digests.
- Compare capture, downstream lookup/planning, writer, complete command, cold time, arena used prefix, and sampled RSS. Six pairs are not a robust p95 estimate; sampled RSS is not exact peak or live bytes.
- Tests cover Object.prototype-shadowing field names, materialized object prototype, field order, accessors, malformed Unicode, sparse arrays, typed arrays, custom iterators, reentrant descriptor reads, source mutation after capture, and retained roots.

No secrets, write permissions, PR, merge, release, deployment or publication. The dedicated workflow is branch-specific and path-filtered to its own workflow file. Results pending.

## Completed qualification — Dec 2 SGT

[Bounded proof run 46812421298](https://github.com/natanelia/zerocopy/actions/runs/46812421298), exact tested head `81388c32907fe15f8835de85df7bed532836a060`, [raw artifact 15571498671](https://github.com/natanelia/zerocopy/actions/runs/46812421298/artifacts/15571498671). The artifact was downloaded and its raw JSONL independently recomputed. Node 22.23.5, Bun 1.4.2, 100k pinned 2025 TIGER/Line Los Angeles County road parts, two actual shared Node readers. Six balanced fresh-process rounds per arm; 36 complete records, all verified with 12 full-root checks each (432), and all 45 contract tests passed. The proof workflow is read-only, has no secrets, and is path-filtered to its own workflow file; this Markdown-only result update does not trigger another run.

The candidate changes only the private captured-row container from `Object.fromEntries(fields.map(...))` to a null-prototype object populated by a loop. Owned-row validation remains enabled in both arms. Paired candidate/baseline results:

| Measurement | Baseline median | Candidate median | Paired candidate/baseline | Candidate wins |
|---|---:|---:|---:|---:|
| Cold build + first reply | 894.58 ms | 898.57 ms | 0.998 | 3/6 |
| 10k geometry owner write | 144.22 ms | 146.53 ms | 1.015 | 2/6 |
| 10k geometry complete command | 236.44 ms | 234.85 ms | 0.991 | 3/6 |
| 1k geometry complete command | 22.57 ms | 22.79 ms | 1.016 | 2/6 |
| 1k metadata complete command | 5.51 ms | 5.62 ms | 1.028 | 2/6 |
| Warm 12-command sum | 286.73 ms | 285.58 ms | 0.994 | 3/6 |
| Final arena used prefix | 38.415 MiB | 38.415 MiB | 1.000 | — |
| Sampled process RSS | 419.93 MiB | 428.73 MiB | 1.021 | 0/6 |

The identical owned-row A/A control had a 0.995 paired ratio for the 10k geometry command and 0.999 for the warm command sum, with only 3/6 wins in both cases. The candidate's small median total-command differences therefore do not separate from run noise. The owner-write phase was slightly slower, arena allocation was byte-identical, and sampled RSS was 2.1% higher; sampled RSS is not exact peak or live memory.

**Decision: reject this representation as a performance optimization.** The source-level removal of temporary array expressions is not evidence of fewer heap allocations, and the full application path shows no repeatable benefit. Do not port it into the runtime or repeat this screen. Preserve the result as a negative qualification so later lanes do not reopen the same hypothesis. The existing owned-row validation result remains separate and unchanged. No production change, PR, merge, release or publication.
