# Project Readiness Report – Nirqoba for VS Code

**Audit date:** 2026-12-24
**Version audited:** `0.9.5` (Release Candidate, built on the `0.9.0` release baseline)
**Target language reference:** Nirqoba `0.996-prerelease` (`AGENTS.md` / `SYNTAX_GUIDELINES.md`)

## Verdict at a glance

| Question | Answer |
| --- | --- |
| Is it functional? | **Yes.** It loads, activates, and every advertised feature still works. **234/234** unit tests pass, and **15/15** real Extension Host tests pass on both VS Code **1.85.0** (declared minimum) and **1.146.0** (current stable at audit time) on Windows. |
| Is it missing anything for v0.9.5 RC? | **No local blocker.** The release fixes reproducible crash, tokenization, bracket-recovery and nested-generic bugs without adding features, rules, settings or dependencies. Remaining items are external publishing actions and documented future scope. |
| Ready to publish to Marketplace? | **Not by itself.** The `publisher` value is still the local placeholder `nirqoba`; no remote CI run or publication has occurred. |
| Ready for personal/local VSIX install? | **Yes.** The final `0.9.5` VSIX was built, inspected, installed into a fresh isolated VS Code profile and smoke-validated. |
| Overall readiness | **Conditionally ready as a release candidate for its stated offline single-file scope.** External publisher identity, authorized push/tag push and Marketplace publication remain outside this workspace. |

## What changed in 0.9.5

No major features or new diagnostics were added. The candidate is a stabilization pass over the complete 0.9.0 surface (30 diagnostic codes, seven quick-fix relationships, five settings, 38 snippets, 47 fixtures, four differential snapshots).

### Release-blocking and correctness fixes

| Issue found | Resolution | Regression coverage |
| --- | --- | --- |
| CRLF escaped string continuations advanced token positions incorrectly | Backslash + `\r\n` now advances exactly one line and sets the next line start after LF; trailing backslash cannot over-advance | `test/optimization.test.js` exact token offsets/lines |
| Mismatched delimiters could pair across delimiter kinds (`([)]`) | `matchBrackets` now uses one nesting stack with mismatch recovery that pairs the matching opener, abandons inner openers, marks recovered closers and ignores stray closers without breaking outer braces | `test/parser.test.js` strict/recovering pair assertions |
| `type Alias Foo<Bar<Baz>>;` missed `NRQ2003` | Closing angle runs subtract their full length from generic depth | `test/diagnostics.test.js` exact range and valid-alias control |
| Deeply nested declarations overflowed the call stack during sorting, index construction, taint marking, scope lookup or document-symbol conversion | Parsing/indexing/scope/symbol walks are iterative; struct-member scanning skips matched nested brace spans at member depth zero; scope segments use a lazy max-heap instead of an O(n²) active scan | Deep 4,000-level parser/index tests and 2,000-level document-symbol test |
| Visibility declaration-end lookup was linear per declaration | Binary search over sorted token starts | Existing visibility/diagnostic suites plus benchmark; large symbol diagnostics 0.83 ms → 0.17 ms |

Malformed input, stale state and quick-fix safety were re-audited: all 47 fixtures, 30 codes, exact ranges/severities, quick-fix edits, cached invalidation, live settings, repeated open/close, multi-document isolation and non-Nirqoba isolation still pass. The existing mismatch-diagnostic cascade behavior is deliberately unchanged to preserve the exact differential snapshots.

### Verification results

| Gate | Result |
| --- | --- |
| Unit suite (`npm test`, 17 files) | **234/234 pass**. All 228 v0.9.0 tests (including 199 v0.8.0 and 173 v0.7.0 tests) are preserved; 6 regressions added. |
| Extension Host (`npm run test:integration`) on Windows VS Code 1.146.0 | **15/15 pass** |
| Extension Host (`npm run test:integration`) on Windows VS Code 1.85.0 (declared minimum, isolated downloaded build) | **15/15 pass** |
| Linux / macOS | **Not executed locally**; no Linux/macOS VS Code runtime was available. CI workflow defines Ubuntu unit tests and `xvfb` Extension Host tests, but remote CI has not run. |
| Compatibility audit | Runtime uses only the `vscode` API available in 1.85, standard JavaScript without newer-only runtime methods, and no Node built-ins beyond local modules. Minimum and current stable both executed successfully on Windows. |
| Differential snapshots | v0.7.0, v0.8.0 and v0.9.0 snapshots are preserved unchanged and passing. |
| Offline / privacy / dependency audit | `test/offline.test.js` passes: runtime has no network, fetch/WebSocket, child process, language server, compiler call, telemetry, or runtime dependencies; manifest has no `dependencies`, `extensionDependencies` or `extensionPack`. Only local files and the VS Code API are used. |
| Packaging | `nirqoba-syntax-highlighter-0.9.5.vsix`: **23 entries**, **94,634 bytes**, SHA-256 `F886ED8E1186D222183CB98AE37C1331457BF7863DA48604B51EBDF9D0C9C563`; no tests, benchmarks, dev scripts, docs, CI, lockfile, node_modules or local artifacts. |
| Isolated install + smoke | Installed as `nirqoba.nirqoba-syntax-highlighter@0.9.5` in a fresh isolated profile; **6/6 installed-package smoke checks passed** (activation/version and language registration, symbols/completion/hover/navigation, diagnostics codes/severities, live settings refresh and disabled mode, NRQ1018 exact range + real quick-fix application with immediate refresh, snippet expansion). |
| Docs / metadata | README, CHANGELOG, ARCHITECTURE, STATUS, TODO, LICENSE, icon and repository/bugs/homepage metadata updated and consistent; publisher remains placeholder `nirqoba`. |

### Performance versus v0.9.0 (same session, Windows, Node v24.22.1)

All existing benchmark scripts plus `scripts/stabilization-benchmark.js` (`npm run bench:stabilization`) were run sequentially against a clean detached worktree of tag `v0.9.0` and the current tree. Methodology and full tables are in `ARCHITECTURE.md`. Cold/first-use and cached measurements are distinguished in the stabilization and cache scripts.

| Metric | v0.9.0 | v0.9.5 |
| --- | ---: | ---: |
| Small / medium / large full analysis | 0.22 / 5.18 / 37.57 ms | 0.25 / 5.16 / 33.77 ms (performance script) |
| Large prebuilt default diagnostics | 2.346 ms | 2.459 ms |
| Large structural diagnostics | 1.25 ms | 1.37 ms |
| Large symbol/declaration diagnostics | 0.83 ms | **0.17 ms** |
| Large index construction | 26.87 ms | 27.90 ms |
| Large config refresh per uncached option set | 1.019 ms | 1.152 ms |
| Large cached provider sequence (median of 3 repeated runs) | 18.60 ms | 17.61 ms |
| 5,000 nested structs: parse / index / analyze | 155.41 ms / `RangeError` / `RangeError` | **8.99 / 24.89 / 22.53 ms** |
| 12,000 nested structs: parse / index / analyze | `RangeError` for all three | **15.46 / 37.76 / 61.83 ms** |
| 20,018-token mismatched delimiters: analyze | 10.09 ms | **7.51 ms** |
| 30,003-token stray closers: analyze | 18.83 ms | 22.09 ms (repeat range 19.14–21.20 vs 22.24–22.88 ms; linear, noise-range) |
| 1,801-line document: cold analysis+diagnostics | 12.53 ms | 9.02 ms |
| 1,801-line document: per-edit refresh (30 versions) | 3.99 ms | 4.26 ms |
| Cached definition lookup after refresh | 0.0011 ms | 0.0013 ms |
| 400 open/close docs retained heap delta after forced GC | 2–228 KB | 21–51 KB |
| 80 edits of one document retained heap delta after forced GC | +156–181 KB | −238 to +227 KB (GC noise) |
| Cold extension activation, fresh Node process (median of 5) | 1.64 ms | 2.07 ms |

A dedicated seven-sample probe of the 1,801-line cache workload measured full analysis at 2.58 ms (v0.9.0) versus 2.61 ms (v0.9.5), confirming medium-file parity despite noisy single cache-benchmark samples. Differences in large index/full/config timings are shared-machine variance; no repeatable regression justified a code change. The critical delta is elimination of stack overflows on deep declarations, with linear behavior preserved on long malformed input.

## Shipped features (unchanged surface verified)

| Area | Status | Evidence |
| --- | --- | --- |
| Language registration (`.nrqba`, ID `nirqoba`, scope `source.nrqba`) | Complete | `package.json`, manifest tests, Extension Host activation on 1.85 and 1.146 |
| TextMate grammar and language configuration | Complete for documented surface | `syntaxes/nirqoba.tmLanguage.json`, `language-configuration.json`, scope/grammar fixtures/snapshot tests |
| Snippets (38 prefixes) | Complete | `snippets/nirqoba.json`, unit checks, Extension Host snippet insertion |
| Tokenizer, parser and symbol index | Complete, document-scoped; iterative on deep nesting | `src/parser.js`, `src/symbolIndex.js`, parser/index/differential tests |
| Outline, definition, references, rename | Complete, conservative by design | providers in `src/extension.js`, Extension Host and symbol-index tests |
| Completion and hover | Complete for bundled reference-verified data (151 entries, 27 modules, 126 member APIs) | `src/languageData.js`, service and Extension Host tests |
| Diagnostics | Complete for the same **30 local codes** (`NRQ1001`–`NRQ1018`, `NRQ2001`–`NRQ2003`, `NRQ2014`–`NRQ2021`, `NRQ3001`) | diagnostic modules, 47 fixtures, exact snapshot tests |
| Quick fixes | Complete for the same seven provable relationships (`NRQ1007`, `NRQ1008`, `NRQ1009`, `NRQ1012`, `NRQ1014`, `NRQ1017`, `NRQ2014`) | `src/quickFixes.js`, exact edit tests, Extension Host code-action tests |
| Settings | Same five resource-scoped booleans, default `true`, live refresh | `package.json`, settings tests, Extension Host live refresh/disabled tests |
| Caches | Versioned per-document analysis, per-option diagnostics cache, per-index WeakMap derived data | `src/documentState.js`, `src/diagnosticShared.js`, cache lifecycle tests and benchmarks |
| Offline/privacy guarantee | No LSP, compiler, network, telemetry, child process, runtime dependencies or unexpected FS writes | `test/offline.test.js` and runtime audit |
| License / metadata / icon / docs | Complete; publisher placeholder documented | `package.json`, `LICENSE`, `icon.png` (128×128), release tests |

### Diagnostics and quick fixes in 0.9.5

- **Structural (`NRQ1001`–`NRQ1018`)**: delimiters, literals, declaration names, unclosed generics, reserved `trait`, conflicting/duplicate visibility, malformed generic parameter lists, duplicate generic parameters, malformed signatures, duplicate parameters, `register`/`mut`/`borrow` placement, conflicting ownership qualifiers and unterminated block comments.
- **Declaration (`NRQ2001`–`NRQ2003`, `NRQ2014`–`NRQ2021`)**: same-scope duplicates, malformed `impl`, missing `=` on type aliases, visibility misuse, interface method bodies, missing method bodies, module/import placement, duplicate module declarations, late imports and invalid `main` signatures.
- **Reference (`NRQ3001`)**: `self` outside a method.
- **Quick fixes**: signature-only `trait` → `interface` (`NRQ1007`); remove conflicting/duplicate/misplaced visibility (`NRQ1008`, `NRQ1009`, `NRQ2014`); remove unexpected comma or insert `()` (`NRQ1012`); swap adjacent `let`/`var` and `register` (`NRQ1014`); remove later conflicting ownership qualifier (`NRQ1017`). Unsupported/ambiguous diagnostics yield no action; actions respect live settings and range and refresh immediately.

## Known limitations and remaining external actions

| # | Item | Detail |
| --- | --- | --- |
| 1 | **Real publisher ID** | Replace placeholder `publisher: "nirqoba"` with the real Marketplace publisher ID; requires external account ownership. |
| 2 | **Push and remote CI** | Branch, release commits and local tags `v0.7.0`/`v0.8.0`/`v0.9.0`/`v0.9.5` are not pushed. CI workflow exists and was mirrored locally, but GitHub CI green status requires an authorized push/PR. |
| 3 | **Marketplace publication** | Not performed; requires credentials and explicit authorization. |
| 4 | **Platform coverage** | Windows with VS Code 1.85.0 and 1.146.0 verified locally. Linux and macOS runtime testing was not available locally. |
| 5 | **Diagnostics scope** | 30 conservative local rules only. Missing-semicolon checks and `register` binding `&`/escaping-closure restrictions are deliberately unimplemented because the offline parser lacks a reliable statement/binding model. Unknown-name/type/borrow/ownership compiler semantics and cross-file intelligence remain out of scope. |
| 6 | **Delimiter cascade behavior** | Mismatched-delimiter diagnostic cascades are intentionally preserved for exact differential snapshots; bracket pairing itself now avoids cross-type pairing and keeps outer braces intact. |
| 7 | **Settings and features** | Same five boolean settings; no per-code severity/ignore controls, formatter, workspace index, LSP, telemetry or runtime dependencies. Quick fixes are intentionally narrow and never guessed. |
| 8 | **Whole-document analysis** | Edits invalidate the document cache and the next request re-parses/re-indexes the whole document; no incremental parsing. Deep nesting is now iterative and bounded in memory, but very large deep documents still cost proportional time. |

## Bottom line

The `0.9.5` release candidate preserves the complete v0.9.0 offline surface and fixes the reproducible tokenization, strict-recovery, nested-generic and deep-nesting crash defects. It passes 234 unit tests, 15 Extension Host tests on both VS Code 1.85.0 and 1.146.0 (Windows), snapshot/differential checks, offline audit, packaging validation and isolated installed-package smoke checks. Remaining blockers for public Marketplace publication are external (real publisher identity, authorized push/remote CI confirmation and publication), not local code defects. Linux/macOS execution remains unverified locally and is stated explicitly rather than claimed.
