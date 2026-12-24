# Project Readiness Report — Nirqoba for VS Code

**Audit date:** 2026-12-24
**Version audited:** `0.6.0` (git `main` @ `1ea4f2b`, no tags)
**Target language reference:** Nirqoba `0.996-prerelease` (`AGENTS.md` / `SYNTAX_GUIDELINES.md`)

---

## Verdict at a glance

| Question | Answer |
| --- | --- |
| Is it functional? | **Yes.** It loads, activates, and every advertised feature is implemented. 154/154 tests pass. |
| Is it missing anything? | **Nothing blocks local use.** Gaps are in *coverage depth* (grammar/data/diagnostics breadth), *publishing readiness*, and *automation* (CI, real-VS-Code E2E). |
| Ready to publish to Marketplace? | **Not yet.** Missing icon, real publisher ID, repository URL, CI, and a local packaging check (`vsce ls` works). |
| Ready for personal/local VSIX install? | **Yes.** `npm run package` → install VSIX works. |
| Remaining work | **~1–2 days for a clean public release**; **1–2 weeks for coverage hardening**; **multi-week for cross-file intelligence** (optional, by design). |
| Overall readiness | **~85% for its stated scope** (offline single-file language support). ~60% for a Marketplace-ready product. |

---

## What exists and works (verified)

### Shipped features

| Area | Status | Evidence |
| --- | --- | --- |
| Language registration (`.nrqba`, ID `nirqoba`, scope `source.nrqba`) | Complete | `package.json`, `test/manifest.test.js` |
| TextMate grammar (comments, strings, chars, numbers incl. quantized suffixes, declarations, keywords, types, builtins, operators, punctuation) | Complete for documented surface | `syntaxes/nirqoba.tmLanguage.json` (557 lines), `test/scopes.test.js` (tokenizes all 7 fixtures) |
| Language configuration (comments, brackets, auto-close, surrounding pairs, indent rules, block-comment continuation, folding, word pattern) | Complete | `language-configuration.json`, `test/language-config.test.js` |
| Snippets (26 prefixes) | Complete for core syntax | `snippets/nirqoba.json`, `test/snippets.test.js` (balanced + valid scopes) |
| Tokenizer + structural parser (offsets, lines/cols, comments, literals, bracket matching, declarations, hierarchy, generics, malformed recovery) | Complete | `src/parser.js`, `test/parser.test.js` |
| Symbol index (identity, scopes, qualified names, ambiguity, verified references) | Complete, document-scoped | `src/symbolIndex.js`, `test/symbolIndex.test.js` |
| Outline / document symbols | Complete | provider in `src/extension.js` |
| Go to Definition / Find References / Rename | Complete, conservative by design | providers in `src/extension.js` |
| Completion (syntax-aware contexts, `self.`, local types, imported modules, verified stdlib members) | Complete | `src/languageService.js`, `test/languageService.test.js` |
| Hover (bundled docs, qualified names, signature + example + notes) | Complete | `src/languageData.js` (137 entries, 22 modules) |
| Diagnostics (`NRQ1001`–`NRQ1006`, `NRQ2001`–`NRQ2003`, `NRQ3001`) | Complete for stated 10 rules | `src/diagnostics*.js`, `test/diagnostics.test.js` |
| Per-document analysis cache (versioned `WeakMap`, invalidate on change/close, delete diagnostics on close) | Complete | `src/documentState.js`, `test/documentState.test.js` |
| Offline guarantee (no LSP, no compiler, no network, no child process, no runtime deps) | Enforced by test | `test/offline.test.js` |

### Quality gates

| Gate | Result |
| --- | --- |
| Unit/integration suite (`npm test`, 14 files / 154 tests) | **All pass** (493 ms) |
| Differential snapshot vs v0.5.0 outputs (tokens, symbols, index, nav, rename, diagnostics, completion, hover) | Pass (`test/differential.test.js`) |
| Package file list (`vsce ls --no-dependencies`) | 19 files, only runtime + docs; no tests/scripts/context leaked |
| Performance | Documented and benchmarked in `ARCHITECTURE.md` (large 18k-line full pass 37.55 ms vs 248.49 ms in v0.5.0) |
| Docs | README, ARCHITECTURE, CHANGELOG, LICENSE, AGENTS, language references all present |

---

## Gaps found

### A. Release / marketplace readiness (blocking public publish)

| # | Gap | Detail |
| --- | --- | --- |
| A1 | **No icon** | Roadmap Phase 16 requires `icon.png` (128×128); `package.json` has no `icon` field. |
| A2 | **Placeholder publisher** | `publisher: "nirqoba"` is a local placeholder (README says so). Publishing requires a real Azure DevOps / Marketplace publisher ID. |
| A3 | **No `repository` / `bugs` / `homepage`** | Metadata absent; `npm run package` uses `--allow-missing-repository` as a workaround. Marketplace listing and "Report issue" links will be empty. |
| A4 | **No CI** | No `.github/` directory, no workflow running `npm test` / `vsce package`. Roadmap Phase 18 calls for PR tests + release artifact. |
| A5 | **No git tag for `0.6.0`** | Releases are only recorded in CHANGELOG; no version tags exist to anchor VSIX ↔ commit. |
| A6 | **`docs/` not excluded from VSIX** | `.vscodeignore` excludes `context/**` but not `docs/**`; these reports would be packaged unless excluded (minor, not harmful). |

### B. Coverage depth vs. current language reference

| # | Gap | Detail |
| --- | --- | --- |
| B1 | **Grammar: ownership modifiers incomplete** | `managed` is only highlighted before `<`; `manual` is not highlighted at all; `shared`/`out` only in specific lookahead contexts (`keywords` rules in grammar). Spec lists `managed` and `manual` as contextual keywords (`Part 1.5`). |
| B2 | **Grammar: some std module receivers not highlighted** | Qualified-call list covers 23 receivers but omits `math3d`, `text_map`, `random`, `terminal` (and the bundled non-std libs `win32`, `vulkan`, `audio`, `graphics`, `types`). Example probe: `math3d.mat4_identity();` leaves `math3d` unscoped. |
| B3 | **Completion / hover data is a subset** | 137 entries / 22 modules; `math3d`, `random`, `terminal`, `text_map` absent from the bundled module tables. Hover covers common entries only. Data is hand-bundled from the reference, not generated. |
| B4 | **Snippets cover core but not full surface** | No snippets for closures (`fn`/`\|x\|`), generics + `where`, `register`, `owned`/`borrow`, `@repr(C)`, `Result`/`Option`, channels/streams, `await for`, labels/goto, operator `impl`, `Drop`. |
| B5 | **Diagnostics cover 10 of the compiler catalog** | Only 10 local structural/symbol codes. No checks for missing semicolons, reserved `trait` usage (`NRQ3036`), const/register misuse, FFI calling-convention rules, etc. Documented as deliberate ("conservative"), but it is the largest functional gap relative to the compiler's diagnostic catalog. |
| B6 | **Parser/indexer quirks** | No local variable type inference (`value.field` unresolved), impl blocks/modules not renameable, duplicate names ambiguous, `record`/`union` not language constructs (correct). Some unusual formatting may yield incomplete outline (documented). |
| B7 | **Test fixtures are small** | 7 hand-written fixtures (`test/fixtures/`); no corpus of real compiler-verified `.nrqba` files from the language docs. Grammar regressions on rarer syntax (e.g. `is not`, closures, `where`) aren't fixture-pinned. |

### C. Tooling / maintainability

| # | Gap | Detail |
| --- | --- | --- |
| C1 | **No real-VS-Code E2E automation** | `test/extension.test.js` mocks the `vscode` module. Actual Extension Host checks (activation, provider wiring, diagnostics UI) were done manually per CHANGELOG ("isolated VS Code 1.146.0"). Nothing reruns those automatically. |
| C2 | **Explicit test-file list in `package.json`** | `scripts.test` enumerates 14 files. A new test file is silently skipped until the script is updated; a glob (`node --test test/*.test.js`) would remove that footgun. |
| C3 | **No formatter / code actions / semantic tokens / signature help / document highlight / workspace symbols / cross-file navigation** | Not implemented. Most are listed as intentional non-goals in README (`No formatter`, `No language server, by design`, `document-scoped`), so these are *product expansion options*, not defects. |
| C4 | **No user-facing settings or commands** | Zero `contributes.configuration` / `commands` — e.g. cannot toggle diagnostics or completion. Not required, but typical for a polished extension. |
| C5 | **Remaining perf limits (documented)** | Whole-document reanalysis on each edit (no incremental parsing); completion entries still scan text; large-file index build dominated by parse. Already measured and documented. |

---

## How much work remains?

| Track | Items | Rough effort | Needed for… |
| --- | --- | --- | --- |
| **Release polish** | icon, real publisher ID, repository/bugs/homepage, `.vscodeignore` `docs/**`, git tag `v0.6.0`, CI workflow (test + package) | **0.5–1.5 days** | Public Marketplace release |
| **Grammar/data hardening** | B1 ownership modifiers, B2 receivers, B3 data coverage, B4 snippets, B7 larger fixture corpus + scope assertions for closures/generics/`where`/ownership | **2–4 days** | Confidence against full `0.996-prerelease` surface |
| **Diagnostics expansion** | B5 add local, provable checks (missing `;` after terminator-required statements, `trait` reserved usage, `register` misuse, etc.) | **2–5 days** (risk-managed: each new code needs false-positive testing) | Closer parity with compiler checks |
| **Test automation** | C1 Extension Host smoke tests (`@vscode/test-electron` or manual checklist script), C2 test glob | **1–2 days** | Maintainer confidence |
| **Optional intelligence upgrades** | C3 cross-file/workspace index, import resolution, type inference for receivers, format provider, code actions | **2–4+ weeks** (contradicts current "single-file, no LSP" design; only if product direction changes) | Not required for stated scope |

**Bottom line:** the extension is genuinely functional and well-tested for what it claims. The shortest path to "done" is the ~1-day release polish track; the highest-value functional hardening is grammar/data coverage (B1–B4, B7). Everything else is either explicitly out of scope by design or a larger optional investment.
