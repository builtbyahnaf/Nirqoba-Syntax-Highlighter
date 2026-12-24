# Change Log

All notable changes to the Nirqoba VS Code extension are recorded here.

## [0.10.0] - 2026-12-25 (Advanced Editor Experience & Structural Intelligence)

Feature release on top of `v0.9.5`: theme-aware keyword scope distinctions, a `.nrqba` file logo, parser-derived semantic tokens, a conservative token-preserving formatter, structural signature help, folding and selection ranges, scope-aware completion, local hover and definition, three resource-scoped editor settings, eight synthetic theme fixtures, five editor fixtures and a same-session editor benchmark against `v0.9.5`. The extension remains fully offline with no language server, compiler call, network, telemetry, background service or runtime dependency. All 30 diagnostics, seven quick-fix relationships, five diagnostic settings, 38 snippets, 47 earlier fixtures and four differential snapshots are preserved.

### Added

- **Shared structure layer** `src/structure.js` over the cached parser index: `structureOf`/`ensureStructure`, header bounds, parameter lists, generic parameter lists with exact ranges, prefix modifiers, collapsed signatures, brace depths, local binding and parameter resolution with declaration order/depth/shadowing, generic resolution, call detection with nested parentheses/brackets/generics/incomplete calls, and statement bounds. Cached lazily on `index.structure` and `index.braceDepths`.
- **Parser-derived semantic tokens** `src/semanticTokens.js` and provider: legend token types `namespace`, `type`, `class`, `enum`, `interface`, `struct`, `typeParameter`, `parameter`, `variable`, `property`, `enumMember`, `function`, `method`; modifiers `declaration`, `readonly`, `static`, `defaultLibrary`. Classifies declarations and verified references from index records, scope-resolved locals/parameters/generics and bundled verified data, with standard five-field delta encoding, caching on `index.semanticTokens`, no keyword or modifier keyword token types, multi-line token skipping, and TextMate fallback. Controlled by `nirqoba.semanticHighlighting.enabled`.
- **Conservative token-preserving formatter** `src/formatter.js`: line-based indentation from brace/paren depth, safe inter-token spacing, generic angle runs kept tight, strings/character literals/comments verbatim, multiline token lines untouched, CRLF preserved, `?`/`:` gap presence preserved, no comma/semicolon guessing or line splitting/joining, idempotent output, structural-unsafe bailout (unterminated comment/literal or unbalanced `()`, `[]`, `{}` returns the source unchanged), whole-document `formatDocument`, isolated-edit `formatRange` and `formatOnType` only for `}` and newline. Registered as document, range and on-type formatting providers.
- **Structural signature help** `src/signatureHelp.js` and provider: local function/method declarations, `self.` members in classes, structs, interfaces and indexed trait-style impls, a unique non-shadowed local type receiver with exactly one non-ambiguous method, and documented built-in functions/member APIs only. Nested parentheses and commas advance the active parameter; incomplete calls resolve with a provisional closer; zero-parameter signatures return one signature; no overload sets, invented types or invented documentation; shadowed, duplicate, ambiguous, unresolved, local-variable-receiver and undocumented callees (including `input`) return no signature.
- **Folding and selection ranges** `src/foldingRanges.js` and `src/selectionRanges.js`: cached deduction of declaration headers to closing brace or terminator, multiline block comments and contiguous import groups; selection chains from nearest token through statement, enclosing declarations/brackets to full document, strictly nested and recomputed per request.
- **Scope-aware completion, local hover and local definition:** completion adds in-scope fields/methods of enclosing scopes, parameters, generic parameters, prior `let`/`var`/`const` bindings and document functions alongside bundled entries (bundled label wins duplicate-label collision; adapter `sortText` groups locals and members first, then generics, local types, local functions, modules, types, remaining entries); type positions add in-scope generics and local types; `self.` lists enclosing container members; an identifier receiver uses bundled members if known, otherwise parsed members of a local type record when not shadowed; no receiver type inference. Hover shows local kind/signature for parameters, bindings, generics, `self.` members and locally resolved declarations. Definition resolves local bindings, parameters and generic parameters. Completion obtains analysis on demand.
- **Theme-aware highlighting scopes** in `syntaxes/nirqoba.tmLanguage.json`: operational keywords use `keyword.control.*`, access modifiers use `entity.name.type.visibility.nirqoba`, binding keywords use `variable.other.binding.nirqoba`, and ownership/pointer keywords use `variable.other.ownership.nirqoba`; `static`, `register`, `comptime`, `readonly`, `extern`, calling-convention keywords and `resource` remain `storage.modifier.*`. `package.json` contributes no palette or token color overrides, so external themes control the colors.
- **Nirqoba file logo** `icons/nirqoba-file.png` (32x32 PNG, 2,684 bytes) declared as the `nirqoba` language icon.
- **Three editor settings**, all resource-scoped: `nirqoba.semanticHighlighting.enabled` (boolean, default `true`), `nirqoba.format.indentWidth` (integer 1 to 8, default `4`) and `nirqoba.format.useTabs` (boolean, default `false`). Semantic setting changes refresh tokens live; disabling returns no tokens without analysing; format settings are read on every request.
- **Test fixtures and coverage:** 5 editor fixtures under `test/fixtures/editor/` (`editor_showcase`, `editor_formatting` with expected snapshot, `editor_incomplete`, `editor_malformed`), 8 synthetic external-theme fixtures under `test/fixtures/themes/` plus README, 10 new unit test files and 11 new Extension Host tests.
- **Benchmark and hygiene tooling:** `scripts/editor-benchmark.js` (`npm run bench:editor`, baseline via `NIRQOBA_BENCH_ROOT`, JSON via `NIRQOBA_BENCH_JSON_PATH`); `test/textHygiene.test.js` scanning source, resources, fixtures and docs for em/en dashes and mojibake plus plain-ASCII hover separators.

### Changed

- `src/extension.js` now registers 14 providers (previous seven plus semantic tokens, document/range/on-type formatting, signature help, folding ranges and selection ranges), five workspace listeners, the diagnostic collection and a semantic tokens change emitter, for 21 subscriptions. Edits refresh semantic tokens only when the setting is enabled; configuration changes affecting semantic highlighting fire the emitter; disabling takes effect on the next request; format settings need no listener.
- `src/languageService.js` completion consumes the structure layer; trailing type contexts such as `let T ` are classified before declaration branches; generic entries carry exact `range` values.
- `package.json` / `package-lock.json` version `0.10.0`; manifest contributes the three editor settings and the language icon.
- README, ARCHITECTURE, STATUS, TODO and CHANGELOG updated for 0.10.0.
- The 0.9.5 unit suite is preserved unmodified (234 tests across 17 files); the new scope-aware completion tests live in `test/languageServiceScopes.test.js`, and the 0.9.5 surface (30 diagnostics, seven quick-fix relationships, five diagnostic settings, 38 snippets, 47 earlier fixtures, four differential snapshots) is unchanged.

### Fixed

- Hover, definition and completion normalize incoming positions by wrapping plain `{ line, character }` objects in real `vscode.Position` instances before strict `TextDocument.offsetAt`.
- Structure layer selects the nearest shadowing local binding, includes `range` on indexed generic parameters, detects calls at argument/comma/empty-call/nested-call boundaries, resolves `self.` receivers in indexed impls and ignores later local bindings that would hide an earlier call target.
- Formatter preserves CRLF, ambiguous `?`/`:` spacing and unbalanced documents; local type receiver completion no longer misclassifies trailing type contexts.
- Removed em dashes from source, hover Markdown and documentation; hover separators are plain ASCII.

### Performance

- Same-session `scripts/editor-benchmark.js` against a clean `v0.9.5` worktree (Windows, Node v24.22.1, median of 5 rounds): small/large parse 0.09/4.08 -> 0.13/4.76 ms; index 0.23/8.59 -> 0.32/8.25 ms; cached completion 0.01/0.14 -> 0.01/0.19 ms; shared rapid-edit median/average 9.72/11.39 -> 9.66/11.13 ms (v0.10.0 analysis plus editor providers 20.24/22.20 ms); uncached/cached diagnostic option sets on the large index 0.30/0.002 -> 0.32/0.002 ms; invalidation 0.145 -> 0.231 ms. Across 120 opened/closed documents, both versions cached 120 while open and 0 after close with +0.01 MB retained heap delta after forced GC; v0.10.0 computed 33,840 semantic tokens and 3,120 folding ranges for those documents while open.
- v0.10.0 editor providers: semantic tokens small cold index/first/repeat 0.17/0.20/0.01 ms (282 tokens), large 7.60/11.51/0.27 ms (10,210 tokens); signature help small 0.17/0.05/0.0018 ms (`arg 1`), large warm 0.0004 ms, typing 4 positions 0.0013 ms per position; folding small 0.24/0.14/0.001 ms (26 ranges), large 7.80/2.92/0.013 ms (902 ranges); selection small 0.014 ms per position, large 0.503 ms per position (4 positions), warm large request 2.01 ms; formatting small 0.16 ms, large 5.37 ms, 12-line range of large 4.13 ms, on-type nested brace 0.112 ms (1 edit). Re-enabling semantic highlighting on the diagnostics-warmed large index returns the first token request in 9.80 ms.
- Repeated warm small-document batches (median per request): semantic tokens 0.006 ms, format 0.137 ms, signature 0.001 ms, folding 0.001 ms, selection 0.013 ms; combined hot path 0.158 ms. Shared path differences are within run-to-run noise; complete methodology and tables are in `ARCHITECTURE.md`.

### Validation

- `npm test`: **305/305 passing across 27 files** (234 preserved v0.9.5 tests plus 71 added). All four differential snapshots remain unchanged and passing; `test/offline.test.js` audits every runtime module.
- Real Extension Host suite: **26/26 passing** on Windows against VS Code **1.85.0** (declared minimum, isolated downloaded build) and VS Code **1.146.0** (current stable); the 15 earlier tests are preserved and 11 editor tests were added. On 1.146.0 closing a file tab leaves the document in `workspace.textDocuments` and does not fire close events, so the helper waits for tab closure for file documents and close events only for untitled documents; all cache-clear and diagnostics-close assertions still use untitled documents that close normally. Linux and macOS were not executed locally; remote CI was not run.
- Editor benchmark: same-session comparison against clean `v0.9.5` worktree as summarized above.
- Packaging: `nirqoba-syntax-highlighter-0.10.0.vsix` has **30 runtime-only entries** (the 23 v0.9.5 entries plus `icons/nirqoba-file.png` and six new `src/*.js` modules: `structure`, `semanticTokens`, `formatter`, `signatureHelp`, `foldingRanges`, `selectionRanges`; no tests, benchmarks, dev scripts, docs, CI, lockfile, `node_modules` or local artifacts), **124,130 bytes**, SHA-256 `C1C3C72BF9813B509D35C39987EB3CA6AC49E4C67A95F1437A5C03693AA4758D`. It was installed as `nirqoba.nirqoba-syntax-highlighter@0.10.0` into a fresh isolated profile and passed **10/10 installed-package smoke checks** on VS Code 1.146.0: activation/version 0.10.0 with language, icon and editor-settings manifest, preserved symbols/completion/hover/navigation, semantic tokens legend/data and live disable, document/range/on-type formatting with live indentation settings, signature help/folding/selection ranges, scope-aware completion plus local hover and definition, v0.8.0 diagnostics codes and severities, NRQ1018 with real quick-fix application and immediate refresh, live diagnostic settings with disabled mode, and snippet expansion. Full status is in `docs/STATUS.md`.

### Known limitations

- Document-scoped, syntax-only analysis; no receiver/type inference, import or workspace resolution, overloads, compile-time validation or incremental parsing. Inherent `impl Box {` blocks are not indexed as impl scopes, so their members are not resolved through `self.` or duplicate-resolved for signatures.
- Formatter is line-based and conservative: no line wrapping/splitting/joining, literal/comment rewriting or comma/semicolon guessing; unsafe documents are left untouched; range formatting tokenizes/depth-analyses the whole document; on-type formatting reacts only to `}` and newline.
- Semantic tokens leave import-alias member calls to TextMate and never classify keyword tokens; themes that map all types/modifiers to one color cannot show distinctions. The file icon display depends on the active file icon theme and was not visually verified.
- Selection ranges are recomputed per request (about 0.5 ms per position on the 6,310-line benchmark file); folding ranges and semantic tokens are cached on the index. An unclosed multiline block comment still folds to its consumed end.
- Signature help returns no result for `input`, local-variable receivers, shadowed/duplicate/ambiguous/unresolved callees or undocumented built-ins. Completion has no member menu for ordinary local-variable receivers.
- Linux/macOS runtime testing, remote CI confirmation, a real Marketplace publisher identity and publication remain external/unperformed; `publisher` is still the placeholder `nirqoba`.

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
  - Structural `NRQ1007`-`NRQ1017`: reserved `trait` (`NRQ1007`), conflicting visibility modifiers (`NRQ1008`), duplicate visibility modifiers (`NRQ1009`, information), malformed generic parameter lists (`NRQ1010`), duplicate generic parameters (`NRQ1011`), malformed function signatures and parameter lists (`NRQ1012`), duplicate parameters (`NRQ1013`), invalid `register` placement (`NRQ1014`), invalid `mut` placement (`NRQ1015`), invalid `borrow` qualifier (`NRQ1016`) and conflicting ownership qualifiers (`NRQ1017`).
  - Declaration `NRQ2014`-`NRQ2021`: visibility modifier misuse (`NRQ2014`), interface method bodies (`NRQ2015`), missing method bodies (`NRQ2016`), `module` outside top level (`NRQ2017`), `import` outside top level (`NRQ2018`), duplicate top-level module declaration (`NRQ2019`, replaces `NRQ2001` for modules), import after top-level declaration (`NRQ2020`, warning) and invalid `main` signature (`NRQ2021`).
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
