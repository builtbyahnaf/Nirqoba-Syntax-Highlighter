# Project Readiness Report – Nirqoba for VS Code

**Audit date:** 2026-12-24
**Version audited:** `0.8.0` (built on the `0.7.0` release baseline)
**Target language reference:** Nirqoba `0.996-prerelease` (`AGENTS.md` / `SYNTAX_GUIDELINES.md`)

## Verdict at a glance

| Question | Answer |
| --- | --- |
| Is it functional? | **Yes.** It loads, activates, and every advertised feature is implemented. 199/199 unit tests and 12/12 real-VS-Code Extension Host tests pass. |
| Is it missing anything? | **No local blockers.** Remaining items are external publishing steps (real Marketplace publisher ID, pushing/tagging remotely, observing CI on GitHub) and deliberate future scope (compiler-equivalent semantics, more diagnostics, richer settings). |
| Ready to publish to Marketplace? | **Not by itself.** The package is release-ready locally, but the `publisher` value is still the local placeholder `nirqoba` and no remote CI run or publication has occurred. |
| Ready for personal/local VSIX install? | **Yes.** The 0.8.0 VSIX was built, inspected, installed into an isolated VS Code profile and smoke-validated. |
| Overall readiness | **Release-ready for its stated offline single-file scope.** Remote CI and Marketplace publication remain external actions requiring authorization. |

## What exists and works (verified)

### Shipped features

| Area | Status | Evidence |
| --- | --- | --- |
| Language registration (`.nrqba`, ID `nirqoba`, scope `source.nrqba`) | Complete | `package.json`, `test/manifest.test.js`, Extension Host activation test |
| TextMate grammar (comments, strings, chars, numbers, declarations, keywords, types, builtins, operators, ownership/memory modifiers, std receivers and chained std type calls) | Complete for documented surface | `syntaxes/nirqoba.tmLanguage.json`, `test/scopes.test.js`, `test/grammar.test.js`, `test/fixtures.test.js` |
| Language configuration (comments, brackets, auto-close, surrounding pairs, indent rules, block-comment continuation, folding, word pattern) | Complete | `language-configuration.json`, `test/language-config.test.js` |
| Snippets (38 prefixes) | Complete for documented surface | `snippets/nirqoba.json`, `test/snippets.test.js`, Extension Host snippet test |
| Tokenizer + structural parser (offsets, lines/cols, comments, literals, bracket matching, declarations, hierarchy, generics, malformed recovery) | Complete | `src/parser.js`, `test/parser.test.js` |
| Symbol index (identity, scopes, qualified names, ambiguity, verified references) | Complete, document-scoped | `src/symbolIndex.js`, `test/symbolIndex.test.js` |
| Outline / document symbols | Complete | provider in `src/extension.js`, Extension Host test |
| Go to Definition / Find References / Rename | Complete, conservative by design | providers in `src/extension.js`, Extension Host test |
| Completion (62 keywords, 60 types, 29 built-ins = 151 entries; 27 modules; 20 receiver tables with 126 verified member APIs) | Complete for bundled verified data | `src/languageData.js`, `test/languageService.test.js`, Extension Host test |
| Hover (bundled docs, qualified names, signature + example + notes) | Complete for bundled verified data | `src/languageData.js` |
| Diagnostics — **29 local codes** (`NRQ1001`–`NRQ1017`, `NRQ2001`–`NRQ2003`, `NRQ2014`–`NRQ2021`, `NRQ3001`) | Complete for stated 29 rules | `src/diagnostics.js`, `src/diagnosticCatalog.js`, `src/diagnosticShared.js`, `src/diagnosticStructural.js`, `src/diagnosticSymbols.js`, `src/diagnosticDeclarations.js`; extension codes are independent of compiler diagnostic numbering |
| Diagnostic settings (5 resource-scoped booleans, all default `true`, live refresh) | Complete | `package.json`, `src/extension.js`, `test/extension.test.js`, `test/manifest.test.js`, Extension Host settings tests |
| Per-document analysis cache (versioned `WeakMap`, refresh on change, cleanup on close) | Complete | `src/documentState.js`, `test/documentState.test.js`, Extension Host cache test |
| Per-option diagnostics cache (up to 32 normalized option combinations per document state; default result kept on `state.diagnostics`) | Complete | `src/documentState.js`, `test/documentState.test.js` |
| Offline guarantee (no LSP, no compiler, no network, no child process, no runtime deps) | Enforced by test | `test/offline.test.js` |
| Icon and repository/bugs/homepage metadata | Complete | `icon.png` (128×128), `package.json`, `test/release.test.js` |

### Diagnostic rules in 0.8.0

| Category | Codes | Notes |
| --- | --- | --- |
| Structural (`NRQ1xxx`) | `NRQ1001`–`NRQ1017` | v0.7.0 delimiters/literals/declarations/generics (`1001`–`1006`) plus reserved `trait` (`1007`), conflicting visibility (`1008`), duplicate visibility (`1009`, information), malformed generic parameter lists (`1010`), duplicate generic parameters (`1011`), malformed function signatures (`1012`), duplicate parameters (`1013`), invalid `register` placement (`1014`), invalid `mut` placement (`1015`), invalid `borrow` qualifier (`1016`) and conflicting ownership qualifiers (`1017`). |
| Declaration (`NRQ2xxx`) | `NRQ2001`–`NRQ2003`, `NRQ2014`–`NRQ2021` | v0.7.0 duplicates/impl/type alias (`2001`–`2003`) plus visibility misuse (`2014`), interface method body (`2015`), missing method body (`2016`), `module` outside top level (`2017`), `import` outside top level (`2018`), duplicate module declaration (`2019`, replaces `2001` for modules and suppresses the cascade), import after top-level declaration (`2020`, warning) and invalid `main` signature (`2021`). |
| Reference (`NRQ3xxx`) | `NRQ3001` | `self` used outside a method. |

All 19 new codes never guess types, identifiers, borrows or ownership semantics; they only report locally provable syntax/declaration structure. `NRQxxxx` codes are the extension's own numbering and do not correspond to compiler diagnostic numbers.

### Quality gates

| Gate | Result |
| --- | --- |
| Unit suite (`npm test`, automatic discovery across 16 `test/*.test.js` files) | **199/199 pass** (all 173 v0.7.0 tests preserved; 26 added) |
| Real VS Code Extension Host suite (`npm run test:integration`, VS Code 1.146.0) | **12/12 pass** (9 baseline tests plus live diagnostic settings refresh, disabled diagnostics staying cleared across isolated documents, and providers/navigation working while diagnostics are disabled) |
| Fixture corpus (`test/fixtures/`) | **45 files**: 15 valid (7 base + 8 expanded, including a 1,627-line fixture) and 30 malformed covering every diagnostic code, including warning/information severities; verified by `test/fixtures.test.js` |
| Differential snapshots | `test/snapshots/v0.7.0-differential.json` preserved unchanged and still matches; `test/snapshots/v0.8.0-differential.json` (67,471 bytes) locks all 19 new codes at exact ranges/severities; `v0.5.0-differential.json` preserved as historical baseline |
| Packaging | `nirqoba-syntax-highlighter-0.8.0.vsix`: **22 entries**, **83,977 bytes**, SHA-256 `D3C2AAA23163A48D57FCE5DF40B36EFC207EEE32DE24600D2C5E3B48E01C5FC9`; runtime assets + icon + standard README/CHANGELOG/LICENSE only; no tests, scripts, docs, CI, lockfile or node_modules |
| Isolated install + smoke validation | Final VSIX installed into a fresh isolated profile as `nirqoba.nirqoba-syntax-highlighter@0.8.0` with 5 contributed configuration properties; 5/5 installed-package smoke checks passed (activation/version and language registration, symbols/completion/hover/navigation, new-rule diagnostics with expected codes/severities, live settings refresh with disabled state and outline, snippet expansion). A pre-bump candidate VSIX also passed the same 5/5 checks. |
| CI workflow | `.github/workflows/ci.yml` defined: unit tests Node 22/24, Extension Host under `xvfb`, packaging with required/forbidden content checks. **Not yet executed on GitHub** because nothing has been pushed. |
| Docs | README, ARCHITECTURE, CHANGELOG, STATUS, TODO, LICENSE and language references present and updated for 0.8.0 |
| Performance | Benchmarked against v0.7.0 (`scripts/diagnostics-benchmark.js`): index/parse unchanged (large index 41.18 vs 41.09 ms); default full diagnostics pass costlier because more rules run (small 0.45 vs 0.37 ms, medium 9.15 vs 7.01 ms, large 67.78 vs 47.17 ms, malformed 1.30 vs 1.21 ms, declarations 8.42 vs 6.75 ms); new-rules corpus 6.64 ms for 725 diagnostics; config-change refresh reuses the index (large 5.703 ms per uncached option set vs 60.66 ms cold open, medium 0.620 vs 18.59 ms, malformed 0.073 vs 1.18 ms, declarations 0.503 vs 9.35 ms, new-rules 0.567 vs 5.88 ms); disabled master switch 0.0004 ms; cached-steady provider timings unchanged (medium 0.038 vs 0.058 ms, large 0.255 vs 0.302 ms) |

## Gaps resolved since 0.7.0

| ID | Original gap | Resolution in 0.8.0 |
| --- | --- | --- |
| B5 | Diagnostics breadth (10 rules) | Added 19 locally provable rules (`NRQ1007`–`NRQ1017`, `NRQ2014`–`NRQ2021`), including reserved `trait`, duplicate/conflicting visibility, generic/signature/parameter checks, modifier placement, interface/impl method bodies, module/import placement and `main` signature. Missing-semicolon detection and scope-dependent checks remain future work. |
| B7 | Fixture corpus | Expanded from 25 to 45 files (20 new malformed fixtures covering every new rule plus warning/information severities). |
| C1 | Extension Host tests | Expanded from 9 to 12 tests with live settings refresh, disabled-mode isolation and provider availability while disabled. |
| C4 | Optional settings | Added 5 documented resource-scoped boolean settings with v0.7.0-compatible defaults and live refresh; disabled diagnostics clear Problems entries without parsing or caching for diagnostics. |
| — | Per-option caching | Added bounded per-option diagnostics cache (max 32 keys per document state) with correct invalidation and document isolation. |
| — | Differential baseline | Preserved v0.7.0 snapshot and added a v0.8.0 snapshot covering all 19 new codes. |

0.7.0 items A1 (icon), A3 (metadata), A4 (CI definition), A6 (`.vscodeignore`), B1–B4 (grammar/data/snippets), C2 (test discovery) remain complete and unchanged.

## Remaining gaps and external actions

| # | Item | Detail |
| --- | --- | --- |
| 1 | **Real publisher ID** | Replace placeholder `publisher: "nirqoba"` with the real Marketplace publisher ID; requires account ownership outside this workspace. |
| 2 | **Push and remote CI** | Branch, release commits and local tags `v0.7.0`/`v0.8.0` have not been pushed. CI green status can only be confirmed after an authorized push or PR. |
| 3 | **Marketplace publication** | Not performed; requires publisher credentials and explicit authorization. |
| 4 | **Diagnostics breadth** | 29 rules remain intentionally conservative. Missing-semicolon checks, `register` binding `&`/escaping-closure restrictions, unknown-identifier/type/borrow/ownership analysis and cross-file intelligence remain future, risk-managed work. |
| 5 | **Settings depth** | Settings are boolean category toggles plus master enable and show/hide information; there are no severity overrides, per-code ignore lists, formatting, code actions or workspace indexing. |
| 6 | **Optional product expansion** | Formatter, code actions, workspace index and type inference remain out of scope by design. |

## Bottom line

The 0.8.0 extension is locally release-ready for its advertised offline, single-document scope: grammar, verified stdlib data, snippets, 29 local diagnostic rules with settings, bounded caching, 45 fixtures, 199 unit tests, 12 real Extension Host tests, differential snapshots, CI definition, packaging and isolated VSIX validation are all in place. The only automatic blocker to a public Marketplace release is the external publisher identity (plus the authorized remote push/publication steps). The release comprises 28 conventional commits since `v0.7.0` with an annotated local `v0.8.0` tag.
