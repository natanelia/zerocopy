# Owner-inclusive process-tree PSS sampler qualification — 4 December 2026

**Proof only.** This isolates a measurement bug found in the persistent-columnar browser proof. The existing sampler initializes its traversal's `seen` set with the Node owner PID, but only appends descendants to the list whose PSS is summed. The reported value therefore excludes the harness/owner process despite being labelled process-tree PSS.

## Contract

- Include the root/owner PID and all reachable descendants exactly once.
- Exclude the short-lived `ps` sampler process.
- Treat a missing root or any inaccessible/exited process as an incomplete sample; never substitute zero.
- Report sampled PSS, not exact peak RSS or a stable memory high-water mark.
- Keep the original shared proof helper untouched because it is consumed by multiple active proof lanes.

## Validation

Workflow: [Owner-inclusive process-tree PSS sampler proof](https://github.com/natanelia/zerocopy/actions/workflows/owner-inclusive-pss-proof.yml)

The test suite covers owner + descendant aggregation, exclusion of the sampler command, cycle/duplicate protection, missing-owner behavior, inaccessible-process behavior, and a live Linux `/proc/<pid>/smaps_rollup` sample of the current Node owner.

The workflow is pinned to main `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`, has read-only `contents` and `actions` permissions, no secrets, and rejects changed paths outside this proof folder and its workflow.

## Limitations / next integration

This run qualifies the sampler contract only. It does **not** re-run the four-browser 100k-road workload and therefore does not yet produce corrected whole-process-tree application PSS comparisons. The next integration must use this helper in a separate copy of the browser harness (not modify the shared `process-memory.mjs`), repeat Chromium/Firefox × four/eight readers with the same paired workload, and report sampled process-tree PSS with incomplete sample counts. Do not compare these future results directly with the old descendant-only PSS values as if the metrics were identical.
