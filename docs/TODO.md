# TODO - Audit Follow-ups

Derived from `docs/STATUS.md` (updated through the 0.10.0 release). IDs match the gaps in `STATUS.md`.

## P0 - Release readiness

- [x] **A1 Icon** - Add `icon.png` (128x128) using the Nirqoba brand gradient and `"icon": "icon.png"` in `package.json`. Guarded by `test/release.test.js`. A separate 32x32 language file logo `icons/nirqoba-file.png` was added in 0.10.0 and is declared under the `nirqoba` language contribution.
- [ ] **A2 Publisher** - Set `publisher` to the real Marketplace publisher ID (requires the external account / `vsce create-publisher`). Current value `nirqoba` is a documented local placeholder.
- [x] **A3 Metadata** - Add `repository`, `bugs`, `homepage` URLs; drop `--allow-missing-repository` from the package script.
- [x] **A4 CI** - Add `.github/workflows/ci.yml` running unit tests on Node 22/24, real Extension Host tests under `xvfb`, and VSIX packaging with required/forbidden content checks. No release automation, publishing or secrets. Remote run awaits an authorized push/PR.
- [x] **A5 Tag** - Annotated local tags `v0.7.0`, `v0.8.0`, `v0.9.0`, `v0.9.5` and `v0.10.0` exist at their release commits; none has been pushed.
- [x] **A6 `.vscodeignore`** - Exclude `docs/**`, `ARCHITECTURE.md`, `.vscode-test/**` and development metadata; verified against the actual VSIX and CI checks.
- [x] Rebuild the final 0.10.0 VSIX, inspect contents, install in an isolated VS Code profile and run installed-package smoke checks; record exact byte size, SHA-256 and smoke details in `CHANGELOG.md` and `docs/STATUS.md`. Final artifact: 30 runtime-only entries, 124,130 bytes, SHA-256 `C1C3C72BF9813B509D35C39987EB3CA6AC49E4C67A95F1437A5C03693AA4758D`; installed as `nirqoba.nirqoba-syntax-highlighter@0.10.0` into a fresh isolated profile and 10/10 installed-package smoke checks passed on VS Code 1.146.0.

## P1 - Coverage hardening (completed in 0.7.0)

- [x] **B1 Ownership modifiers in grammar** - `manual`/`managed` ownership scopes, `managed<T>`/`manual<T>` memory types, `comptime`, `readonly`, `register` and `where` scopes; covered by scope tests.
- [x] **B2 Qualified-call receivers in grammar** - Added `math3d`, `text_map`, `random`, `terminal`; chained type-qualified calls restricted to `random.Rng`, `terminal.Terminal`, `terminal.KeyEvent`, with a negative test for local receivers. 0.10.0 keeps those scopes and adds theme-aware keyword groups.
- [x] **B3 Bundled data** - Added verified member/signature entries for `math3d`, `text_map`, `random`, `Rng`, `terminal`, `Terminal` and `KeyEvent`, plus their types; no APIs invented. Completion has 151 entries / 27 modules / 126 member APIs.
- [x] **B4 Snippets** - Added 12 snippets (closures, generic + `where`, `comptime`, `register`, ownership pointers, `@repr(C)`, channel, propagation, `?`, `Drop`); total 38 prefixes, validated by unit tests and real Extension Host snippet insertion.

## P1 - Diagnostic intelligence and configuration (completed in 0.8.0)

- [x] **B5 Diagnostics expansion** - Added 19 locally provable rules with catalog entries, exact-range tests, fixtures and README/ARCHITECTURE documentation:
  - Structural `NRQ1007`-`NRQ1017`: reserved `trait`, conflicting visibility, duplicate visibility (information), malformed generic parameter lists, duplicate generic parameters, malformed function signatures/missing parameter list, duplicate parameters, invalid `register` placement, invalid `mut` placement, invalid `borrow` qualifier, conflicting ownership qualifiers.
  - Declaration `NRQ2014`-`NRQ2021`: visibility misuse, interface method body, missing method body, `module` outside top level, `import` outside top level, duplicate module declaration (replaces `NRQ2001` for modules and suppresses cascade), import after top-level declaration (warning), invalid `main` signature.
- [x] **B7 Fixtures** - Expanded to 45 files in 0.8.0 (later 47 in 0.9.0, 52 in 0.10.0 with five editor fixtures) covering every diagnostic code including warning and information severities with diagnostics, indexing and scope assertions.
- [x] **C1 Extension Host experiments** - Expanded from 9 to 12 tests in 0.8.0 (15 in 0.9.0, 26 in 0.10.0).
- [x] **C4 Optional settings** - Added the five resource-scoped boolean settings, all default `true` (`nirqoba.diagnostics.enabled`, `.structural`, `.declaration`, `.reference`, `.showInformation`), with live refresh of open documents, complete clearing when disabled and immediate selective updates. Every setting is documented in README/ARCHITECTURE. 0.10.0 adds three separate editor settings without changing these five.
- [x] **Diagnostics caching** - Added a bounded per-option cache (up to 32 normalized boolean combinations per document state) keyed by a five-bit option key, with correct invalidation on edit/close and per-document isolation. Default-option results remain on `state.diagnostics`.
- [x] **Benchmarking** - Extended `scripts/diagnostics-benchmark.js` with comparisons, category breakdowns, per-option timings, config-change refresh and a new-rules corpus.
- [x] **Differential snapshot** - Preserved `v0.7.0-differential.json` unchanged and added `v0.8.0-differential.json` plus `--write-v080`/`--check-v080` modes covering all 19 new codes.
- [x] **Offline audit** - Runtime files audited; no LSP, compiler, external executable, network, telemetry, background service or runtime dependency added.

## P1 - Precision, quick fixes and performance (completed in 0.9.0)

- [x] **Diagnostic precision audit** - Audited all 29 existing rules against the language references; fixed `NRQ1006` false positives on `fn(...)` types inside generic lists and missed unclosed generics on visibility-prefixed declarations (e.g. `public impl<T`); stopped treating single-qualifier member accesses (`foo.register`, `.mut`, `.borrow`, `.owned`) as misplaced keywords; preserved every existing code and meaning.
- [x] **New locally provable rule `NRQ1018`** - Unterminated block comment reported over the exact comment token range; block comments remain non-nesting (`/**/` valid, `/*/` unterminated). Catalog now has 30 codes.
- [x] **Safe quick fixes** - Added `src/quickFixes.js` and a `CodeActionProvider` with deterministic minimal edits for `NRQ1007` (signature-only trait -> interface), `NRQ1008`/`NRQ1009`/`NRQ2014` (remove visibility modifier), `NRQ1012` (remove unexpected comma or insert `()`), `NRQ1014` (swap `var`/`let` and `register`), and `NRQ1017` (remove later ownership qualifier). Unsupported/ambiguous diagnostics yield no action; context diagnostics are filtered by range and live settings; edits refresh diagnostics immediately.
- [x] **Cached diagnostic scans** - Added per-index `WeakMap` caches for token facts and visibility contexts, indexed occurrence lists (keywords, declaration keywords, brackets, comments, literals), sweep/stack visibility context evaluation and depth filtering for module/import rules. Large prebuilt-index default diagnostics fell from 11.669 ms to 2.269 ms (~81%) against v0.8.0; config refresh 4.528 -> 0.844 ms.
- [x] **Quick-fix performance** - Line-start binary-search offset mapping and empty-diagnostics fast return; adversarial quick-fix construction under 1 ms.
- [x] **Coverage** - Preserved all 199 unit and 12 Extension Host baseline tests; added unit tests for `NRQ1018` boundaries/CRLF, precision fixes, every quick-fix relationship with exact resulting text, overlapping/adjacent edits, nested scopes, multiline constructs, comments/strings, offset mapping, convergence, large diagnostic-heavy documents, range/setting filtering, cache reuse and the new fixtures; Extension Host suite expanded to 15 tests.
- [x] **Fixtures, snapshots, benchmarks** - Fixtures expanded to 47 (16 valid, 31 malformed); added `v0.9.0-differential.json` (10 synthetic cases, 148,729 bytes) with `--write-v090`/`--check-v090`; added adversarial generic/visibility/malformed/quick-fix benchmark corpora and quick-fix construction table; captured same-session v0.8.0 comparisons.
- [x] **Docs** - Updated README, CHANGELOG, ARCHITECTURE, STATUS and TODO for 0.9.0; documented limitation that missing-semicolon and `register` binding restrictions are not implemented.

## P1 - Stabilization, compatibility and final QA (completed in 0.9.5 RC)

- [x] **Full implementation audit** - Audited parser, symbol index, diagnostics, quick fixes, cache invalidation, settings, provider lifecycle, grammar, snippets and docs; fixed every reproducible bug found without changing the 30-code/seven-fix/five-setting surface.
- [x] **CRLF escaped string continuations** - Correct line/column tracking for `\r\n` after `\` in strings; exact-position regression test.
- [x] **Mismatch-safe bracket matching** - Single nesting stack pairs matching openers on mismatch, recovers abandoned inner openers and ignores stray closers without cross-type pairing while preserving outer braces; regression test and existing snapshot compatibility.
- [x] **Nested generic `NRQ2003`** - Repeated `>` closers now reduce generic depth by token length; regression test for `Foo<Bar<Baz>>` and valid control.
- [x] **Deep-nesting stack safety** - Iterative symbol sort/container/member traversal, index record/taint walks, language-service container/type walks, document-symbol conversion; struct-member matched-brace skipping; lazy max-heap scope segments. 5,000 and 12,000 nested structs parse/index/analyze; 4,000-level parser/index and 2,000-level document-symbol regressions.
- [x] **Visibility lookup performance** - Binary search over sorted token starts for declaration end; large prebuilt symbol diagnostics 0.83 ms -> 0.17 ms.
- [x] **Compatibility** - Extension Host suite 15/15 on Windows VS Code 1.85.0 (declared minimum) and 1.146.0 (current stable); static API/runtime audit for 1.85 compatibility. Linux/macOS not executed locally and explicitly reported unverified.
- [x] **Benchmarks** - Re-ran all existing scripts plus added `scripts/stabilization-benchmark.js` (`npm run bench:stabilization`) against a clean `v0.9.0` worktree in one session; covered small/medium/large/deep/malformed/declaration-heavy, adversarial deep nesting and long malformed input, cold vs cached requests, cold activation, rapid versioned edits, repeated open/close and retained heap with forced GC, config refresh. No actionable regression; deep crash fixed.
- [x] **Tests and snapshots** - All 228 previous unit tests and 15 Extension Host tests preserved; six regression tests added (234 total); v0.7.0/v0.8.0/v0.9.0 differential snapshots unchanged and passing.
- [x] **Metadata, package and smoke** - Version bumped to `0.9.5` in manifest/lockfile, docs updated as release candidate, VSIX inspected for required/forbidden contents, installed into a fresh isolated profile and smoke-tested; exact metrics recorded in CHANGELOG/STATUS.
- [x] **Git hygiene** - Meaningful conventional commits only, no AI attribution or `Co-authored-by`, clean tree, annotated local `v0.9.5` tag; no push/publish/remote changes.

## P1 - Advanced editor experience and structural intelligence (completed in 0.10.0)

- [x] **Theme-aware highlighting and palette neutrality** - Operational keywords, access modifiers, binding keywords and ownership/pointer keywords use distinct theme-aware scopes without hardcoded palette overrides; storage modifier keywords unchanged; 8 synthetic theme fixtures and scope tests verify 13/13 distinct colors across the surveyed fixture set.
- [x] **`.nrqba` file logo and text hygiene** - Added `icons/nirqoba-file.png` (32x32 PNG, 2,684 bytes) as the language icon; removed em dashes from source, hover Markdown and docs; `test/textHygiene.test.js` guards em/en dashes, mojibake and ASCII hover separators.
- [x] **Shared structure layer** - Added `src/structure.js` with cached headers, parameters, generics with exact ranges, modifiers, signatures, brace depths, local/generic resolution, call contexts and statement bounds; 9 structure tests.
- [x] **Semantic tokens** - Added `src/semanticTokens.js` and provider with the 13-type/4-modifier legend, parser-derived declarations/references, scoped locals/parameters/generics, built-in markers, delta encoding, per-index caching, TextMate fallback and live disable; 7 semantic tests plus real Extension Host legend/data and live-toggle tests.
- [x] **Conservative formatter** - Added `src/formatter.js` and document/range/on-type providers with indentation from depth, safe spacing, verbatim literals/comments, CRLF preservation, unsafe-document bailout, isolated range edits, brace/newline on-type only, idempotence, and live `indentWidth` (1 to 8, default 4) and `useTabs` settings; 11 formatter tests, fixture snapshot and Extension Host tests.
- [x] **Signature help** - Added `src/signatureHelp.js` and provider for local functions/methods, `self.` members, unique local type receivers and documented built-ins only, with nested-parenthesis active parameter tracking, incomplete-call handling and documented ambiguity/shadowing refusals; 5 signature tests and Extension Host test.
- [x] **Folding and selection ranges** - Added `src/foldingRanges.js` (declarations, multiline block comments, contiguous imports; cached; 5 tests) and `src/selectionRanges.js` (strictly nested chains; recomputed; 4 tests) with providers and Extension Host tests.
- [x] **Completion, local hover and definition** - Scope-aware locals/parameters/generics/document functions, `self.` members, parsed members of a matching local type receiver (no receiver inference), on-demand analysis in the completion provider, local hover and definition for locals/parameters/generics, real `vscode.Position` normalization; scope tests in `test/languageServiceScopes.test.js`, original `test/languageService.test.js` preserved unmodified, and Extension Host tests.
- [x] **Settings and lifecycle wiring** - Three resource-scoped editor settings (`nirqoba.semanticHighlighting.enabled`, `nirqoba.format.indentWidth`, `nirqoba.format.useTabs`), 14 providers/21 subscriptions, semantic emitter refresh on edits/config changes when enabled, shape-safe disable path, cleanup on edit/close; 35 extension unit tests.
- [x] **Fixtures and tests** - 52 `.nrqba` fixtures (47 earlier unchanged + 5 editor fixtures including expected formatting snapshot), 8 theme fixtures, **305/305 unit tests across 27 files** (all 234 v0.9.5 tests preserved plus 71 added) and **26/26 Extension Host tests** on Windows VS Code 1.85.0 and 1.146.0. All four differential snapshots unchanged.
- [x] **Editor benchmark and docs** - Added `scripts/editor-benchmark.js` (`npm run bench:editor`) with a clean `v0.9.5` baseline mode and JSON output; captured same-session shared, provider, typing, folding, selection, formatting, repeated-batch, rapid-edit, config-refresh, invalidation and open/close cleanup metrics; documented methodology, tables and limitations in README, ARCHITECTURE, CHANGELOG, STATUS and TODO.
- [x] **Metadata and packaging** - Version bumped to `0.10.0` in `package.json` and `package-lock.json`; manifest contributes the icon and three validated editor settings; final VSIX contains 30 runtime-only entries, 124,130 bytes, SHA-256 `C1C3C72BF9813B509D35C39987EB3CA6AC49E4C67A95F1437A5C03693AA4758D`; installed into a fresh isolated profile and 10/10 installed-package smoke checks passed on VS Code 1.146.0.
- [x] **Git hygiene** - Meaningful conventional commits only, no AI attribution or `Co-authored-by`, clean tree, annotated local `v0.10.0` tag; no push/publish/remote changes.

## P2 - Future diagnostics expansion (not part of 0.9.0 through 0.10.0)

- [ ] **B5 follow-ups** - Remaining locally provable candidates (investigated in 0.9.0 and deliberately deferred because the offline parser cannot prove them reliably today):
  - missing `;` at end of a statement that requires one (careful with `}`-terminated declarations and `match` expressions);
  - `register` binding with `&` or captured by an escaping closure;
  - additional placement/declaration checks only where the language reference makes them unambiguous.
- [ ] Type, borrow and ownership checking, unknown-identifier/member analysis, compiler-backed semantics, cross-file/import resolution and workspace intelligence remain out of scope unless deliberately scheduled.
- [ ] For every new code or fix: add catalog entry, exact-range tests (and exact resulting text for fixes), fixtures, README/ARCHITECTURE updates, and intentionally refresh the differential baseline without weakening prior comparisons.
- [ ] Finer-grained diagnostic settings (per-code toggles/severity overrides) only if requested; diagnostic settings remain the same five booleans, and editor settings are semantic highlighting on/off plus formatter indentation width and tabs/spaces.

## P3 - Tooling / optional work

- [x] **C2 Test discovery** - `scripts/run-unit-tests.js` discovers every `test/*.test.js`, spawns `node --test`, and exits nonzero on failure. `npm test` / `npm run test:unit` use it.
- [x] Update README/ARCHITECTURE/CHANGELOG/STATUS/TODO and bump version through `0.9.0`, `0.9.5` and now `0.10.0`.
- [x] **Editor benchmark tooling** - `scripts/editor-benchmark.js` with `NIRQOBA_BENCH_ROOT`, `NIRQOBA_BENCH_JSON_PATH` and `NIRQOBA_BENCH_ROUNDS`, exposed as `npm run bench:editor`.
- [ ] Optional future work, only if deliberately scheduled and still within the offline single-file boundary: receiver/type inference from explicit local type annotations, incremental parsing, formatter line splitting/joining, documented signature extensions beyond verified standard-library data, and additional theme-aware grammar refinements. None is required for 0.10.0.

## External / authorization-required steps

- [ ] Push `main` and tags `v0.7.0`/`v0.8.0`/`v0.9.0`/`v0.9.5`/`v0.10.0`, then confirm the CI workflow is green on GitHub.
- [ ] Publish to the VS Code Marketplace after supplying the real publisher identity and explicitly authorizing publication.

## Explicitly out of scope (by design - do not treat as defects)

- Language server / LSP, compiler invocation, network, background process/worker/timer, telemetry, runtime dependencies or external formatter services.
- Workspace symbols, cross-file or import resolution, arbitrary receiver/type inference, overload resolution and compiler-backed symbol tables.
- Compiler-equivalent diagnostic semantics or compiler diagnostic numbering (extension `NRQxxxx` codes are independent).
- Guessing fixes for ambiguous or unsupported diagnostics.
- Incremental parsing (whole-document rebuild on edit is documented and benchmarked).
- Block comment nesting, `record`/`union` constructs (not in language), rename of modules and impl blocks.
- Formatter line wrapping/splitting/joining, literal or comment rewriting, comma/semicolon insertion/removal or semicolon guessing.
- Semantic token types for keywords or storage-modifier keywords; invented types, receiver resolution or documentation.
- Complete compiler-equivalent diagnostics or a generated full standard-library table.

## Definition of done (v0.10.0 local release)

1. P0 local items complete; final VSIX built, inspected (30 runtime-only entries), installed into a fresh isolated profile and smoke-validated (10/10 on VS Code 1.146.0), with exact byte size (124,130 bytes), SHA-256 (`C1C3C72BF9813B509D35C39987EB3CA6AC49E4C67A95F1437A5C03693AA4758D`) and results recorded in `CHANGELOG.md` and `docs/STATUS.md`.
2. `npm test` green (305/305, 27 files), `npm run test:integration` green (26/26 on VS Code 1.85.0 and 26/26 on VS Code 1.146.0, Windows), and the VSIX contains only runtime assets, icons and standard package docs (30 entries).
3. README, ARCHITECTURE, STATUS, TODO and CHANGELOG match shipped behavior; version is `0.10.0` in `package.json` and `package-lock.json`; the 30 diagnostics, seven quick-fix relationships, five diagnostic settings and 38 snippets are unchanged; the three editor settings, 52 `.nrqba` fixtures, 8 theme fixtures and the `.nrqba` icon are documented.
4. Local annotated tag `v0.10.0` exists at the release commit; commits are meaningful and conventional with no AI attribution. Remote push, remote CI confirmation, real publisher identity and Marketplace publication remain external actions. Linux/macOS runtime testing remains unverified locally.
