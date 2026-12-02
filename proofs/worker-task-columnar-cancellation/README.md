# Columnar block-scan cooperative cancellation proof

Proof-only branch based on PR #102 exact head 097b56e8b756cc5681b052d4e8a806a463a56dd6. It does not modify the production PR or change public runtime code.

## Question

Does the new TaskContext.isCancelled() flag stop superseded synchronous work in a real columnar reader, rather than only in a synthetic loop? The proof uses six shared numeric columns and a geometry range column, with one 100,000-row owner and four or eight actual DedicatedWorkers.

## Arms

- drain: signal-only polling. The caller aborts, but a synchronous worker cannot process the cancel message until the scan finishes.
- drain-aa: duplicate drain arm for run-to-run noise.
- poll: checks isCancelled() every 256 rows without aborting, to expose polling overhead.
- cancel: checks isCancelled() every 256 rows and aborts the obsolete scan after all workers report that it started.

Each burst queues a newer viewport at a new shared-state revision while the obsolete scan is still running. The final viewport is narrow enough to return a smaller result but still scans the columnar working set. The worker checks the exact revision and generation on both old and new requests.

## Verification and measurements

Chromium and Firefox; four and eight actual DedicatedWorkers; six measured rounds per arm plus a two-burst warmup; 12 obsolete/new bursts per measured round. Arm order rotates. Every final result is compared element-by-element against an independent page-side oracle. Completed obsolete control outputs are also checked in full; cancelled obsolete calls must reject, settle, return no partial IDs, and show fewer visited rows. All workers must return the newest revision/generation and no task may remain unsettled.

The raw report keeps worker setup, start-to-first-useful reply, all-reader reply, physical settlement, cancel-to-settlement, worker service time, and rows visited separate. p95 is descriptive over the measured burst samples, not a population guarantee. No GPU, rendering, exact peak memory, or production customer-trace claim is made.

## Workflow safety

The dedicated workflow is triggered only by pushes to this proof branch and is read-only (contents: read, actions: read). It builds the exact branch source, runs the repository unit and worker-task checks, then runs the browser matrix. It has no secrets, write token, Pages preview, publish, deployment, release, or package upload.

## Acceptance

A useful result requires all four matrix jobs to pass exact output/revision checks, a clear cancel-versus-drain reduction in obsolete rows and settlement, stable drain A/A controls, and no material poll-only or newest-query regression. If A/A variation is comparable to the candidate difference, or any final result is stale/partial, do not claim a performance gain or merge the API based on this proof alone.

Results pending.
