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
