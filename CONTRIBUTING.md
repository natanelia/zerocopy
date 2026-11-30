# Contributing

Use Bun 1.4.2, Node.js 22.18 or newer, and the Rust toolchain pinned in `rust-toolchain.toml`. Direct development dependencies, including the Binaryen WASM build tool, are pinned in `package.json`. Applications using the published package do not need Rust.

## Continuous integration

Normal pull requests use two build jobs: one for the library and one for the website. Each job installs dependencies and builds its inputs once. The website's short publication job runs only after its checks pass.

| Workflow | When it runs | Responsibility |
| --- | --- | --- |
| [CI](.github/workflows/ci.yml) | Pull requests and pushes to `main` | Full unit and Chromium suites, types, compiled worker and optional-import regressions, documentation examples, package consumption, and evidence preservation |
| [Documentation website](.github/workflows/docs-website.yml) | Pull requests, pushes to `main`, or manual runs | Static checks for supported hosting paths, focused isolation/worker checks for alternate paths, and the full browser suite once against the actual publication target |
| [Diagnostics](.github/workflows/diagnostics.yml) | Manual selection | A selected compatibility or performance investigation on one runner, with optional browser checks |
| [Publish npm package](.github/workflows/npm-publish.yml) | Version tags or a manual release from `main` | Existing release validation and trusted npm publication |

Use Diagnostics when changing kernels, transport behavior, or hot paths that need an explicit performance or platform comparison. Select the relevant suite and platform; ARM and alternate Node versions do not launch additional jobs on every pull request. Benchmark baseline/candidate pairs run sequentially on the same runner. A diagnostic measurement is not evidence for a different source revision, platform, or workload.

Diagnostics offers compatibility, JSON reads, UTF-8 writes, numeric kernels, geometry, spatial kernels, and retained memory. Choose Node 22 or 24 and x64 or ARM64; browser checks are optional on x64. JSON and UTF-8 comparisons accept a baseline branch, tag, or commit. Each revision uses its own dependencies, so the retained manifests must be checked before attributing a difference solely to source changes. Results, partial output, runtime versions, source commits, and manifests are retained together. Kernel suites keep their existing performance thresholds.

Earlier experiment-specific workflows are available in [Git history](https://github.com/natanelia/zerocopy/tree/6ee24d20e6be91e1d757995770654a249b489d0f/.github/workflows). Their scripts and recorded evidence remain in `proofs/`; reproduce those historical experiments from their documented revisions. Do not add another always-running workflow for a one-off benchmark. Add distinct correctness coverage to the shared CI checks and keep costly measurements in Diagnostics.

## Set up and test

Install Rust through rustup, then run these commands from the checkout. The compiler and WASM target are build dependencies only.

```sh
rustup toolchain install 1.100.0 --profile minimal --target wasm32-unknown-unknown
bun install
bun run build:wasm
node --experimental-strip-types --test scripts/rust-wasm.node.ts
bun run build:browser
bun run build:types
bun run typecheck
bun run typecheck:redux
bun run typecheck:values
bun run typecheck:tools
bun run lint
bun run test
node --experimental-strip-types --test scripts/check-docs.node.ts
node --experimental-strip-types scripts/check-docs.ts
node --experimental-strip-types scripts/check-doc-examples.ts
node proofs/node-worker.mjs
node proofs/redux-node.mjs
node proofs/typed-json-worker.mjs
```

Use `bun run test`, not Bun's separate built-in test runner. The package script runs Vitest. `bun run test:watch` starts watch mode.

For the browser checks:

```sh
bunx playwright install --with-deps chromium
bun run test:browser
node --experimental-strip-types scripts/check-doc-browser.ts
```

For the local browser demo:

```sh
bun run demo
```

The server prints its address and supplies cross-origin isolation headers. Browser workers need those headers for shared memory.

## Where changes belong

Collection wrappers and their unit tests are at the repository root. Shared allocation and value handling belong in `arena.ts`; persistent WASM operations belong in `rust/src/maps.rs` and `rust/src/collections.rs`. Byte readers, selective JSON access, numeric reductions, and geometry kernels have separate modules under `rust/src/`. Keep Redux and TanStack integration behind their existing entry points.

The Rust crate uses `no_std`, has no Cargo dependencies, and exports scalar arguments and results over the existing arena layout. Build release artifacts through `bun run build:wasm`: its Binaryen pass promotes compiler state placeholders into instance-local WASM globals and audits the generated modules. A raw `cargo build` output is an intermediate artifact, not a distributable kernel. See [the engine contract](docs/architecture.md#rust-wasm-engine) before changing memory access or exported functions.

Use `demo/` for browser integration tests, `proofs/` for benchmark drivers and measurements, `scripts/` for build and documentation checks, and `docs/` for user guides. See the [source map](docs/architecture.md#source-map) before changing module boundaries.

Do not move runtime files only to make the directory tree look different. Build entry points, package exports, source digests, and worker bundles depend on that structure. Keep structural changes separate from documentation edits or measured engine changes.

## Collection changes

Test the old snapshot as well as the new one. Include forks, nested values, empty inputs, memory growth, and read-only attachments where relevant. Allocation scratch and private construction can change; published reachable nodes must not.

A transport or binary-layout change needs a format-version decision and a producer/reader migration note. Do not use raw pointer tests as a substitute for an actual worker test. Keep ordinary iteration state local to the reader.

## Documentation changes

Lead with what a reader needs to do. Use complete imports, name the file in a worker example, and show the value returned by an immutable update. Explain a limit beside the feature that has that limit.

Keep one source of truth for each topic. Put setup and navigation in the README, detailed contracts in guides, and historical methods in benchmark reports. Do not add delivery notes, generated progress reports, repeated feature claims, or test-count badges to user documentation.

`node --experimental-strip-types scripts/check-docs.ts` checks local Markdown links, heading targets, and the main benchmark table structure. It does not check external websites. `node --experimental-strip-types scripts/check-docs.ts --base <commit> --preserve` also rejects changed numerical README rows and modified, deleted, renamed or type-changed recorded evidence files. New recordings must use new paths and retain their own method and source identity. Pull-request CI uses this strict mode. Omit `--preserve` only for a report without enforcement; strict mode requires a base commit.

`node --experimental-strip-types scripts/check-doc-examples.ts` extracts marked examples directly from Markdown. It type-checks the TypeScript examples against the built package, executes the collection examples, and runs the documented Node worker pair. Update the example and its expected result together. The check does not execute arbitrary shell fences or browser examples in Node.

`node --experimental-strip-types scripts/check-doc-browser.ts` runs the README and worker-guide examples in Chromium. It checks the expected worker reply with isolation headers. Without those headers, it checks the documented error, no worker creation, and no library request. Both example checks use the shared extractor in `scripts/doc-examples.ts`.

## Benchmark changes

Keep the README comparison between Shared, Immutable.js, and native collections. Include slower cases. State the date, runtime, hardware, workload size, sample count, warm-up, and the operations inside the timed region. Keep initialization, warm reads, cold reads, mutable native construction, and copy-preserving native updates distinct.

Memory reports must state whether they count payload, heap, backing buffers, peak use, or RSS. Preserve original JSON samples and source checksums. Save a new run separately instead of editing historical evidence. Small differences on a shared runner are not a stable performance guarantee.

Commands and existing reports are in the [README](README.md#reproduce-the-timing-and-memory-comparisons) and [proofs](proofs/README.md).

## Package checks

After all builds and tests pass:

```sh
npm pack --dry-run
npm pack --ignore-scripts
bun run check:package
```

Inspect the package contents and use the local archive in a consumer test. These commands do not publish a package. Do not change dependency versions, publish releases, or combine unrelated runtime refactors with a documentation patch.

## npm releases

The package name is `zerocopy`. Use Bun 1.4.2 for release builds and Node.js 22.18 or newer for local checks. `npm publish --access public` runs `prepublishOnly`: WASM, negative build-audit tests, portable JavaScript, declarations, type checks, the test suite, the Redux proof, and the packed-package consumer check. Do not bypass this gate with `--ignore-scripts` when publishing.

The consumer check installs the tarball in a temporary application outside the repository. It checks all public Node and Bun entry points, retained immutable snapshots, the real Node worker proof, and TypeScript imports. It also rejects development files and missing exported declarations.

Successful `main` CI runs retain an `npm-package-<commit>` artifact after the builds, type checks, tests, and consumer checks pass. A release can publish that exact archive with `npm publish /path/to/zerocopy-<version>.tgz --access public`. Archive publication does not rerun source lifecycle scripts: use only the artifact from a successful CI run for the intended source commit, never an unvalidated archive. This is an alternative when the local test runner cannot complete.

For the first release, authenticate with `npm login`, verify the intended account with `npm whoami`, and publish the validated current version with `npm publish --access public`. Complete npm's account verification and two-factor authentication if requested. A registry 404 does not guarantee that npm will allow a particular package name.

After the package exists, configure its npm **Trusted Publisher** for GitHub Actions:

- Owner: `natanelia`
- Repository: `zerocopy`
- Workflow filename: `npm-publish.yml`
- Environment: leave blank; the workflow does not declare an environment.

The **Publish npm package** workflow uses Node.js 24 with npm's OIDC support and publishes provenance without a stored `NPM_TOKEN`. Future releases use a new `package.json` version and a matching `v<version>` tag. Tag creation and pushing are separate release actions. Manual dispatch on `main` is also available. Tags that do not match the package version fail. Already-published versions fail visibly; publishing is no longer attempted on every `main` push, and errors are not suppressed.

Until the trusted publisher is configured, the Actions publish step cannot authenticate. Do not commit credentials or paste tokens into issues or agent conversations. Registry publication is immutable: confirm the package version and validated contents before a release.

A useful bug report includes the runtime version, transport mode, a small reproduction, and whether the problem affects a retained old snapshot. For performance reports, include the workload and raw samples, not only a ratio.

## TypeScript tooling migration

Type-check with `tsrs` (including every existing public-consumer project and the strict scripts project) and lint with Oxlint's `--type-aware` integration. Standalone `tsrs` invocations intentionally check the individual tsconfig projects rather than asking Oxlint to report compiler diagnostics from overlapping public-consumer projects. Oxlint discovers the installed `tsrs` backend; do not install `oxlint-tsgolint`. Keep the pinned `typescript` package for declaration emission and the existing compiler-API example/package smoke checks until their compatibility is verified. The Rust/WASM kernels, generated browser JavaScript, and historical benchmark sources are not rewritten as part of this initial migration. Existing `.mjs` compatibility entry points for migrated tools preserve historical commands on Node 22.18+; new tools should use TypeScript directly. Remaining active website, proof and tooling JavaScript should migrate with their existing test and publication behavior intact.

The build/audit and CI diagnostic/regression implementations also live in TypeScript. The kernel provenance helper records both legacy entry points and typed implementation files when present, so new recordings identify the real build inputs. Older checkouts retain their original source lists.

All development script implementations in `scripts/` are now TypeScript, including the documented worker and published Vite starter checks. `.mjs` files in that directory are compatibility entry points only. The website has its own strict `tsrs` project and type-aware Oxlint check after its dependencies are installed; migrating the remaining website and proof code is separate from these tooling changes.
