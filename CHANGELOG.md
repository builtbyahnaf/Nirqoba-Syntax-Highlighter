# Change Log

All notable changes to the Nirqoba VS Code extension are recorded here.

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
