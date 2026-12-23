# heaplark documentation website

A static site for people learning to share immutable JavaScript collections across workers. The [homepage](https://natanelia.github.io/heaplark/) opens with a three-dimensional storage diagram. Switch between shared and cloned storage to see what each worker holds. The walkthrough then shows the owner and reader code with a real example you can run in Node.js.

[Browse every guide](https://natanelia.github.io/heaplark/docs/) or open the [snapshot playground](https://natanelia.github.io/heaplark/playground/). The catalog comparison and benchmarks use real workers. The Singapore illustration is a separate step-by-step simulation that loads only when opened.

![The shared-memory stack separates into a backing store for each thread](tests/screenshots/home-motion.webp)

## Local development

Use the repository's [Bun, Node, and Rust setup](../CONTRIBUTING.md#set-up-and-test). Build the library first, then the website:

```sh
bun install
bun run build:wasm
bun run build:browser
bun run build:types
npm --prefix website install --ignore-scripts
node website/build.mjs
node website/serve.mjs
```

Open `http://127.0.0.1:4173/`. The preview server supplies isolation headers. The site is written to `website/_site/`. Re-run the build after an edit. Rendering, highlighting, ZIP creation and indexing happen in the build. The website uses ordinary HTML, CSS and JavaScript.

The homepage scene projects textured surfaces onto a canvas. It pauses offscreen and respects reduced motion. After editing the artwork, run `node website/render-art.mjs` with Playwright Chromium installed, then rebuild. This refreshes the light and dark fallback images and the 1200 × 630 social preview. The normal build uses the checked-in assets.

## Content

Most guides are rendered from the existing files in `docs/`. Do not maintain a second copy of those guides. New explanatory use cases live in `website/content/` and are registered in `config.mjs`.

`render.mjs` rewrites source links to site routes, creates heading links, and highlights code at build time with the project's TypeScript scanner. It renders only checked-in Markdown; do not pass user-supplied text to it. Search uses DOM text nodes, not HTML from a query.

The Node.js example on the homepage uses the code in `content/nodejs.md`. The browser test copies both displayed files, runs them against the built package and checks the original and updated counts. The browser and Node.js quickstarts each offer a ZIP containing the displayed example files and a package manifest with pinned dependencies. Update the corresponding guide to change the files or versions.

`home-template.mjs`, `docs-template.mjs`, `use-cases-template.mjs` and `tools-template.mjs` share the shell in `templates.mjs`. `config.mjs` supplies guide order, titles, descriptions and direct search targets for API names. `guide-notes.mjs` places release differences beside the affected methods before rendering both HTML and Markdown. When updating the starter version, recheck those notes and [the package comparison](content/builds.md). The six illustrated design patterns show shared inputs and local results without claiming customer deployments.

> The current primary demos use the product-catalog workload described under [Product catalog comparison](#product-catalog-comparison). The log-column sections below describe the preserved historical routes.

## Log explorer

At `/historical/log-explorer/`, the archived log demo loads up to 100,000 generated events in a dedicated owning worker. The UI receives read-only shared columns. A search worker and a summary worker read the same captured snapshot. The UI reads visible records directly. New events arrive in 2,000-event batches; freeze retains the current investigation without stopping ingestion.

The application caps a session at 200,000 events. Stop and navigation terminate owned workers and drop snapshots. It does not claim per-node reclamation. No user data is imported or uploaded. The homepage remains about shared collections across domains; the use-case index includes editors, tables, catalogs, graphs and simulations.

## Investigation benchmark

At `/historical/log-benchmark/`, compare six cases: shared snapshots; Immutable.js List replicas with incremental copy and full copy; native-array replicas with incremental copy and full copy; and one native-data-owning worker. Each replica case has two readers. Incremental copy sends only the 2,000 appended events after initial load; full copy sends the complete updated dataset to each reader on every append. These modes describe worker data transfer, separate from local collection updates.

Measure initial sharing, a query on attached data, and append + publish + query separately. Queries do not resend the dataset. Each case uses identical data and operations. A separate array implementation validates rows, counts, timeline buckets, service totals, errors, and latency sums outside timing.

Two warm-ups precede seven samples per case. Order rotates, all 42 measured samples are exported with schema `zerocopy-investigation-benchmark/v3`, and no winner is assumed. Dataset construction is reported separately. Timings use a coordinator in place of the UI and exclude DOM paint, worker startup, and module loading. This is not a memory benchmark. The separate Map transport lab compares heaplark, Immutable.js Map, and Immer Map. For append-only arrays, native designs can also retain an earlier view by length.

## Playground

At `/playground/`, start a real dedicated worker and update the owner state. The worker retains the first snapshot and the six most recent updates. It re-reads the stock from each retained map on every publication and sends the numbers to the UI. Select an earlier version to compare it with the live count. When a selected snapshot drops out of the window, the view returns to the first version. This limit bounds the displayed history. Compaction and arena lifetime are separate concerns.

The demo is opt-in. Disconnect and page navigation remove the session and terminate the owned worker. It does not run on the marketing page.

## Benchmark lab

To record the default transport and catalog runs together, build the website, install the Playwright Chromium and WebKit browsers and run `node website/tests/benchmark-defaults.mjs` from the repository root. It drives both pages at 10,000 entries with two readers, verifies the downloaded results and saves four JSON files to `website/artifacts/`. Use a separate `BROWSER_ARTIFACTS_DIR` for each build. Compare matching browser, case and phase medians. A cold local query and the time through the first answer measure different work.

At `/lab/`, a dedicated coordinator builds deterministic string-keyed numeric maps, starts one to four reader workers, and measures full-snapshot fan-out plus a lookup for every key. The three paths use real heaplark `SharedMap`, Immutable.js `Map`, and Immer-managed `Map` implementations. **Immutable.js and Immer use full copy on every publication**; heaplark publishes shared descriptors. This control does not send incremental updates.

Each path gets two warm-ups and seven samples, in rotating order. Every reader checksum is verified. Bars show the median; text shows the interquartile range. Worker creation and library loading are outside timing. Every publication includes heaplark descriptor creation and shared attachment, Immutable.js entry encoding plus structured cloning and Map reconstruction, or Immer Map structured cloning and replica freezing.

Construction is reported separately: heaplark uses persistent sets, Immutable.js uses `withMutations`, and Immer uses one `produce` batch with `enableMapSet` and default auto-freezing. These setup costs are not an equivalent immutable-update comparison. Snapshots do not change during the measured publication trials.

Any path can win. The lab does not measure memory, pure transfer time, persistent edit workloads, or overall application performance. Raw JSON uses schema `zerocopy-browser-benchmark/v2` and includes all 21 measured samples, environment information, workload settings, method, dependency versions, and build commit. Both upstream libraries are pinned, licensed, and served locally inside the lab's isolation scope. Neither is a heaplark runtime dependency. Nothing is uploaded.

## Static hosting and isolation

All pages are prerendered HTML. The docs remain readable without JavaScript. Search and demos progressively add interaction.

For a host with response-header configuration, deploy `_site/` and apply its `_headers` file or equivalent settings. Use `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. The preview server does this automatically.

Shared memory requires HTTPS (or localhost) and cross-origin isolation. This is a browser security rule, not a permission prompt. A host that sends COOP/COEP headers makes a demo ready on the first response: no service worker and no reload are needed. The generated `_headers` file is suitable for hosts that support that format; GitHub Pages does not apply it.

On GitHub Pages, each demo prepares itself automatically. It registers a network-only service worker scoped to that demo path and waits until that worker is active. Setup also observes `navigator.serviceWorker.ready`, checking the exact scope and script, to recover when registration views or lifecycle events are stale. A new navigation uses the active registration even when another tab installed it and the current page was not claimed. The worker adds isolation headers to same-origin responses without caching data. A first visit then refreshes once. Return visits normally need no setup refresh. The comparison still waits for **Load all four paths**; setup does not allocate datasets or start benchmarks.

A temporary `__heaplark_isolation` query marker limits setup to one automatic navigation, even when cookies or browser storage are blocked. The marker is removed after success; other query parameters and the fragment are retained. A failed attempt does not reload repeatedly. **Retry setup** appears only after failure when another attempt could help. Registration and activation share a 12-second deadline. The next document must report actual cross-origin isolation before the demo is enabled. Late completion after a timeout cannot trigger a reload. Unknown or unrelated service workers are not removed.

The homepage and guides do not register the worker and remain outside the demo scopes. Insecure pages, unsupported browsers, and blocked setup retain readable documentation and a clear error. There is no silent copy fallback. Run `node --test website/tests/isolation.test.mjs` for state-machine tests and `node website/tests/isolation-browser.mjs` for Chromium/WebKit first-visit, return-visit, storage-blocked, failed-setup, and no-reload-loop tests.

Test this hosting path with `SITE_ISOLATED=false node website/serve.mjs`. Server headers remain the preferred deployment method.

## Build paths and metadata

`SITE_BASE=/heaplark/` builds for a repository subpath. It defaults to `/`. Set `SITE_ORIGIN=https://natanelia.github.io` for canonical URLs and a sitemap. `SITE_COMMIT` or `GITHUB_SHA` records the actual build source; local builds use Git HEAD. Do not label an unverified npm version as the installed release.

The site serves local search, a 404 page, standalone Markdown guides, an agent index and a build manifest. Geist and Geist Mono are served locally with their SIL Open Font Licenses in `assets/`. Brand marks come from Simple Icons. Demos use local copies of Immutable.js and Immer. There are no analytics or third-party runtime requests.

Local search indexes each guide introduction and every rendered section, using the renderer's actual heading IDs. Results link directly to sections and show matching text. The index is fetched only when search opens; a failed or outdated response can be retried. Arrow keys move through native result links, Enter opens a result, and Escape closes search.

On narrow screens, **Browse documentation** keeps the sidebar's groups and current-page marker. **On this page** includes second- and third-level headings on desktop, tablet, and mobile. Both narrow-screen menus are native HTML disclosures and work without JavaScript. Previous/next links follow the route registry within each guide group.

## Tests

```sh
node --test website/tests/*.test.mjs
node website/tests/docs-browser.mjs
node website/tests/feature-browser.mjs
node website/tests/memory-charts-browser.mjs
node website/tests/isolation-browser.mjs
node website/tests/browser.mjs
node website/tests/explorer-browser.mjs
node website/tests/comparison-browser.mjs
node website/tests/memory-browser.mjs
```

Build first. Browser tests use the root Playwright dependency with Chromium and WebKit. `CHROMIUM_EXECUTABLE` can select a local executable. Tests cover live snapshot updates, retained history, checksum-checked benchmarks and export, cancellation, keyboard search, no-JS docs, mobile overflow, and the scoped service-worker fallback. Build and run these checks with both `/` and `/heaplark/` prefixes.

CI uploads the static output, test logs, and desktop/mobile screenshots. Existing library and Markdown checks remain separate and unchanged.

`node --test website/tests/docs-navigation.test.mjs` checks search indexing, ranking, heading targets and grouped navigation directly from source. The built site tests also check symbol and runtime shortcuts. `docs-browser.mjs` uses the built output and checks Chromium and WebKit search failure/retry, Close/reopen, keyboard activation, section scrolling, and no-JavaScript contents at 320px, 390px, and 1024px. CI exercises the full browser suite on the deployment target. The other hosting paths get the static suite and scoped worker checks.

The hosted workflow separately runs `scripts/check-vite-quickstart.mjs` once. It extracts the quickstart's four marked files into a temporary application, installs the documented npm versions with lifecycle scripts disabled, and checks Vite development and production preview in Chromium and WebKit. It records isolation headers, visible snapshot counts, package versions, screenshots, and the resolved lockfile. This is distinct from checking Markdown worker examples against the repository's own bundles.

## Automatic PR previews

Include `<!-- no-pages-preview -->` in the PR body to run the checks and retain screenshot artifacts without publishing that PR to Pages.

The `Documentation website` workflow now publishes tested **same-repository PRs** to GitHub Pages. Each preview has its own path:

```text
/heaplark/previews/pr-<number>/<head-commit>/
```

The workflow creates or updates one bot comment with links to the homepage, live comparison and benchmark. The comment names both the PR head and the tested merge commit. It says **Preview ready** only after the public `build.json` matches the tested build. Failed or stale builds do not claim a working link. Closing a PR removes its preview files; reopening it builds a new preview.

The `gh-pages` branch stores static output only. It is separate from source branches. Updates preserve other previews and the production site. Git updates are non-forced and retry conflicts. Commit-specific URLs prevent old service workers or cached scripts from running under a new preview. Previews have a visible banner and `noindex` metadata.

GitHub Pages uses **Deploy from a branch → gh-pages → / (root)**. This repository's preview branch enables that source. On another repository, select those settings once. No Vercel account or hosting secret is required. The workflow explicitly requests a Pages build because a `GITHUB_TOKEN` push alone does not start one.

Build jobs have read permission only. Publishing is a separate runner with scoped `contents`, `pages`, and PR-comment write permissions. It publishes only same-repository PRs, never external forks, and does not use `pull_request_target`. The publisher does not execute files from the generated artifact. It validates the PR/head identity, UTF-8 static file types, paths, size limits, and symlinks. Source contributors with repository write access are trusted; preview HTML still runs publicly and must not contain private data.

Tested `main` builds publish the production documentation by default. Set the repository Actions variable **DOCS_PAGES=false** to pause production publication explicitly. An unset variable no longer leaves the root serving the non-indexable PR-preview placeholder. Publication uses the same branch publisher and preserves `previews/`. Do not switch Pages to GitHub Actions while using this branch-based preview workflow. Custom-domain deployment needs a matching base/origin configuration. The workflow does not publish npm or merge PRs.

## Search indexing and repository discovery

The [production site](https://natanelia.github.io/heaplark/) exposes a [sitemap](https://natanelia.github.io/heaplark/sitemap.xml) and a linked [guide directory](https://natanelia.github.io/heaplark/docs/). Every page has a distinct title and description. Production HTML includes canonical URLs and social previews. The homepage associates the repository with the npm package through `SoftwareSourceCode`. The directory and guides use `CollectionPage`, `TechArticle` and breadcrumb markup. The 404 page, compatibility redirects and PR previews carry `noindex,nofollow`. Preview builds omit the sitemap, site verification, IndexNow key and structured data.

GitHub Pages serves this site under `/heaplark/`. [Crawlers use the host's root robots.txt](https://developers.google.com/crawling/docs/robots-txt/robots-txt-spec). A file under `/heaplark/` cannot announce the sitemap to the whole host. Submit the full sitemap URL through each search provider.

### Verify ownership and submit the sitemap

1. Add `https://natanelia.github.io/heaplark/` as a URL-prefix property in [Google Search Console](https://search.google.com/search-console). Select [HTML tag verification](https://support.google.com/webmasters/answer/9008080?hl=en). In GitHub **Settings → Secrets and variables → Actions → Variables**, set `GOOGLE_SITE_VERIFICATION` to the tag's `content` value alone.
2. [Bing Webmaster Tools](https://www2.bing.com/webmasters/help/add-and-verify-site-12184f8b) can import a verified Google property. For separate Bing verification, set `BING_SITE_VERIFICATION` to the `msvalidate.01` content value. Only use public verification tokens issued for this site. Keep account credentials out of the build.
3. Publish the tested `main` build. Variables take effect on the next build. Run `node website/ci/discovery.mjs` to check the live manifest, sitemap, canonical links, crawler directives and Markdown files. Confirm the printed commit matches the deployment. This command only reads public pages by default.
4. Complete verification and [submit the sitemap](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap) at `https://natanelia.github.io/heaplark/sitemap.xml`. Use URL Inspection for the homepage, quickstart and API guide. Look at the reported crawl date, chosen canonical and exclusion reason before changing the site again.

Keep the repository About website and npm homepage pointed at the production URL. Leave verification variables configured so the tokens survive subsequent publishes. Search services decide if and when to list a page.

### Optional IndexNow notification

The production workflow includes a public [IndexNow key](https://www.indexnow.org/documentation). To rotate it, override the default with the `INDEXNOW_KEY` Actions variable. A production build writes `indexnow.txt` at the project root. The notification specifies its full `keyLocation` so the key applies to the project path. Previews omit the key file.

After publishing, specify only changed routes. For the initial redesign, `--all` in place of the routes submits every canonical page in the deployed sitemap.

```sh
node website/ci/discovery.mjs --submit-indexnow / docs/getting-started/ docs/collections/
```

The script checks the public site before sending anything. The normal build, CI and test suite never send IndexNow requests. Success means the endpoint received the request. Check Google separately in Search Console.

### Documentation for AI readers

[llms.txt](https://natanelia.github.io/heaplark/llms.txt) groups the guides by topic. [llms-full.txt](https://natanelia.github.io/heaplark/llms-full.txt) includes all guides in one request. Each guide advertises its own `index.md` and the shared index with [alternate and describedby links](https://llmstxt.org/). Old `markdown/<slug>.md` URLs remain available. The homepage's `index.md` includes both runnable Node.js files. All outputs use the build's origin and path prefix for internal links.

These files help readers that support Markdown. [Google's AI search features](https://developers.google.com/search/docs/appearance/ai-features) still rely on ordinary search eligibility. For ChatGPT search, [OpenAI documents OAI-SearchBot separately from GPTBot](https://developers.openai.com/api/docs/bots/). Check the host's robots policy and HTTP responses if the site moves behind a CDN.

Run `node --test website/tests/seo.test.mjs website/tests/discovery.test.mjs` after a production-path build. The tests follow internal links and verify Markdown, chart paths, linked source files and section IDs. They exercise the notification path using a simulated endpoint.

## Side-by-side comparison

The `/historical/log-compare/` route runs **heaplark, Immutable.js, Immer, and native arrays** over identical deterministic events. Each implementation has two real reader workers. One control surface applies the same search, service, severity, time filter, pagination, append, and freeze operation to all four views.

Native arrays, Immutable.js Lists and Immer arrays use **incremental copy** by default: full initial data, then only appended events. The **full copy** option sends the entire updated dataset to each reader on every append. Both modes read attached data during queries. All four can retain this append-only stream: heaplark, Immutable.js, and Immer keep immutable roots; native arrays keep a prefix length. There are no artificial delays or precomputed results. All result pages and aggregates are checked against the independent array reference after timing.

The transport counter reports logical event deliveries to worker replicas. It does not measure bytes, retained heap, or result-message traffic. Shared mode still sends descriptors, allocates wrappers, and decodes strings. Timing reports show publication/attachment and query completion separately. Owner construction and append work, startup, and DOM rendering are not included. Concurrent timings can be affected by CPU contention; use the rotated six-case historical benchmark for controlled samples of both copy strategies.

A single active operation and one latest pending query bound work. Live ingestion waits for previous work to finish. The session stops at 200,000 events. Stop terminates the coordinator and nested readers, clears the displayed results, and drops references without promising forced garbage collection.

## Memory startup regression

The comparison is tested in real Chromium and Playwright WebKit, including 1,000-event startup, 100,000-event loading, Stop/restart, and no-header hosting. This is engine coverage, not a claim of testing every iPhone model. Preview publication waits for the WebKit check.

The library now creates default arenas only when used. New writable arenas start at 128 KiB with a configurable 256 MiB maximum; read-only workers reuse supplied memories. Native, Immutable.js, and Immer comparison readers do not import the WASM engine. Shared readers preload it before publication timing, so module loading is not moved into that measurement.

Nested demo workers use a small local ES module wrapper. This lets them inherit the parent worker's isolation on WebKit while importing the original worker module. The wrapper URL is released with the worker. Hosts with a custom Content Security Policy must permit `blob:` in `worker-src` for these nested demos.

The product catalog uses the same small Blob module bootstrap for document-owned writers and nested readers, so each worker inherits its creator’s isolation before importing the same-origin module. Each bootstrap URL is revoked when its worker closes or fails to start. Custom Content Security Policies must permit `blob:` in `worker-src` for this demo; the demo does not relax the policy or change the service-worker scope.


`node --test proofs/memory-startup.mjs` checks allocation counts in fresh workers, bounded defaults, configuration, read-only copies, growth, reset, and retained snapshots. `node website/tests/memory-browser.mjs` runs the browser regression.

## Immutable.js comparison

The build copies the root package's exact pinned `immutable` dependency, upstream ESM distribution, and MIT license into the site. The version is included in `build.json` and both raw exports. There is no CDN dependency and no handwritten substitute for Immutable.js. The package is used only by the demos, not by the heaplark runtime.

All four live implementations use five columns of primitive values. Immutable.js uses one `List` per column, `withMutations` for batch appends, and direct `get` calls during queries. The owner and both readers hold real Lists. The frozen view retains actual roots, including when a full replica replacement arrives. No full `toJS()` or array conversion occurs during a query.

Immutable.js shares structure between versions within a worker, not the JavaScript heap between workers. Publication encodes all columns at initial load and on every full-copy update, or only the appended suffix on an incremental-copy update, with `toArray()`. It then structured-clones those columns and reconstructs or appends Lists in each reader. Encoding and reconstruction are included in publish time. The copy counter counts event deliveries, not retained nodes, bytes, or memory savings.

Immer uses the existing pinned upstream ESM package and MIT license, with its version in the live export. The owner and readers hold frozen native-array columns. Appends use one `produce` batch with default auto-freezing, copying the changed arrays while preserving the retained root. Full publication structured-clones the frozen columns and freezes each receiver without another full copy. Incremental publication sends the generated delta and runs `produce` in each receiver. Reader-side freezing and updates are timed; owner-side appends are not. Queries read the frozen arrays directly. The recorded Node.js memory tables do not include Immer.

The controlled historical investigation benchmark has six cases: shared snapshots, Immutable.js incremental/full-copy replicas, native incremental/full-copy replicas, and one native data owner. It keeps two warm-ups and seven measured samples per case, rotated order, separate phase timings, and independent output checks. Owner appends, suffix or full-column encoding, structured clone, reader updates or reconstruction, and the query are included in the update phase. Initial input generation and List construction are reported separately. Immer remains part of the historical live comparison and scalar Map lab; it is not a case in this log benchmark.

Exports use `zerocopy-live-comparison/v3` (four live paths) and `zerocopy-investigation-benchmark/v3` (six benchmark cases). The controlled benchmark retains 42 measured records with their copy strategies. Previously recorded benchmark files are unchanged. Tests cover seeded random columns, Unicode messages, tree-size boundaries, exact rows and aggregates, retained roots, both replication modes, and Chromium/WebKit isolation and restart flows.

### Query scheduling and batch updates

All investigation paths yield to the task queue at the same 4,096-index checkpoints.
They use `scheduler.yield()` when available, or a reusable `MessageChannel`.
The older `setTimeout(0)` chain acquired browser minimum delays; those delays were
not collection work. New exports identify the scheduling method. Do not compare
new timings directly with historical timer-based scores as library-only speedups.
The before/after proof includes a baseline with the same new scheduler to isolate
the collection changes. Historical JSON results remain unchanged.

The shared owner now calls public `SharedList.pushMany()` once per column and batch,
just as the Immutable.js owner batches with `withMutations`. Query work, generated
values, independent reference checks, worker counts, and retained versions remain
the same. See `proofs/query-performance.mjs` and the Query performance workflow.

## Product catalog comparison

The current `/compare/` is the direct live comparison. A writer worker owns a product catalog keyed by string IDs; lookup and validation workers read its snapshots. All four implementations receive the same products, sparse replacements and retained initial revision. Product records include a name, category, SKU, price, stock and availability. The UI displays bounded record/issue replies. `/explorer/` forwards directly to this comparison for old links.

SharedMap, native Map, Immutable.js Map and Immer Map use equivalent operations. **The live comparison uses incremental copy:** native, Immutable.js and Immer readers receive a full initial dataset once and only the 100 changed ID/object pairs on later edits. SharedMap publishes shared descriptors. Native Map makes a shallow local index copy when retaining its initial version; that is separate from copying records between workers. Records remain immutable in every path. Use the catalog benchmark below to compare both incremental and full-copy publication.

## Catalog benchmark

The existing `/investigation-benchmark/` is the destination for both historical memory charts and one-action performance runs. It separates **cold full-object `.get()`**, **cached `.get()`**, **selective application queries**, and **construction through the first useful answer**. View results are labelled `getView()` and never described as an improvement to `.get()`.

The 14 read cases use the same catalog, 1,000 requested IDs, 910 hits, 90 misses and two readers. Five cases retrieve complete frozen objects with `.get()`. Seven filter available books and return only ID, name, price and revision. Native Map, Immutable.js, Immer, SharedMap and RecordMap use `.get()`. Both shared maps also run `getView()`. RecordMap uses an explicit product schema and attaches each revision independently. Two supplementary cases materialize full objects with `toObject()` and `toObject({ freeze: true })`; mutable and frozen contracts remain separately labelled. Every API starts with fresh readers.

Local read timers include collection access and output capture, but exclude response transport. Charts show the slower of two parallel local durations; both individual values are exported. Owner round-trip timers include complete worker replies. Construction, publication/attachment and first round-trip are measured separately; **each sample's total is calculated before its median**. Startup and imports have a separate observation and are excluded from that total, as is fixture generation. This is not launch-to-answer latency.

Cold and repeated outputs are captured before independent validation. There is no decoding verification pass before cold reads or between cold and repeat. Every returned ID, field, count, miss and ordering is compared with fixture-derived expected results. The 100-record edit checks both current and retained revisions. Frozen/mutable source contracts are checked from captured objects inside readers after measured work, because structured clone does not preserve property descriptors.

The expandable **legacy catalog control** preserves its original workload and timing boundaries. It runs **four baseline cases across all phases**: SharedMap with shared snapshots, plus incremental-copy native Map, Immutable.js Map and Immer Map. Only **Publish the edited revision** and **Replace and publish 100 products** include three additional **full-copy** cases (seven results for these two phases). The order is SharedMap, the three full-copy paths, then the incremental-copy paths. Incremental copy publishes only the 100 changed ID/object pairs after the initial full catalog; full copy publishes the entire updated catalog, including unchanged records, to both readers on the edit. **Computing its full-record fingerprint is timed**; comparing that fingerprint with the independent owner reference is not.

Every sample creates fresh owner/reader workers. Two warm-ups and seven measured samples per case rotate case order. Startup and imports finish before timing. The four baseline cases measure generation, construction, initial publication, first/repeated queries and edits; full-copy cases measure only edited publication and combined replace + publish. Full-copy cases still construct/load the full catalog and verify the current and retained results, but skip redundant query timings. Full-copy publication includes encoding, structured cloning, reader reconstruction/freezing and acknowledgement. Each reader retains the initial revision even when a full replacement arrives. The owner uses the same update mechanism in both strategies; worker data copying is separate from local structural sharing or shallow index copying.

The export uses `zerocopy-product-catalog-browser/v5`. Its 126 read records (28 warm-ups and 98 measured samples) are separate from the nested legacy v3 workload's 63 records (14 warm-ups and 49 measured samples). All cases run sequentially in rotating order. Raw exports retain individual reader durations, per-sample totals, correctness results, execution order and failures. An incomplete run remains exportable but has no completed summary. Only the two edited-publication metrics are present for legacy full-copy cases; unrelated phase values are intentionally absent. These timing runs measure no browser memory.

`build.json` identifies the source commit, every copied library/chunk hash, Wasm hashes, workload hashes and build tool versions. The page reads the build metadata on load. Starting a benchmark fetches and verifies library, vendor and workload files before it runs the samples. The site build records the locations of imports and nested worker URLs. The page links these verified sources into temporary Blob URLs once per run. Every sample still starts new workers, which evaluate their own modules and import only their selected storage backend. URLs are released on completion, failure or cancellation. The setup and module loading time stays outside query timers. The report includes browser versions and service-worker scope. This verifies fetched asset bytes; it does not attest already evaluated browser modules. The shipped service worker is network-only. Historical memory measurements keep their own dates, commits and environments; a rebuild does not refresh them. The decoded-cache byte budget counts serialized content, not retained JavaScript heap.

The displayed historical memory charts use the earlier synthetic-record fixture and runtime with **incremental copy only** for native, Immutable.js and Immer replicas. They do not measure this product catalog or full-copy updates. Original data, source hashes, proof drivers and fixture modules remain unchanged. The separate catalog model prevents changing the old proof workload when the live example evolves. See [the catalog guide](content/catalog.md) and [recorded memory method](../docs/feature-map-memory.md).

The original log implementations remain at `/historical/log-explorer/`, `/historical/log-compare/` and `/historical/log-benchmark/`. The earlier sections describe those historical routes. Run `node website/tests/feature-browser.mjs` after building to check real product workers, replacements, retained reads, Stop/restart/navigation, export and mobile layout.

### Moving existing ZeroCopy links

Keep the old project path serving until the new package and site are ready. A GitHub repository redirect does not serve the old Pages path. After building the production site with `SITE_BASE=/heaplark/`, run `node website/ci/legacy-pages.mjs website/artifacts/legacy` with an existing parent directory and a new output directory. Deploy the generated `zerocopy/` directory at the **owner site root** only after the new routes work. It cannot redirect old traffic from inside the HeapLark project directory. Prefer permanent HTTP redirects at the host if available. The static fallback uses immediate refresh, canonical links and a script to preserve queries and fragments. Verify old deep links before submitting the new sitemap.
