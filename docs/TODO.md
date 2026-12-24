# TODO — Audit Follow-ups

Derived from `docs/STATUS.md` (audit of v0.6.0, 2026-12-24).
Ordered by priority. IDs match the gaps in STATUS.md.

---

## P0 — Release polish (public Marketplace readiness)

- [ ] **A1 Icon** — Add `icon.png` (128×128) at repo root and `"icon": "icon.png"` in `package.json`.
- [ ] **A2 Publisher** — Set `publisher` to the real Marketplace publisher ID (requires `vsce create-publisher` / Azure DevOps account).
- [ ] **A3 Metadata** — Add `repository`, `bugs`, `homepage` URLs to `package.json`; drop `--allow-missing-repository` from the `package` script once present.
- [ ] **A4 CI** — Add `.github/workflows/ci.yml`: `npm ci && npm test` on PR/push; `vsce package` artifact on tags.
- [ ] **A5 Tag** — Create annotated tag `v0.6.0` at current HEAD (and document the tagging scheme in README/CHANGELOG).
- [ ] **A6 `.vscodeignore`** — Add `docs/**` (and `context/**` already covered) so reports aren't packaged. Verify with `npx vsce ls --no-dependencies`.
- [ ] Re-run `npm run package`, install VSIX in a clean VS Code profile, and repeat the manual smoke checklist from CHANGELOG 0.6.0 (diagnostics, definition, references, symbols, completion, hover, rename).

---

## P1 — Coverage hardening (grammar, data, snippets)

- [ ] **B1 Ownership modifiers in grammar**
  - Highlight `managed` and `manual` in ownership positions (e.g. `managed`/`manual` before a type, pointer, or allocator-like token), matching Part 1.5/24 of `SYNTAX_GUIDELINES.md`.
  - Add scope tests for `manual`, `managed`, `shared`, `out` in contextual positions.
- [ ] **B2 Qualified-call receivers in grammar** — Extend the module receiver list with `math3d`, `text_map`, `random`, `terminal` (std) and decide whether to include bundled project libs (`win32`, `vulkan`, `audio`, `graphics`, `types`) or leave them unscoped by design. Add scope tests.
- [ ] **B3 Bundled data** — Add `math3d`, `random`, `terminal`, `text_map` modules and verified member/signature entries to `src/languageData.js` (only from `SYNTAX_GUIDELINES.md`; invent nothing). Add completion/hover tests.
- [ ] **B4 Snippets** — Add snippets for: closure (`fn` and `|x|` forms), generic function with `where` clause, `register` binding, `borrow ptr` param, `owned ptr`, `@repr(C)` struct, `Result`/`Option` handling, channel + `await`, `await for`, operator `impl`, `Drop` impl, label/goto. Keep bodies valid per syntax rules and let `test/snippets.test.js` verify balance/tokenization.
- [ ] **B7 Fixtures** — Grow `test/fixtures/` with realistic files covering closures, generics + bounds, ownership/allocators, operators (`is`, `is not`, `?`, `**`, shifts), nested generics, `attempt` blocks, channels/streams. Tokenize all and add targeted scope assertions.

---

## P2 — Diagnostics expansion (conservative, false-positive tested)

- [ ] **B5 New structural checks** — Candidate rules that are locally provable without type info:
  - missing `;` at end of a statement that requires one (after `);`, `];`, binding with initializer, `return expr`, etc.) — careful with `}`-terminated declarations and `match` expressions;
  - `trait` used as a declaration (reserved keyword, compiler `NRQ3036`);
  - `register` binding with `&` or captured by escaping closure;
  - mixed/duplicate ownership modifiers in one declaration.
- [ ] For every new code: add catalog entry in `diagnosticCatalog.js`, exact-range tests in `test/diagnostics.test.js`, update README diagnostic table and ARCHITECTURE pass list, and re-check the v0.5.0 differential snapshot policy (new codes may require updating the snapshot baseline intentionally).
- [ ] Keep the "deliberately not reported" list in README in sync.

---

## P3 — Tooling and maintainability

- [ ] **C2 Test discovery** — Change `scripts.test` to `node --test test/*.test.js` (or equivalent glob) so new test files are never silently skipped. Verify same 154 tests run.
- [ ] **C1 Extension Host smoke test** — Add an automated Extension Host run (e.g. `@vscode/test-electron` script) that opens fixtures, activates, and asserts provider/diagnostic behavior against the real `vscode` API. Keep existing mock tests for speed.
- [ ] **C4 Optional settings** — Consider `contributes.configuration` toggles (diagnostics on/off, completion on/off) only if requested; keep defaults identical.
- [ ] Update README/ARCHITECTURE/CHANGELOG and version bump (minor) when P1/P2 land.

---

## Explicitly out of scope (by design — do not treat as defects)

- Language server / LSP, compiler invocation, network, background process, telemetry.
- Formatter / code actions / semantic tokens / signature help / workspace symbols / cross-file or import resolution / type inference.
- Incremental parsing (whole-document rebuild on edit is documented and benchmarked).
- Block comment nesting, `record`/`union` constructs (not in language), rename of modules and impl blocks.

---

## Definition of done (v0.7.0 / public release)

1. P0 complete; VSIX installed from a clean profile passes the manual smoke checklist.
2. `npm test` green (including new B1–B5 tests) and `npx vsce ls --no-dependencies` contains only runtime assets, docs, and icon.
3. README diagnostic table, feature list, and limitations match shipped behavior; CHANGELOG has a dated entry and version bumped.
4. Git tag exists for the release and CI is green on `main`.
