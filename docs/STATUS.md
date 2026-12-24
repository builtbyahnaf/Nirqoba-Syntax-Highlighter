# Project Readiness Report — Nirqoba for VS Code

**Audit date:** 2026-12-24
**Version audited:** `0.9.0` (built on the `0.8.0` release baseline)
**Target language reference:** Nirqoba `0.996-prerelease` (`AGENTS.md` / `SYNTAX_GUIDELINES.md`)

## Verdict at a glance

| Question | Answer |
| --- | --- |
| Is it functional? | **Yes.** It loads, activates, and every advertised feature is implemented. 228/228 unit tests and 15/15 real-VS-Code Extension Host tests pass. |
| Is it missing anything? | **No local blockers.** Remaining items are external publishing steps (real Marketplace publisher ID, pushing/tagging remotely, observing CI on GitHub) and deliberate future scope (compiler-equivalent semantics, a few syntax checks the offline parser cannot prove, richer settings). |
| Ready to publish to Marketplace? | **Not by itself.** The package is release-ready locally, but the `publisher` value is still the local placeholder `nirqoba` and no remote CI run or publication has occurred. |
| Ready for personal/local VSIX install? | **Yes.** The 0.9.0 VSIX was built, inspected, installed into a fresh isolated VS Code profile and smoke-validated. |
| Overall readiness | **Release-ready for its stated offline single-file scope.** Remote CI and Marketplace publication remain external actions requiring authorization. |

## What exists and works (verified)

### Shipped features

| Area | Status | Evidence |
| --- | --- | --- |
| Language registration (`.nrqba`, ID `nirqoba`, scope `source.nrqoba`) | Complete | `package.json`, `test/manifest.test.js`, Extension Host activation test |
| TextMate grammar (comments, strings, chars, numbers, declarations, keywords, types, builtins, operators, ownership/memory modifiers, std receivers and chained std type calls) | Complete for documented surface | `syntaxes/nirqoba.tmLanguage.json`, `test/scopes.test.js`, `test/grammar.test.js`, `test/fixtures.test.js` |
| Language configuration (comments, brackets, auto-close, surrounding pairs, indent rules, block-comment continuation, folding, word pattern) | Complete | `language-configuration.json`, `test/language-config.test.js` |
| Snippets (38 prefixes) | Complete for documented surface | `snippets/nirqoba.json`, `test/snippets.test.js`, Extension Host snippet test |
| Tokenizer + structural parser (offsets, lines/cols, comments, literals, bracket matching, declarations, hierarchy, generics, malformed recovery) | Complete | `src/parser.js`, `test/parser.test.js` |
| Symbol index (identity, scopes, qualified names, ambiguity, verified references) | Complete, document-scoped | `src/symbolIndex.js`, `test/symbolIndex.test.js` |
| Outline / document symbols | Complete | provider in `src/extension.js`, Extension Host test |
| Go to Definition / Find References / Rename | Complete, conservative by design | providers in `src/extension.js`, Extension Host test |
| Completion (62 keywords, 60 types, 29 built-ins = 151 entries; 27 modules; 20 receiver tables with 126 verified member APIs) | Complete for bundled verified data | `src/languageData.js`, `test/languageService.test.js`, Extension Host test |
| Hover (bundled docs, qualified names, signature + example + notes) | Complete for bundled verified data | `src/languageData.js` |
| Diagnostics — **30 local codes** (`NRQ1001`–`NRQ1018`, `NRQ2001`–`NRQ2003`, `NRQ2014`–`NRQ2021`, `NRQ3001`) | Complete for stated 30 rules, including precision fixes and `NRQ1018` | `src/diagnostics.js`, `src/diagnosticCatalog.js`, `src/diagnosticShared.js`, `src/diagnosticStructural.js`, `src/diagnosticSymbols.js`, `src/diagnosticDeclarations.js`; extension codes are independent of compiler diagnostic numbering |
| Deterministic quick fixes (`CodeActionProvider`, 7 diagnostic/fix relationships) | Complete for provable local cases | `src/quickFixes.js`, provider in `src/extension.js`, `test/quickFixes.test.js`, `test/extension.test.js`, Extension Host quick-fix tests |
| Diagnostic settings (5 resource-scoped booleans, all default `true`, live refresh) | Complete; unchanged setting set | `package.json`, `src/extension.js`, `test/extension.test.js`, `test/manifest.test.js`, Extension Host settings tests |
| Per-document analysis cache (versioned `WeakMap`, refresh on change, cleanup on close) | Complete | `src/documentState.js`, `test/documentState.test.js`, Extension Host cache test |
| Per-option diagnostics cache (up to 32 normalized option combinations per document state; default result kept on `state.diagnostics`) | Complete | `src/documentState.js`, `test/documentState.test.js` |
| Cached diagnostic token facts and visibility context (per-index `WeakMap`) | Complete | `src/diagnosticShared.js`, `test/optimization.test.js` |
| Offline guarantee (no LSP, no compiler, no network, no child process, no runtime deps) | Enforced by test | `test/offline.test.js` |
| Icon and repository/bugs/homepage metadata | Complete | `icon.png` (128×128), `package.json`, `test/release.test.js` |

### Diagnostic rules in 0.9.0

| Category | Codes | Notes |
| --- | --- | --- |
| Structural (`NRQ1xxx`) | `NRQ1001`–`NRQ1018` | v0.7.0 delimiters/literals/declarations/generics (`1001`–`1006`, with `NRQ1006` refined for `fn(...)` types inside generic lists and visibility-prefixed declarations), reserved `trait` (`1007`), conflicting visibility (`1008`), duplicate visibility (`1009`, information), malformed generic parameter lists (`1010`), duplicate generic parameters (`1011`), malformed function signatures (`1012`), duplicate parameters (`1013`), invalid `register` placement (`1014`), invalid `mut` placement (`1015`), invalid `borrow` qualifier (`1016`), conflicting ownership qualifiers (`1017`) and unterminated block comment (`1018`, new in 0.9.0, reported over the exact comment token range; block comments do not nest, so `/**/` is valid and `/*/` is not). |
| Declaration (`NRQ2xxx`) | `NRQ2001`–`NRQ2003`, `NRQ2014`–`NRQ2021` | v0.7.0 duplicates/impl/type alias (`2001`–`2003`) plus visibility misuse (`2014`), interface method body (`2015`), missing method body (`2016`), `module` outside top level (`2017`), `import` outside top level (`2018`), duplicate module declaration (`2019`, replaces `2001` for modules and suppresses the cascade), import after top-level declaration (`2020`, warning) and invalid `main` signature (`2021`). |
| Reference (`NRQ3xxx`) | `NRQ3001` | `self` used outside a method. |

All rules report only locally provable syntax/declaration structure; they never guess types, identifiers, borrows or ownership semantics. `NRQxxxx` codes are the extension's own numbering and do not correspond to compiler diagnostic numbers. Member accesses such as `foo.register`, `foo.mut`, `foo.borrow` and `foo.owned` are not treated as misplaced qualifier keywords.

### Quick fixes in 0.9.0

`buildQuickFixes(index, diagnostics)` supplies deterministic, minimal, non-destructive fixes; the adapter exposes them as `QuickFix` code actions only for diagnostics in the requested range that pass live settings.

| Code | Fix | Guard |
| --- | --- | --- |
| `NRQ1007` | Replace `trait` with `interface`. | Only when the trait body is signature-only (no method bodies). |
| `NRQ1008`, `NRQ1009`, `NRQ2014` | Remove the conflicting/duplicate/misplaced visibility modifier and one adjacent space or tab (trailing first, otherwise one leading). | Only when the diagnostic range resolves to the modifier token. |
| `NRQ1012` | Remove an unexpected comma, or insert `()` after the function/method name or closed generics. | Only when the malformed header/segment is unambiguous. |
| `NRQ1014` | Swap directly adjacent `var`/`let` and `register`, preserving separating spaces or tabs. | Only when separated solely by spaces or tabs. |
| `NRQ1017` | Remove the later ownership qualifier and one adjacent space/tab. | Only when the diagnostic range resolves to the later qualifier. |

Unsupported diagnostics produce no action; ambiguous cases are skipped rather than guessed. Applying a fix or manual edit refreshes diagnostics immediately.

### Quality gates

| Gate | Result |
| --- | --- |
| Unit suite (`npm test`, automatic discovery across 17 `test/*.test.js` files) | **228/228 pass** (all 199 v0.8.0 tests preserved, which include all 173 v0.7.0 tests; 29 added) |
| Real VS Code Extension Host suite (`npm run test:integration`, VS Code 1.146.0) | **15/15 pass** (12 baseline tests plus quick-fix code actions applying edits and refreshing diagnostics immediately, unsupported diagnostics skipped while live settings are followed, and missing-parameter/signature-only-trait quick fixes) |
| Fixture corpus (`test/fixtures/`) | **47 files**: 16 valid (7 base + 9 expanded, including a 1,627-line fixture and `precision_valid`) and 31 malformed covering every diagnostic code including warning/information severities and `NRQ1018`; verified by `test/fixtures.test.js` |
| Differential snapshots | `v0.7.0-differential.json` and `v0.8.0-differential.json` preserved unchanged and still match; `v0.9.0-differential.json` (148,729 bytes) locks ten synthetic cases covering precision fixes, comments, quick-fix inputs, nested scopes and related information at exact ranges/severities; `v0.5.0-differential.json` preserved as historical baseline |
| Packaging | `nirqoba-syntax-highlighter-0.9.0.vsix`: **23 entries**, **91,010 bytes**, SHA-256 `9CF791A95F060AB5596720C7C51AB23619F9EE034A0F0643241880AE4F7883CA`; runtime assets (`src/quickFixes.js` added) + icon + standard README/CHANGELOG/LICENSE only; no tests, scripts, docs, CI, lockfile or node_modules |
| Isolated install + smoke validation | Final VSIX installed into a fresh isolated profile as `nirqoba.nirqoba-syntax-highlighter@0.9.0` with 5 contributed configuration properties; 6/6 installed-package smoke checks passed (activation/version and language registration, symbols/completion/hover/navigation, diagnostics with expected codes/severities, `NRQ1018` range and real quick-fix application through VS Code code actions with immediate diagnostic refresh, live settings refresh with disabled state and outline, snippet expansion). |
| CI workflow | `.github/workflows/ci.yml` defined: unit tests Node 22/24, Extension Host under `xvfb`, packaging with required/forbidden content checks. **Not yet executed on GitHub** because nothing has been pushed. |
| Docs | README, ARCHITECTURE, CHANGELOG, STATUS, TODO, LICENSE and language references present and updated for 0.9.0 |
| Performance | Benchmarked against v0.8.0 in one session (`scripts/diagnostics-benchmark.js`, `scripts/cache-benchmark.js`). Large 18,001-line prebuilt-index default diagnostics **2.269 ms vs 11.669 ms** (~81% faster), structural **1.11 vs 7.19 ms**, symbol/declaration **0.16 vs 4.07 ms**, full analysis **33.87 vs 38.94 ms**, index **27.52 vs 30.42 ms**, config-change refresh per uncached option set **0.844 vs 4.528 ms** (cold open 30.79 ms). Medium prebuilt default **0.434 vs 1.185 ms**; malformed **0.100 vs 0.206 ms**; new-rules **1.068 vs 1.379 ms**. Adversarial: malformed 1,122 lines / 8,804 tokens / 1,441 diagnostics full 21.58 ms; quick-fix 722 lines / 641 diagnostics / 640 fixes full 2.96 ms. Quick-fix construction on a prebuilt index: 0.455 ms (new-rules), 0.449 ms (adv-malformed), 0.546 ms (adv-quickfix), 0.000 ms (zero diagnostics). Cached provider sequence large **13.62 vs 19.77 ms** (~31% faster); diagnostics in that benchmark medium **2.75 vs 4.00 ms**, large **16.37 vs 16.71 ms**; cached-steady timings within noise. |

## Gaps resolved since 0.8.0

| ID | Original gap | Resolution in 0.9.0 |
| --- | --- | --- |
| B5 | Diagnostics breadth was 29 codes | Added `NRQ1018` (unterminated block comment, 30 codes total); fixed `NRQ1006` false positive on `fn(...)` types inside generics and missed unclosed generics on visibility-prefixed declarations; fixed false positives on member accesses `foo.register`/`.mut`/`.borrow`/`.owned`. Missing-semicolon detection and `register` binding restrictions remain future work (see limitations). |
| — | No code actions | Added deterministic quick fixes for 7 diagnostic relationships with exact-edit tests, range and live-setting filtering, and immediate refresh after application. |
| — | Diagnostics pass had grown expensive in 0.8.0 | Cached per-index token facts and visibility contexts; indexed keyword/bracket/comment/literal occurrence lists; depth filtering for module/import rules; line-start binary search for quick-fix offsets; empty-diagnostics fast return. Large prebuilt default diagnostics ~81% faster than v0.8.0. |
| B7 | Fixture corpus | Expanded from 45 to 47 files (`precision_valid` valid fixture and `unterminated_block_comment` malformed fixture). |
| C1 | Extension Host tests | Expanded from 12 to 15 tests with quick-fix code actions, settings/range filtering and trait/missing-parameter fixes. |
| — | Differential baseline | Preserved v0.7.0 and v0.8.0 snapshots unchanged and added `v0.9.0-differential.json` (148,729 bytes, 10 synthetic cases). |

0.7.0 items A1 (icon), A3 (metadata), A4 (CI definition), A6 (`.vscodeignore`), B1–B4 (grammar/data/snippets), C2 (test discovery) remain complete and unchanged. 0.8.0 items C4 (five settings), per-option cache and offline audit remain complete and unchanged.

## Remaining gaps and external actions

| # | Item | Detail |
| --- | --- | --- |
| 1 | **Real publisher ID** | Replace placeholder `publisher: "nirqoba"` with the real Marketplace publisher ID; requires account ownership outside this workspace. |
| 2 | **Push and remote CI** | Branch, release commits and local tags `v0.7.0`/`v0.8.0`/`v0.9.0` have not been pushed. CI green status can only be confirmed after an authorized push or PR. |
| 3 | **Marketplace publication** | Not performed; requires publisher credentials and explicit authorization. |
| 4 | **Diagnostics breadth** | 30 rules remain intentionally conservative. Missing-semicolon checks and `register` binding `&`/escaping-closure restrictions were investigated and deliberately not implemented because the offline parser has no reliable statement/binding model for them; no diagnostic or auto-fix is guessed. Unknown-identifier/type/borrow/ownership analysis and cross-file intelligence remain out of scope. |
| 5 | **Settings depth** | Settings are the same five boolean toggles; there are no severity overrides, per-code ignore lists or workspace indexing. Quick fixes are supported; formatting remains out of scope. |
| 6 | **Optional product expansion** | Formatter, workspace index and type inference remain out of scope by design. |

## Bottom line

The 0.9.0 extension is locally release-ready for its advertised offline, single-document scope: grammar, verified stdlib data, snippets, 30 local diagnostic rules with settings, deterministic quick fixes, bounded caching and cached diagnostic scans, 47 fixtures, 228 unit tests, 15 real Extension Host tests, differential snapshots, CI definition, packaging and isolated VSIX validation are all in place. The only automatic blocker to a public Marketplace release is the external publisher identity (plus the authorized remote push/publication steps). The release comprises 26 conventional commits since `v0.8.0` with an annotated local `v0.9.0` tag.
