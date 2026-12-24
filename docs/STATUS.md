# Project Readiness Report - Nirqoba for VS Code

**Audit date:** 2026-12-25
**Version audited:** `0.10.0` (Advanced Editor Experience & Structural Intelligence, built on the `0.9.5` release candidate)
**Target language reference:** Nirqoba `0.996-prerelease` (`AGENTS.md` / `SYNTAX_GUIDELINES.md`)

## Verdict at a glance

| Question | Answer |
| --- | --- |
| Is it functional? | **Yes.** It loads, activates, and every advertised feature works. **305/305** unit tests across 27 files pass, and **26/26** real Extension Host tests pass on both VS Code **1.85.0** (declared minimum) and **1.146.0** (current stable at audit time) on Windows. |
| Is it missing anything for v0.10.0? | **No local blocker.** All requested editor providers, highlighting/theme upgrades, the `.nrqba` file logo, settings, fixtures, benchmarks and docs are implemented and validated. Remaining items are external publishing actions and documented limitations. |
| Ready to publish to Marketplace? | **Not by itself.** The `publisher` value is still the local placeholder `nirqoba`; no remote CI run or publication has occurred. |
| Ready for personal/local VSIX install? | **Yes.** The final VSIX was inspected and installed into a fresh isolated profile; **10/10** installed-package smoke checks passed on VS Code 1.146.0 (see Packaging below). |
| Overall readiness | **Complete for its stated offline single-file scope.** External publisher identity, authorized push/tag push and Marketplace publication remain outside this workspace. |

## What changed in 0.10.0

The release adds editor experience and structural intelligence on top of the preserved 0.9.5 surface (30 diagnostic codes, seven quick-fix relationships, five diagnostic settings, 38 snippets, 47 earlier fixtures and four differential snapshots). No diagnostic rule, quick-fix relationship, snippet, existing snapshot or runtime dependency was changed.

### Highlighting, theme awareness and file identity

| Change | Implementation | Coverage |
| --- | --- | --- |
| Theme-aware keyword groups | Operational keywords use `keyword.control.*`, access modifiers use `entity.name.type.visibility.nirqoba`, binding keywords use `variable.other.binding.nirqoba`, ownership/pointer keywords use `variable.other.ownership.nirqoba`; `static`, `register`, `comptime`, `readonly`, `extern`, calling-convention keywords and `resource` remain `storage.modifier.*` | `test/scopes.test.js`, `test/grammar.test.js` |
| Palette neutrality | `package.json` contributes no palette or token color overrides, so external themes control colors | `test/themeScopes.test.js`, `test/manifest.test.js` |
| Theme verification | 8 synthetic external-theme fixtures under `test/fixtures/themes/` plus README; 13 of 13 surveyed groups resolve to distinct colors across the fixture set; a single-hue theme can still render them identically by its choice | `test/themeScopes.test.js` (6 tests) |
| `.nrqba` file logo | `icons/nirqoba-file.png` (32x32 PNG, 2,684 bytes) declared as `contributes.languages[0].icon` | `test/manifest.test.js`, real Extension Host manifest check |
| Text hygiene | Em and en dashes removed from source, hover Markdown and docs; hover separators are plain ASCII | `test/textHygiene.test.js` (2 tests) |

### Structural intelligence and editor providers

| Feature | Module | Key behavior and safety boundaries |
| --- | --- | --- |
| Shared structure layer | `src/structure.js` | Pure structural queries over the cached parser index: headers, parameters, generics with exact ranges, modifiers, signatures, brace depths, local/generic resolution with shadowing-aware order and scope, call detection with nested parentheses/brackets/generics/incomplete calls, and statement bounds. Cached lazily on the index; invalidated with it and released on close. |
| Semantic tokens | `src/semanticTokens.js` | Legend token types `namespace`, `type`, `class`, `enum`, `interface`, `struct`, `typeParameter`, `parameter`, `variable`, `property`, `enumMember`, `function`, `method`; modifiers `declaration`, `readonly`, `static`, `defaultLibrary`. Declarations and verified references use index records; locals, parameters and generics use scope resolution; built-ins use bundled verified data. No keyword/modifier semantic types. Multi-line tokens skipped. Standard five-field delta encoding. Cached on `index.semanticTokens`. Import-alias member calls are left to TextMate. |
| Conservative formatter | `src/formatter.js` | Line-based indentation from brace/paren depth and safe inter-token spacing. Strings, character literals, comments and lines containing multiline tokens stay verbatim. Generic angle runs stay tight; `?`/`:` preserve adjacent gap presence. No line wrapping/splitting/joining, no comma or semicolon guessing, no rewriting malformed syntax. Unterminated comment/literal or unbalanced `()`, `[]`, `{}` returns the document unchanged for document, range and on-type entry points. CRLF preserved. Idempotent. `formatRange` tokenizes/depth-analyses the whole document but edits only requested lines. `formatOnType` reacts only to `}` and newline. |
| Signature help | `src/signatureHelp.js` | Structural signatures for local functions/methods (`self.` in classes, structs, interfaces and indexed trait-style impls), a unique non-shadowed local type receiver with exactly one non-ambiguous method, and documented built-in functions/member APIs only. Nested parentheses and commas advance the active parameter; incomplete calls use a provisional closer; one signature, no overload sets, no invented types or documentation. Shadowed, duplicate, ambiguous, unresolved, local-variable-receiver and undocumented callees (including `input`) return no signature. Trigger characters `(` and `,`, retrigger `,`. |
| Folding ranges | `src/foldingRanges.js` | Parsed declarations (`struct`, `class`, `interface`, `enum`, `impl`, `function`, `method`, `type`) from header to body close or terminator line; multiline block comments; contiguous top-level import groups. Deduplicated, `end > start`, safe on incomplete/malformed input, cached on `index.foldingRanges`. An unclosed multiline block comment still folds to its consumed end. |
| Selection ranges | `src/selectionRanges.js` | Strictly nested chain from nearest token (or one-character fallback) through enclosing statement, enclosing declarations and bracket groups to the full document. Recomputed per request, not cached. Safe on empty, incomplete and malformed input. |
| Scope-aware completion | `src/languageService.js`, `src/extension.js` | Local bindings, parameters, generic parameters and document functions are appended after bundled entries and deduplicated (bundled label wins collision); VS Code `sortText` places locals and members first, then generic parameters, local types, local functions, modules, types and remaining entries. Type positions add in-scope generics and local types. `self.` lists enclosing container members. An identifier receiver uses bundled member data when known, otherwise parsed members of a local type record when not shadowed by a local/generic. Ordinary local-variable receivers get no member menu. Completion obtains analysis on demand. |
| Local hover and definition | `src/extension.js`, `src/languageService.js` | Hover shows local kind/signature for parameters, bindings, generic parameters, `self.` members and locally resolved declarations, falling back to bundled documentation. Definition resolves local bindings, parameters and generic parameters. Positions are normalized to real `vscode.Position` values before strict `offsetAt`. |

### Settings, lifecycle and dependency posture

- **Three new resource-scoped editor settings** in `package.json`:
  - `nirqoba.semanticHighlighting.enabled` (boolean, default `true`). When disabled the semantic tokens provider returns `undefined` without calling analysis, and edit/config logic does not trigger semantic refreshes; TextMate highlighting remains.
  - `nirqoba.format.indentWidth` (integer 1 to 8, default `4`; out-of-range or non-integer values fall back to `4`).
  - `nirqoba.format.useTabs` (boolean, default `false`).
- Format settings are read per request. Semantic settings use the semantic change emitter on live updates. The five diagnostic settings are unchanged and disabling diagnostics does not affect any editor provider or navigation feature.
- **Registration:** 14 providers (previous seven plus semantic tokens, document formatting, range formatting, on-type formatting, signature help, folding ranges and selection ranges), five workspace listeners, one diagnostic collection and one semantic tokens emitter give **21 subscriptions** in `context.subscriptions`.
- **Caches:** `structure`, `braceDepths`, `semanticTokens` and `foldingRanges` live on the per-document index; selection and formatting recompute per request. Edits invalidate the index and all derived data together; close releases the document state. There is no cross-document cache and no background work.
- **Offline:** no language server, compiler/subprocess, network, telemetry, background service/worker/timer, runtime dependency, external formatter or cross-file intelligence. The extension works without Nirqoba installed.

### Verification results

| Gate | Result |
| --- | --- |
| Unit suite (`npm test`, 27 files) | **305/305 pass**. All 234 v0.9.5 tests remain unmodified and pass, including all earlier suites. 71 tests were added: 59 across 10 new test files (structure 9, semanticTokens 7, formatter 11, signatureHelp 5, foldingRanges 5, selectionRanges 4, editorFixtures 5, themeScopes 6, textHygiene 2, languageServiceScopes 5) and 12 additions to existing files (extension 25 to 35, manifest 7 to 8, scopes 24 to 25). |
| Extension Host (`npm run test:integration`) on Windows VS Code 1.146.0 | **26/26 pass** (15 preserved + 11 editor tests) |
| Extension Host (`npm run test:integration`) on Windows VS Code 1.85.0 (declared minimum, isolated downloaded build) | **26/26 pass** |
| Identity and data checks | Real VS Code public commands verified semantic token legend/data (45 tokens for the showcase fixture, delta-encoded Uint32Array), document/range/on-type formatting, signature help, folding, selection, completion, hover and definition with diagnostics disabled. |
| Host compatibility note | On VS Code 1.146.0, closing a file document tab leaves the document in `workspace.textDocuments` and does not fire `onDidCloseTextDocument`; untitled documents close normally. The suite's `closeDocument` helper waits for tab closure for file documents and document removal only for untitled documents, while all cache-clear and diagnostic-close assertions use untitled documents that close normally. |
| Linux / macOS | **Not executed locally**; no Linux/macOS VS Code runtime was available. CI workflow defines Ubuntu unit tests and `xvfb` Extension Host tests, but remote CI has not run. |
| Differential snapshots | `v0.5.0`, `v0.7.0`, `v0.8.0` and `v0.9.0` snapshots are preserved unchanged and passing. |
| Fixture corpus | **52 `.nrqba` fixtures**: 47 earlier fixtures unchanged (7 original, 9 expanded, 31 malformed) plus 5 editor fixtures (`editor_showcase`, `editor_formatting` with expected snapshot, `editor_incomplete`, `editor_malformed`). **8 synthetic theme fixtures** plus README. |
| Offline / privacy / dependency audit | `test/offline.test.js` passes and audits every runtime module including the six new editor modules. No network, fetch/WebSocket, child process, language server, compiler call, telemetry, timers, workers or runtime dependencies. Manifest has no `dependencies`, `extensionDependencies` or `extensionPack`. |
| Packaging | `nirqoba-syntax-highlighter-0.10.0.vsix`: **30 runtime-only entries** (23 v0.9.5 entries plus `icons/nirqoba-file.png` and six new `src/*.js` modules); no tests, benchmarks, dev scripts, docs, CI, lockfile, `node_modules` or local artifacts. **124,130 bytes**, SHA-256 `C1C3C72BF9813B509D35C39987EB3CA6AC49E4C67A95F1437A5C03693AA4758D`. Installed as `nirqoba.nirqoba-syntax-highlighter@0.10.0` into a fresh isolated profile (fresh `extensions` and `user-data` directories) and passed **10/10 installed-package smoke checks** on VS Code 1.146.0: activation/version 0.10.0 with language, icon and editor-settings manifest; preserved symbols/completion/hover/navigation; semantic tokens legend/data and live disable; document/range/on-type formatting with live indentation settings; signature help/folding/selection ranges; scope-aware completion plus local hover and definition; v0.8.0 diagnostics codes and severities; NRQ1018 with real quick-fix application and immediate refresh; live diagnostic settings with disabled mode; and snippet expansion. The artifact was built from the docs-complete commit `877efe3`; this status file and `CHANGELOG.md` record the artifact values in the follow-up release-notes commit. |
| Docs / metadata | README, CHANGELOG, ARCHITECTURE, STATUS and TODO updated and consistent; version is `0.10.0` in `package.json` and `package-lock.json`; publisher remains placeholder `nirqoba`. |

### Performance versus v0.9.5 (same session, Windows, Node v24.22.1)

`scripts/editor-benchmark.js` (`npm run bench:editor`, run with `node --expose-gc`) was executed sequentially against a clean detached worktree of tag `v0.9.5` and the current tree, median of 5 rounds unless noted. Workloads are synthetic files of 178 lines small and 6,310 lines large. Methodology and full tables are in `ARCHITECTURE.md`.

| Metric | v0.9.5 | v0.10.0 |
| --- | ---: | ---: |
| Parse small / large | 0.09 / 4.08 ms | 0.13 / 4.76 ms |
| Index build small / large | 0.23 / 8.59 ms | 0.32 / 8.25 ms |
| Cached completion small / large | 0.01 / 0.14 ms | 0.01 / 0.19 ms |
| Shared rapid edits, large, median / average | 9.72 / 11.39 ms | 9.66 / 11.13 ms |
| Rapid edits, large, analysis plus editor providers median / average | not applicable | 20.24 / 22.20 ms |
| Uncached / cached diagnostic option sets on large index | 0.30 / 0.002 ms | 0.32 / 0.002 ms |
| Invalidate and reanalyze small document | 0.145 ms | 0.231 ms |
| Open/analyze/close 120 documents: cached while open / after close | 120 / 0 | 120 / 0 |
| Retained heap delta after forced GC (120 documents) | +0.01 MB | +0.01 MB |

The shared path is unchanged within run-to-run noise; small-workload differences are sub-millisecond absolute values. The v0.10.0 editor-only path on rapid edits adds semantic token encoding, folding, signature help and selection to the analysis and is not comparable to the shared column. Across the 120 documents v0.10.0 computed 33,840 semantic tokens and 3,120 folding ranges while open and none remained after close.

| v0.10.0 editor provider metric | Small (178 lines) | Large (6,310 lines) |
| --- | --- | --- |
| Semantic tokens: cold index / first / repeated | 0.17 / 0.20 / 0.01 ms, 282 tokens | 7.60 / 11.51 / 0.27 ms, 10,210 tokens |
| Signature help: cold index / first / repeated | 0.17 / 0.05 / 0.0018 ms (`arg 1`) | warm 0.0004 ms |
| Signature help while typing (4 positions) | 0.0013 ms per position, 0.0050 ms per request | not measured |
| Folding ranges: cold index / first / repeated | 0.24 / 0.14 / 0.001 ms, 26 ranges | 7.80 / 2.92 / 0.013 ms, 902 ranges |
| Selection ranges: cold index / first / repeated request | 0.16 / 0.055 / 0.055 ms; 0.014 ms per position; chain length 6 | warm 2.01 ms per request; 0.503 ms per position |
| Format document (stripped-indent copy) | 0.16 ms, changed | 5.37 ms, changed |
| Format range (12 lines of large) | not measured | 4.13 ms |
| On-type format (nested closing brace) | 0.112 ms, 1 edit | not measured |

Repeated warm small-document batches (median per-request cost over 5 consecutive batches after 5 warm-ups): semantic tokens 0.006 ms, format 0.137 ms, signature help 0.001 ms, folding ranges 0.001 ms, selection ranges 0.013 ms; combined per-request hot path 0.158 ms. Re-enabling semantic highlighting against the diagnostics-warmed large index returns the first token request in 9.80 ms, with the index and structure already cached. Single-machine timings are indicative, not portable guarantees.

## Shipped features

| Area | Status | Evidence |
| --- | --- | --- |
| Language registration (`.nrqba`, ID `nirqoba`, scope `source.nrqba`) | Complete | `package.json`, manifest tests, Extension Host activation on 1.85 and 1.146 |
| TextMate grammar and language configuration | Complete for documented surface, with theme-aware keyword scope groups | `syntaxes/nirqoba.tmLanguage.json`, `language-configuration.json`, scope/grammar/theme fixture tests |
| `.nrqba` file logo | Complete (manifest language icon) | `icons/nirqoba-file.png` (32x32, 2,684 bytes), manifest unit and Extension Host checks; explorer display not visually verified |
| Snippets (38 prefixes) | Complete, unchanged | `snippets/nirqoba.json`, unit checks, Extension Host snippet insertion |
| Tokenizer, parser and symbol index | Complete, document-scoped, iterative on deep nesting | `src/parser.js`, `src/symbolIndex.js`, parser/index/differential tests |
| Shared structure layer | Complete, conservative, index-derived only | `src/structure.js`, `test/structure.test.js` (9 tests), used by every editor provider |
| Semantic tokens | Complete, parser-derived with TextMate fallback and live disable | `src/semanticTokens.js`, `test/semanticTokens.test.js` (7 tests), Extension Host legend/data and live toggle tests |
| Formatter (document, range, on-type) | Complete, line-based conservative; unsafe documents untouched; idempotent | `src/formatter.js`, `test/formatter.test.js` (11 tests), `test/editorFixtures.test.js`, Extension Host formatting tests |
| Signature help | Complete within structural/verified boundaries; no overloads or invented docs | `src/signatureHelp.js`, `test/signatureHelp.test.js` (5 tests), Extension Host signature test |
| Folding ranges | Complete from parsed declarations, comments and import groups | `src/foldingRanges.js`, `test/foldingRanges.test.js` (5 tests), Extension Host folding test |
| Selection ranges | Complete, nested chains from real structure, recomputed per request | `src/selectionRanges.js`, `test/selectionRanges.test.js` (4 tests), Extension Host selection test |
| Outline, definition, references, rename | Complete, conservative by design; local hover/definition/completion extensions added | providers in `src/extension.js`, Extension Host and symbol-index tests |
| Completion and hover | Complete for bundled verified data (151 entries, 27 modules, 126 member APIs) plus scope-aware locals/generics/members | `src/languageData.js`, `src/languageService.js`, `languageService`/`languageServiceScopes`/Extension Host tests |
| Diagnostics | Preserved: 30 local codes (`NRQ1001`-`NRQ1018`, `NRQ2001`-`NRQ2003`, `NRQ2014`-`NRQ2021`, `NRQ3001`) | diagnostic modules, 47 earlier fixtures, exact snapshot tests |
| Quick fixes | Preserved: seven provable relationships (`NRQ1007`, `NRQ1008`, `NRQ1009`, `NRQ1012`, `NRQ1014`, `NRQ1017`, `NRQ2014`) | `src/quickFixes.js`, exact edit tests, Extension Host code-action tests |
| Settings | 5 diagnostic booleans preserved plus 3 editor settings (semantic highlighting on/off, indent width 1 to 8, tabs/spaces) | `package.json`, settings tests, Extension Host live refresh/disabled/formatting tests |
| Caches | Versioned per-document analysis, per-option diagnostics cache, per-index structure/semantic/folding caches | `src/documentState.js`, `src/diagnosticShared.js`, cache lifecycle tests and benchmarks |
| Offline/privacy guarantee | No LSP, compiler, network, telemetry, child process, runtime dependencies, background services or unexpected FS writes | `test/offline.test.js` and runtime audit |
| License / metadata / icon / docs | Complete; publisher placeholder documented | `package.json`, `LICENSE`, `icon.png` (128x128), `icons/nirqoba-file.png`, release tests |

## Known limitations and remaining external actions

| # | Item | Detail |
| --- | --- | --- |
| 1 | **Real publisher ID** | Replace placeholder `publisher: "nirqoba"` with the real Marketplace publisher ID; requires external account ownership. |
| 2 | **Push and remote CI** | Release commits and local tags `v0.7.0` through `v0.10.0` are not pushed. The CI workflow exists and was mirrored locally, but GitHub CI green status requires an authorized push/PR. |
| 3 | **Marketplace publication** | Not performed; requires credentials and explicit authorization. |
| 4 | **Platform coverage** | Windows with VS Code 1.85.0 and 1.146.0 verified locally. Linux and macOS runtime testing was not available locally. |
| 5 | **Document-scoped, syntax-only analysis** | No workspace index, import resolution, compiler symbol table, receiver/type inference or incremental parsing. A local variable receiver such as `item.current(` gets no completion or signature. Inherent `impl Box {` blocks are not indexed as impl scopes, so their members are not resolved through `self.` or duplicate-resolved for signatures. |
| 6 | **Formatter conservatism** | Line-based indentation and spacing only; no wrapping/splitting/joining, literal/comment rewriting, comma/semicolon guessing or malformed syntax rewriting. Unsafe documents are returned unchanged by every entry point. Range formatting still analyzes the whole document and isolates edits. On-type formatting reacts only to `}` and newline, not `;`. |
| 7 | **Semantic token boundaries** | Derived only from parser records, scope-resolved locals/parameters/generics and bundled verified data; keywords are never semantic tokens; import-alias member calls are left to TextMate. A single-hue theme cannot show distinctions. |
| 8 | **Signature and completion boundaries** | One signature without overload sets or invented docs; `input`, local-variable receivers, shadowed/duplicate/ambiguous/unresolved callees and undocumented built-ins return no signature. Completion has no member menu for ordinary local-variable receivers. |
| 9 | **Folding and selection limits** | An unclosed multiline block comment still folds to its consumed end; malformed braces follow parser recovery. Selection ranges are recomputed per request (about 0.5 ms per position on the 6,310-line benchmark). |
| 10 | **File icon display** | Manifest language icon declared and tested, but actual explorer display depends on the active file icon theme and was not visually verified in this environment. |
| 11 | **Diagnostics scope (preserved)** | 30 conservative local rules only; missing-semicolon checks and `register` binding `&`/escaping-closure restrictions remain deliberately unimplemented because the offline parser lacks a reliable statement/binding model. Mismatched-delimiter diagnostic cascades are deliberately preserved for snapshots. |
| 12 | **Whole-document analysis** | Edits invalidate the document cache and the next request re-tokenizes and re-indexes the whole document; no incremental parsing. Semantic tokens, folding ranges and structure are cached per index; selection and formatting recompute per request. |

## Bottom line

The `0.10.0` release delivers the requested advanced editor experience on top of the verified `0.9.5` baseline: theme-aware keyword scope distinctions without palette overrides, a `.nrqba` file logo, a shared structure layer, parser-derived semantic tokens, a safe conservative formatter, structural signature help, folding and selection ranges, scope-aware completion, local hover and definition, and three validated editor settings. All 234 pre-existing unit tests pass unmodified alongside 71 new tests (305/305 across 27 files); the real Extension Host suite passes 26/26 on both VS Code 1.85.0 and 1.146.0 on Windows; all four differential snapshots are unchanged; and the runtime remains offline with no runtime dependencies. Shared-path performance is unchanged within run-to-run noise, and the new editor providers are measured and documented against `v0.9.5`. Remaining blockers for public Marketplace publication are external (real publisher identity, authorized push/remote CI confirmation and publication), not local code defects; Linux/macOS execution remains unverified locally and is stated explicitly rather than claimed.
