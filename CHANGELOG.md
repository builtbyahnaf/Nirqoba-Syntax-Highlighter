# Change Log

All notable changes to the Nirqoba VS Code extension are recorded here.

## [0.9.5] - 2026-12-24 (Release Candidate)

Stabilization, compatibility and final QA candidate on top of `v0.9.0`: no new features, diagnostics, settings or runtime dependencies. The release fixes reproducible crash, tokenization, bracket-recovery and nested-generic bugs, hardens deep/large/malformed inputs, adds six regression tests, verifies the declared minimum VS Code 1.85.0 alongside 1.146.0, and packages the same offline runtime surface.

### Fixed

- **CRLF escaped string continuations** in `src/parser.js`: a backslash followed by `\r\n` inside a string now advances the line counter once and reports the next token at the correct line and column; LF-only continuations remain unchanged and a trailing backslash at end of input no longer over-advances.
- **Bracket matching across mismatched delimiters**: `matchBrackets` now uses one nesting stack. On a mismatched closer it pairs the matching opener when one exists, discards abandoned inner openers, marks their later closers as recovered and ignores stray closers. This prevents cross-type pairing such as `([)]` pairing `(` with `]`, while preserving outer function braces and existing diagnostics. Existing diagnostic mismatch-recovery cascades remain intentionally unchanged to preserve differential snapshots.
- **Nested generic type aliases (`NRQ2003`)**: closing angle runs such as `>>` now subtract their full token length from generic depth, so `type Alias Foo<Bar<Baz>>;` correctly reports the missing `=` instead of treating the alias as still inside generics.
- **Stack overflows on deeply nested declarations**: symbol sorting, container traversal, struct-member scanning, index record construction, ambiguity tainting, symbol-index container/local-type lookups, document-symbol conversion and scope-segment construction no longer recurse without bound. Struct member scanning skips a matched nested brace span at member depth zero, so method bodies with nested blocks no longer create phantom fields; scope segments now use a lazy max-heap over active records instead of an `O(n²)` active-array scan. Parsing, indexing and diagnostics complete for 5,000 and 12,000 nested structs where v0.9.0 either overflowed the call stack or failed during indexing/analysis.
- **Declaration-end lookup** in visibility context collection uses binary search over sorted tokens rather than a linear scan per declaration; large prebuilt symbol diagnostics fell from 0.83 ms to 0.17 ms in the same-session benchmark.

### Added

- Six regression tests in the existing unit suite: CRLF escaped string token positions, nested-generic `NRQ2003`, strict/recovering bracket matching and deep nested parsing in `test/parser.test.js`, deep nested indexing and scope lookup in `test/symbolIndex.test.js`, and deep nested document symbols in `test/extension.test.js`. Unit suite is now **234/234 passing** across 17 files; all 228 v0.9.0 tests and every differential snapshot are preserved unchanged and passing.
- `scripts/stabilization-benchmark.js` and `npm run bench:stabilization` covering deeply nested declarations (5,000 and 12,000), long malformed constructs (20,000 unclosed openers, 10,000 stray closers and 5,000 mismatched groups), rapid versioned edits, cache memory across repeated open/close and edits (with `--expose-gc`), and cold extension activation in fresh Node processes.

### Compatibility and validation

- Extension Host suite passed **15/15** on Windows against VS Code **1.85.0** (downloaded isolated build at the declared `^1.85.0` minimum) and VS Code **1.146.0** (current stable at audit time). The API surface uses only `vscode` APIs available in 1.85 and Node-compatible syntax for the extension host; Linux and macOS were not executed locally and remain unverified. Remote CI was not run because nothing was pushed.
- Same-session benchmarks against a clean `v0.9.0` worktree: large 18,001-line prebuilt default diagnostics 2.459 ms vs 2.346 ms, structural 1.37 vs 1.25 ms, symbol 0.17 vs 0.83 ms, full analysis 33.83 vs 33.25 ms, index 27.90 vs 26.87 ms; config refresh 1.152 vs 1.019 ms per uncached option set; cached large provider sequence 19.21 vs 19.49 ms; deep 5,000/12,000 nested declarations now succeed instead of `RangeError`; malformed inputs stay linear (for example 20,018-token mismatched input full analysis 7.51 ms vs 10.09 ms); per-edit refresh on a 1,801-line document 4.26 ms; 400 open/close cycles and 80 repeated edits show no measurable retained cache growth after forced GC. Differences in the other large-file timings are shared-machine variance; no measurable regression required a fix.
- All 30 diagnostic codes, severities, ranges, quick-fix edits, the five settings defaults/descriptions/scopes, 47 fixtures, 38 snippets, grammar, metadata, icon and zero-runtime-dependency/offline constraints were re-audited unchanged.
- Packaging: `nirqoba-syntax-highlighter-0.9.5.vsix` has **23 runtime-only entries** (manifest/content types, README, CHANGELOG, LICENSE, icon, language configuration, `package.json`, snippets, grammar and 13 `src/*.js` files; no tests, benchmarks, dev scripts, docs, CI, lockfile, `node_modules` or local artifacts), **94,634 bytes**, SHA-256 `F886ED8E1186D222183CB98AE37C1331457BF7863DA48604B51EBDF9D0C9C563`. It was installed as `nirqoba.nirqoba-syntax-highlighter@0.9.5` into a fresh isolated profile and passed **6/6 installed-package smoke checks** (activation/version and language registration, symbols/completion/hover/navigation, diagnostics codes/severities, live settings refresh and disabled mode, NRQ1018 exact range + real quick-fix application with immediate refresh, and snippet expansion). Full status is in `docs/STATUS.md`.

### Known limitations (unchanged)

- Diagnostics remain local and syntactic (30 rules); missing-semicolon and `register` binding checks remain intentionally unimplemented, and no new rules were added.
- The offline parser still does not infer arbitrary receiver types, resolve imports/workspace symbols or replicate compiler semantics.
- Mismatched-delimiter diagnostic cascades are deliberately preserved for snapshot compatibility.
- Linux/macOS runtime testing, remote CI confirmation and Marketplace publication remain external/unperformed; publisher is still the placeholder `nirqoba`.

## [0.9.0] - 2026-12-24

Diagnostic precision, safe local quick fixes and performance update: stricter diagnostics with fewer false positives, a new unterminated-block-comment rule (30 total), deterministic Code Actions for seven provable fixes, cached diagnostic scans and faster quick-fix construction, expanded fixtures, tests, benchmarks and the v0.9.0 differential snapshot. The extension remains fully offline with no runtime dependencies.

### Added

- **Structural diagnostic `NRQ1018`** (error, structural category): a block comment opened with `/*` that reaches end of document without a closing `*/` is reported over the exact comment token range. `/**/` and comments containing further `/*` markers are handled lexically because block comments do not nest; `/*/` is unterminated. The catalog now has 30 codes.
- **Deterministic quick fixes** in `src/quickFixes.js` (`buildQuickFixes(index, diagnostics)`), exposed through a `CodeActionProvider` for `nirqoba` documents:
  - `NRQ1007`: replace `trait` with `interface` only when the trait body is signature-only.
  - `NRQ1008` / `NRQ1009` / `NRQ2014`: remove the conflicting, duplicate or misplaced visibility modifier with the minimal adjacent whitespace edit.
  - `NRQ1012`: remove an unexpected comma from a parameter list, or insert `()` after a function/method name (including closed generics) when the parameter list is missing.
  - `NRQ1014`: swap directly adjacent `var`/`let` and `register`, preserving separating spaces or tabs.
  - `NRQ1017`: remove the later conflicting ownership qualifier with the minimal adjacent whitespace edit.
  - Actions are deduplicated, carry exact workspace edits linked to published diagnostics, ignore unsupported/ambiguous diagnostics, follow live diagnostic settings and requested ranges, and refresh immediately after edits or fix application.
- Two fixtures: `test/fixtures/expanded/precision_valid.nrqba` (generic `fn(...)` types, member names matching qualifier keywords, balanced block comments, `impl<T>`) and `test/fixtures/malformed/unterminated_block_comment.nrqba` (`NRQ1018`). Fixture corpus is now 47 files (16 valid, 31 malformed).
- `test/snapshots/v0.9.0-differential.json` (148,729 bytes) with ten synthetic v0.9.0 cases covering precision fixes, comments, visibility/parameter/register/ownership/trait quick fixes, nested scopes and related information; `scripts/differential.js` gains `--write-v090` and `--check-v090` modes. The v0.7.0 and v0.8.0 snapshots are untouched.
- `test/quickFixes.test.js`: exact resulting text for every fix, overlapping diagnostics, adjacent edits, nested scopes, multiline declarations, comments/strings, CRLF offsets, large diagnostic-heavy documents and convergence after repeated fixes.
- Extension unit and real Extension Host tests for code-action application and immediate diagnostic refresh, range/setting filtering, unsupported diagnostics, missing-parameter and signature-only trait fixes, plus optimization tests asserting cached token facts and visibility context reuse.
- Benchmark additions in `scripts/diagnostics-benchmark.js`: adversarial generic, visibility, malformed and quick-fix corpora, plus a quick-fix construction table on a prebuilt index. The first baseline table remains unchanged.

### Fixed

- `NRQ1006` no longer false-positives on `fn(...)` function types inside generic lists and now reports unclosed generics on declarations preceded by visibility modifiers such as `public impl<T`.
- Single-qualifier member accesses such as `foo.register`, `foo.mut`, `foo.borrow` and `foo.owned` are no longer treated as misplaced qualifier keywords.
- Code-action context diagnostics are filtered by both live diagnostic settings and the requested range, so stale or unsupported diagnostics cannot produce actions.

### Changed

- **Diagnostic performance:** `getTokenFacts` and `collectVisibilityContext` cache shared token facts and visibility contexts per symbol index in a `WeakMap`; visibility and declaration scans use precomputed keyword, bracket and comment/literal occurrence lists, sweep/stack context evaluation and depth filtering for module/import rules. Structural, symbol and declaration passes consume indexed lists instead of rescanning tokens per rule.
- **Quick-fix performance:** diagnostic ranges resolve to token offsets through binary search over precomputed line starts, and `buildQuickFixes` returns immediately when there are no diagnostics.
- Same-session benchmarks against `v0.8.0` on the large 18,001-line file: default diagnostics on a prebuilt index fell from 11.67 ms to 2.27 ms (~81% faster), structural checks from 7.19 ms to 1.11 ms, symbol checks from 4.07 ms to 0.16 ms, full analysis from 38.94 ms to 33.87 ms and config-change refresh per uncached option set from 4.528 ms to 0.844 ms. Medium default diagnostics fell from 1.185 ms to 0.434 ms; adversarial quick-fix construction is under 1 ms (0.546 ms for 641 diagnostics / 640 fixes).
- Missing-semicolon detection and `register` binding `&`/escaping-closure restrictions remain intentionally unimplemented and documented, because the offline parser has no reliable statement/binding model for them; no diagnostic or auto-fix is guessed.
- README, ARCHITECTURE, STATUS and TODO updated for 30 codes, quick fixes, performance measurements and limitations. Version is `0.9.0`.
- Unit suite grew from 199 to 228 tests across 17 files; Extension Host suite from 12 to 15 tests. All v0.7.0 and v0.8.0 tests and snapshots remain unchanged and passing.

### Validation

- `npm test`: 228/228 passing; real Extension Host suite in VS Code 1.146.0: 15/15 passing.
- Final VSIX `nirqoba-syntax-highlighter-0.9.0.vsix`: 23 entries, 91,010 bytes, SHA-256 `9CF791A95F060AB5596720C7C51AB23619F9EE034A0F0643241880AE4F7883CA`; inspected for required/forbidden contents, installed into a fresh isolated VS Code profile and 6/6 installed-package smoke checks passed (activation/version and language registration, symbols/completion/hover/navigation, diagnostics with expected codes/severities, `NRQ1018` range and real quick-fix application with immediate diagnostic refresh, live settings and disabled mode, snippet expansion).
- Publisher `nirqoba` remains a local placeholder; nothing has been pushed, tagged remotely or published.

## [0.8.0] - 2026-12-24

Diagnostic intelligence and developer configuration update: 19 new locally provable diagnostic rules (29 total), per-category VS Code settings with live refresh, per-options diagnostics caching, expanded fixtures, tests, benchmarks and snapshots. The extension remains fully offline with no runtime dependencies.

### Added

- 19 new diagnostic codes in `src/diagnosticCatalog.js` (with title, description, severity and category), bringing the local catalog to 29:
  - Structural `NRQ1007`–`NRQ1017`: reserved `trait` (`NRQ1007`), conflicting visibility modifiers (`NRQ1008`), duplicate visibility modifiers (`NRQ1009`, information), malformed generic parameter lists (`NRQ1010`), duplicate generic parameters (`NRQ1011`), malformed function signatures and parameter lists (`NRQ1012`), duplicate parameters (`NRQ1013`), invalid `register` placement (`NRQ1014`), invalid `mut` placement (`NRQ1015`), invalid `borrow` qualifier (`NRQ1016`) and conflicting ownership qualifiers (`NRQ1017`).
  - Declaration `NRQ2014`–`NRQ2021`: visibility modifier misuse (`NRQ2014`), interface method bodies (`NRQ2015`), missing method bodies (`NRQ2016`), `module` outside top level (`NRQ2017`), `import` outside top level (`NRQ2018`), duplicate top-level module declaration (`NRQ2019`, replaces `NRQ2001` for modules), import after top-level declaration (`NRQ2020`, warning) and invalid `main` signature (`NRQ2021`).
- `src/diagnosticDeclarations.js` with declaration placement, method body, visibility misuse and `main` passes; shared visibility and statement helpers in `src/diagnosticShared.js`.
- Five resource-scoped boolean settings, all default `true`: `nirqoba.diagnostics.enabled`, `nirqoba.diagnostics.structural`, `nirqoba.diagnostics.declaration`, `nirqoba.diagnostics.reference` and `nirqoba.diagnostics.showInformation`.
- Live configuration refresh: changing any diagnostic setting refreshes every open Nirqoba document immediately; disabling diagnostics clears Problems entries and skips parsing or caching for diagnostics.
- Per-option diagnostics cache in `src/documentState.js`: up to 32 normalized boolean combinations per document state, keyed by a five-bit option key, with the default result kept on `state.diagnostics`.
- 20 new malformed fixtures (30 malformed, 45 fixtures with 15 valid) covering every new rule and the warning/information severities.
- Unit tests for every new code, duplicate and conflict reporting, nested scopes, modifier combinations, generic and signature errors, incomplete states, cascade suppression, option filtering, cache isolation and invalidation, settings integration and manifest defaults.
- Three real-VS-Code Extension Host tests: live setting updates refreshing open documents, disabled diagnostics staying cleared across isolated documents, and providers/navigation remaining functional while diagnostics are disabled (12 total).
- `test/snapshots/v0.8.0-differential.json` with synthetic inputs exercising all 19 new codes at exact ranges and severities, plus `--write-v080` and `--check-v080` modes in `scripts/differential.js`.
- Extended `scripts/diagnostics-benchmark.js`: category breakdown, per-option timings, config-change refresh per uncached option set and a new-rules corpus.

### Changed

- `diagnoseIndex(index, options)` and `analyze(text, options)` accept normalized diagnostic options; disabling the master switch returns early, category toggles skip the corresponding passes and `showInformation: false` hides `NRQ1009` only.
- Duplicate top-level module declarations are excluded from the generic duplicate pass and reported as `NRQ2019` with the first module as related information.
- `src/extension.js` reads per-document `nirqoba.diagnostics.*` settings, registers a configuration-change listener and deletes collection entries when diagnostics are disabled.
- README, ARCHITECTURE, STATUS and TODO updated for 29 rules, settings, cache behavior, benchmarks and limitations; extension `NRQxxxx` codes are documented as independent of compiler diagnostic numbering.
- Unit suite grew from 173 to 199 tests across 16 files; Extension Host suite from 9 to 12 tests. All v0.7.0 tests and the v0.7.0 differential snapshot remain unchanged and passing.

### Validation

- `npm test`: 199/199 passing; Extension Host suite in VS Code 1.146.0: 12/12 passing.
- Candidate and final VSIX built, inspected, installed into isolated VS Code profiles and smoke-validated locally (activation, language, providers/navigation, new-rule diagnostics, live settings, disabled state and snippets).
- Benchmarks against `v0.7.0` recorded in ARCHITECTURE.md: index and parse unchanged; the default full diagnostics pass increases because more rules run (large 47.17 → 67.78 ms); cache refresh reuses the index (large 5.70 ms per uncached option set versus 60.66 ms cold open); cached-steady provider timing unchanged.
- Publisher `nirqoba` remains a local placeholder; nothing has been pushed, tagged remotely or published.

## [0.7.0] - 2026-12-24

Release-readiness update: grammar, standard-library data, snippets, fixtures, real Extension Host tests, automatic test discovery, CI and packaging metadata. The extension remains fully offline with no runtime dependencies.

### Added

- `icon.png` (128×128) derived from the Nirqoba brand gradient (`#1C4AC2` → `#5B35EC`), plus `icon`, `repository`, `bugs` and `homepage` manifest metadata.
- Grammar scopes for `propagate`, ranges (`..`, `..=`), `comptime`, `readonly`, `register`, `where`, `static_assert`, contextual `manual`/`managed` ownership modifiers and `managed<T>`/`manual<T>` memory types.
- Grammar highlighting for standard-library receivers `math3d`, `text_map`, `random` and `terminal`, including chained type-qualified calls for `random.Rng`, `terminal.Terminal` and `terminal.KeyEvent` only.
- Verified standard-library data for `math3d` (38 APIs), `text_map` (5), `random` (5), `Rng` (13), `terminal` (2), `Terminal` (15) and `KeyEvent` (6), plus types `Vec3`, `Vec4`, `Mat4`, `Rng`, `Terminal` and `KeyEvent`. Completion now exposes 151 entries and 27 modules; hover covers the new qualified APIs.
- 12 snippets (38 total): closures (`closurefn`, `closure`), generic function with `where` (`genericfn`), `comptime`, `register`, `ownedptr`, `borrowptr`, `reprc`, `channel`, `propagate`, `try` and `impldrop`.
- Fixture corpus expanded from 7 to 25 `.nrqba` files: 8 new valid programs covering closures, comments/literals, generics, nested declarations, ownership, standard-library usage, a realistic app and a 1,627-line stress file, plus 10 malformed files covering every diagnostic code. `test/fixtures.test.js` checks diagnostics, indexing and TextMate scopes.
- Real VS Code Extension Host test harness (`@vscode/test-electron`) and 9-test suite covering activation, providers, snippets, diagnostics lifecycle and document cache behavior; run with `npm run test:integration`.
- GitHub Actions workflow `.github/workflows/ci.yml`: unit tests on Node 22 and 24, Extension Host tests under `xvfb`, and VSIX packaging with required/forbidden content checks. No publishing, release automation or secrets.
- `test/release.test.js` guards release metadata, the icon, lockfile version alignment, VSIX exclusions and CI requirements.

### Changed

- `npm test` and `npm run test:unit` now discover all `test/*.test.js` files through `scripts/run-unit-tests.js` instead of a hand-maintained list in `package.json`.
- Differential testing records an intentional v0.7.0 baseline in `test/snapshots/v0.7.0-differential.json`; the v0.5.0 snapshot is preserved as historical reference.
- `.vscodeignore` excludes `docs/**` and `.vscode-test/**` in addition to tests, scripts, CI files and lockfiles.
- `package` script drops the `--allow-missing-repository` workaround now that repository metadata is present.
- Test suite expanded from 154 to 173 passing unit tests across 16 files; all existing tests are preserved.
- Documentation (README, ARCHITECTURE, STATUS, TODO) updated for the 0.7.0 surface and release process.

### Fixed

- Parser member scanning no longer loses alignment after nested braces inside a method body.
- Symbol indexing resolves `sizeof(T)` type arguments without crashing or shadowing outer types when a local declaration uses the same name.

### Validation

- `npm test`: 173/173 passing; Extension Host suite in VS Code 1.146.0: 9/9 passing.
- Final VSIX built with `npm run package`, inspected for required/forbidden contents, installed into an isolated VS Code profile and smoke-checked locally.
- Publisher `nirqoba` remains a local placeholder until a real Marketplace publisher ID is supplied; nothing has been pushed or published.

## [0.6.0] - 2026-12-16

### Added

- `src/documentState.js`, a versioned `WeakMap` per-document cache that stores one built symbol index and optional diagnostics. Numeric `document.version` is authoritative; unversioned documents compare current text.
- Explicit cache invalidation before change refreshes and on document close. Close also deletes the document's diagnostics collection entry; closed documents are not retained and there is no unbounded global cache.
- `diagnoseIndex(index)` in `src/diagnostics.js` so diagnostics run over an existing cached index without re-tokenizing or re-indexing.
- Optional cached-index completion context and local-type/import suggestions in `src/languageService.js`; the text-only path remains compatible.
- `scripts/performance-benchmark.js` for tokenization, parsing, indexing, definition, references, rename, structural diagnostics, symbol diagnostics, full diagnostics, completion context, completion entries and hover across six generated workloads.
- `scripts/cache-benchmark.js` for uncached versus cached provider sequences on medium and large documents.
- `scripts/differential.js` and `test/snapshots/v0.5.0-differential.json` to record exact v0.5.0 outputs and guard them with `test/differential.test.js`.
- `test/optimization.test.js` for scope/record lookup parity, tokenizer edge cases, parser field cleanup, cached completion parity and shared-index diagnostics.

### Changed

- The VS Code adapter now reuses the versioned per-document index and diagnostics for diagnostics, outline, definition, references, rename and cached completion. Diagnostics reproduce on save without reanalysis and clear on close.
- `src/symbolIndex.js` builds scope interval segments for binary-search `scopeAt` lookup, child/root name maps, sorted declaration selection records and shared duplicate groups.
- `src/parser.js` uses a boundary map for bracket matches instead of temporary `_open`/`_close` symbol fields, exposes `bracketMatches` for index reuse, and shares the tokenizer's code-token and match data with the symbol index.
- Parser and index scanning share local declaration and parameter type/binding passes; unused helper paths were removed.
- Diagnostic passes reuse shared duplicate groups and index lookups, with one `scopeAt` lookup for `self` and an `isAngleCloseRun` helper for angle-bracket runs.
- Version is now `0.6.0`.

### Performance

- `src/parser.js`: direct character-dispatch tokenizer with `indexOf` comment/literal scanning, first-character operator lookup, single-slice identifier values and exact CRLF/escape line tracking.
- `src/symbolIndex.js`: replaced full-tree `scopeAt` scans with interval segments, removed redundant reference sorting and parent-ambiguity walks while preserving source order, and reused precomputed name maps and declaration offsets.
- Paired five-round medians on a reproduced clean v0.5.0 baseline (same script and machine): large 18,001-line index construction fell from 260.97 ms to 30.19 ms and full diagnostics from 248.49 ms to 37.55 ms; medium full diagnostics fell from 11.82 ms to 5.04 ms; declaration-heavy full diagnostics fell from 23.43 ms to 5.90 ms.
- Cached provider sequence medians fell from 33.65 ms to 2.56 ms on medium (1,801 lines) and from 829.64 ms to 15.88 ms on large (9,001 lines); cached steady state was 0.049 ms and 0.279 ms. Structural diagnostics on large stayed effectively flat (2.33 ms to 2.36 ms); no speedup is claimed there.
- All 135 v0.5.0 tests remain unchanged and no diagnostics were removed, weakened or added.

### Validation

- 154 tests pass, including 19 new cache, differential and optimization tests; the exact v0.5.0 differential snapshot compares tokens, symbols, index records, navigation, rename edits, diagnostics, completion and hover with no differences.
- No runtime dependencies, network access, language server, compiler call, external process, background worker or telemetry added. Offline boundary tests include `src/documentState.js`.
- Candidate VSIX installed in an isolated VS Code 1.146.0 profile: broken fixture showed 5 diagnostics (`NRQ2003`, `NRQ2001`, `NRQ1004`, `NRQ3001`, `NRQ1001`), the valid fixture showed 0, closing the broken file cleared its diagnostics from 5 to 0, definition resolved `area` to line 56, references returned 2, symbols returned 15, `memory.` returned 11 completions including `allocate`, hover returned the bundled signature, and rename returned 2 edits.
- Large editor check on a generated 18,001-line, 400,433-byte document: 0 diagnostics before edits; definition, references, symbols, completion, hover and rename returned 1,000 references/edits and 2,001 top-level symbols; inserting a duplicate `compute_0` declaration produced `NRQ2001` in about 59 ms and reverting cleared it; cached definitions completed in a few milliseconds.

## [0.5.0] - 2026-12-14

### Added

- Local diagnostic engine in `src/diagnostics.js` with stable structural (`NRQ1001`-`NRQ1006`), declaration (`NRQ2001`-`NRQ2003`) and reference (`NRQ3001`) codes.
- Exact ranges and related information for delimiter errors, duplicate declarations and other detectable problems.
- Delimiter recovery that ignores comments and literals, reports only the deepest unclosed opener and suppresses cascading errors from one malformed construct.
- Same-scope duplicate detection that respects nested scopes and separate parents.
- `impl` header validation for a missing interface, `for` keyword or target type.
- Type alias validation for a missing `=` when the declaration is terminated.
- `self` validation outside class, struct, interface and `impl` methods.
- Native VS Code diagnostic collection with open, change, save and close lifecycle handling.
- Diagnostic tests for every code, exact ranges, nested delimiters, comments and literals, multiline declarations, duplicates, shadowing, qualified names, imports, unknown receivers, malformed input, cascading recovery, large files and lifecycle behaviour.
- `scripts/diagnostics-benchmark.js` with separate tokenization, parsing, index, structural, symbol and full-pass measurements for small, medium, large, deep, malformed and declaration-heavy fixtures.

### Changed

- The VS Code adapter now owns one diagnostic collection and four document lifecycle listeners in addition to the six existing providers: 11 subscriptions in total.
- The diagnostic implementation is split into a stable catalog, shared helpers, structural passes, declaration/reference passes and the public `diagnostics.js` orchestrator.
- Diagnostics are analysed synchronously from one shared parse and symbol index per pass. No timers, workers, debounce delays or caches were added.
- Existing open Nirqoba documents are analysed once at activation so diagnostics appear without requiring an edit.
- The manifest description and keywords now mention local diagnostics.
- Version is now `0.5.0`.

### Fixed

- A malformed declaration no longer produces a second unclosed-body diagnostic for the same damage.
- An unclosed generic list suppresses the downstream unclosed body report.
- A recovered mismatched delimiter no longer leaves a cascading unclosed outer delimiter.

### Validation

- 135 tests pass; all 97 v0.4.0 tests remain and were not weakened, and all 75 v0.3.0 tests also remain.
- No runtime dependencies, network access, language server, compiler call or external process.
- Isolated VS Code 1.146.0 with the candidate package: the broken fixture showed 5 diagnostics (`NRQ2003`, `NRQ2001`, `NRQ1004`, `NRQ3001`, `NRQ1001`), valid and incomplete fixtures showed 0, an external unclosed-struct edit changed the count to 1, restoring it returned to 0, and closing the document cleared its diagnostics.
- Real VS Code provider commands: definition resolved the `area` call to the declaration on line 56, references returned 2, document symbols returned 15, `memory.` returned 11 completions including `allocate`, hover returned the bundled signature, and rename returned 2 edits.
- Final 0.5.0 VSIX (`nirqoba-syntax-highlighter-0.5.0.vsix`, 20 files) installed in a fresh isolated VS Code 1.146.0 profile and repeated the same diagnostic and provider checks: broken fixture 5 diagnostics, valid fixture 0, definition line 56, 2 references, 15 symbols, 11 `memory.` completions, hover signature, 2 rename edits, and close clearing 5 diagnostics to 0.
- Final package validation is complete for version 0.5.0.

## [0.4.0] - 2026-12-14

### Added

- Document-scoped symbol index with declaration identity, parent scope, qualified names, visibility, ambiguity tracking and verified reference ranges.
- Go to Definition for local functions, methods, structs, classes, interfaces, enums, type aliases, modules, fields and enum variants.
- Find References for verified local declarations and usages, with optional declaration inclusion.
- Safe Rename Symbol for local functions, methods, types, fields and variants. Invalid, reserved, conflicting, shadowed and unresolved renames are rejected with a clear error.
- Context resolution for type positions, calls, qualified members, `self.` members and struct-literal field labels. Unresolved receivers return no result instead of a guess.
- Local type suggestions in type positions and imported-module suggestions after `import`, with duplicate labels removed.
- Navigation tests for every declaration family, references before and after declarations, nested shadowing, duplicates, qualified names, rename safety, malformed input and large files.
- `scripts/navigation-benchmark.js` for parsing, index construction and each provider operation.

### Changed

- The VS Code adapter now registers six providers: document symbols, completion, hover, definition, references and rename.
- Symbol records expose exact selection offsets in addition to line and character ranges.
- `parseDocument(text)` returns one tokenization for both symbols and navigation; `parseSymbols(text)` remains compatible.
- Rename checks comments, strings, unrelated identifiers, unresolved calls and members, same-scope conflicts and local shadowing before it generates edits.
- Version is now `0.4.0`.

### Validation

- 97 tests pass; all 75 v0.3.0 tests remain and were not weakened.
- Isolated VS Code 1.146.0: definition jumped from the call to the declaration, references listed two results, rename changed both the declaration and call, completion showed only the 11 `memory` APIs, and hover showed the bundled signature and example.
- No runtime dependencies, network access, language server, compiler call or external process.

## [0.3.0] - 2026-12-13

### Added

- Local tokenizer with source offsets, line/column data, comment masking, strings, character literals, escapes and multi-character operators.
- Structural parser with bracket matching, declaration hierarchy, exact declaration and selection ranges, multiline declarations, generics, qualified impl names, fields, enum variants and methods.
- Malformed-input recovery for unclosed blocks, incomplete declarations and generics, unterminated literals, empty files, deep nesting and large files.
- Syntax-aware completion contexts for `import`, `let`/`var`/`const`, type positions, generic argument lists, known module members, unknown member access and `self.` members.
- Bundled hover signatures, examples and usage notes for common control flow and standard-library entries.
- Qualified hover lookup such as `memory.allocate`.
- Parser, malformed-input, hierarchy, range, context and member tests; 75 tests pass.
- `ARCHITECTURE.md` and `scripts/benchmark.js`.

### Changed

- Replaced the line-based structure scanner with a tokenizer plus token-level structural parser.
- Split the runtime into `parser.js`, `languageData.js`, `languageService.js` and the thin `extension.js` adapter.
- Completion now filters suggestions by syntactic context instead of always returning every entry.
- Hover now renders signatures and examples as Markdown code blocks.
- Version is now `0.3.0`.

### Fixed

- Braces and declaration keywords inside comments and literals no longer corrupt outline ranges.
- Methods in `impl` blocks now attach to the impl instead of becoming top-level declarations.
- Generic fields with commas inside `<...>` are recognised.
- Incomplete declarations no longer swallow the following declaration's body.

## [0.2.0] - 2026-12-13

### Added

- Offline document symbols and outline navigation for modules, functions, structs, classes, enums, interfaces, type aliases, impls, fields, enum variants and methods.
- Static completion for keywords, types, built-in functions and standard modules.
- Hover help from bundled local documentation.
- Tests for activation without network access, local providers, dependency boundaries and packaged runtime resources.

### Changed

- The extension is now fully offline. It has no language server, no LSP client, no compiler dependency, no external process and no network calls.
- The manifest now has a local extension entry point and activates only for the `nirqoba` language.
- The VSIX includes the local runtime modules and excludes tests, scripts and context documents.

## [0.1.0] - 2026-12-13

### Added

- Nirqoba language registration: ID `nirqoba`, `.nrqba` files, `source.nrqba` scope.
- TextMate grammar for comments, strings, characters, numbers, declarations, keywords, types, built-ins, operators and punctuation.
- Language configuration for comments, brackets, auto-closing, surrounding pairs, indentation, folding and block-comment continuation.
- Snippets for functions, modules, imports, types, control flow, async tasks, error handling, variables, pointers, FFI and documentation comments.
- Grammar, manifest, editor-configuration, scope and snippet tests.
- VSIX packaging configuration.

### Fixed grammar defects

- Quoted import paths and import aliases are now highlighted. Previously only dotted module names matched.
- `extern`, `static` and `register` no longer share the visibility scope. They now use modifier scopes that match their role.
- Escape handling now matches the language reference in both string and character literals: `\'` works in strings and `\"` works in characters.
- Qualified standard-library calls now include `list`, `hashmap`, `set`, `math` and `option`.
- Generic type paths such as `list.List<int>` are no longer treated as function calls.
- Compound operators are matched before their single-character prefixes; this order is covered by tests.
