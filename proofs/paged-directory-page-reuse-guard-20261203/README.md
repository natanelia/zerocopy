# Paged directory reuse contract probe

Proof-only investigation of one assumption behind `ColumnTable.#attach(..., previous)`: a directory page may skip per-block pointer validation when the new root reuses the same page address as the previous root.

## Hypothesis

The fast path is correct only while published directory-page bytes remain immutable. The descriptor exposes a shared `WebAssembly.Memory`, whose `SharedArrayBuffer` is writable by every holder. This probe deliberately writes through that buffer after publication to determine whether the contract is enforced or only assumed.

This is **not** a security-boundary test and the direct write is not a supported table mutation. It is a contract probe: if readers are required to be read-only, that requirement needs to be explicit and preserved by every worker/application integration.

## Reproduction

The test creates 4,097 rows with three columns and 32-row blocks (129 blocks per column). It retains a reader for the initial root, then edits row 4,096 in the first column. That copies a later directory page while leaving page 0 structurally shared.

It then changes the first block address in the reused page through the exposed shared memory:

- a full attach (`reuse: false`) revalidates every block pointer and rejects the malformed root;
- the reuse path (`reuse: true`) sees the same page address and skips that page's block-pointer loop, so it accepts the root;
- the previously retained reader also observes the corrupted value because both roots reference the same writable page.

The script asserts this exact divergence and prints a small JSON finding. A passing run means the behavior was reproduced; it does not mean arbitrary writes are supported.

## Executed result

A local reproduction using the implementation fetched from exact proof head `f49c76696f7ee43e53b31968df2028d0fe5022c3` passed **1/1 test** with Node `v22.16.0`:

```text
reuseFalseRejected: true
reuseTrueAccepted: true
retainedRootObservedWrite: true
corruptedRow0X: 5.602069090616e-312
originalRow0X: 0
```

This was a local correctness probe, not a GitHub Actions run. The committed proof test is reproducible with:

```sh
node --test proofs/paged-directory-page-reuse-guard-20261203/reused-page-contract.test.mjs
```

## Decision required before promotion

There are two coherent contracts:

1. **Trusted read-only readers:** explicitly state that a published shared memory is immutable for the lifetime of every root and that readers must never write through descriptors. Keep the reuse optimization, and test all supported writer paths for copy-on-write preservation.
2. **Defensive attachment:** if readers may mutate shared memory or attachments must tolerate stale/corrupt page contents, revalidate reused page entries or add an integrity mechanism. The current same-address shortcut is insufficient for that contract.

Even full revalidation cannot restore a historical root after a caller has already modified its shared memory; it can only reject a subsequent attachment. Do not describe this as protection against malicious or arbitrary shared-memory writers.

## Scope and limits

- Reads the existing proof-only implementation; no runtime source is changed.
- Node 22.16.0 local execution only; no worker/browser or performance measurement.
- No arena/RSS claim. The purpose is a correctness/ownership contract, not a speed benchmark.
- Main is pinned to `84ad23a76ee197f45cbc7316017f28b5bbe93d6c`.
