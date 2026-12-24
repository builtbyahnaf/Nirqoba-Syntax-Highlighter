# TODO – Audit Follow-ups

Derived from `docs/STATUS.md` (v0.6.0 audit, updated for the 0.7.0 release).
IDs match the gaps in `STATUS.md`.

## P0 – Release readiness

- [x] **A1 Icon** – Add `icon.png` (128×128) using the Nirqoba brand gradient and `"icon": "icon.png"` in `package.json`. Guarded by `test/release.test.js`.
- [ ] **A2 Publisher** – Set `publisher` to the real Marketplace publisher ID (requires the external account / `vsce create-publisher`). Current value `nirqoba` is a documented local placeholder.
- [x] **A3 Metadata** – Add `repository`, `bugs`, `homepage` URLs; drop `--allow-missing-repository` from the package script.
- [x] **A4 CI** – Add `.github/workflows/ci.yml` running unit tests on Node 22/24, real Extension Host tests under `xvfb`, and VSIX packaging with required/forbidden content checks. No release automation, publishing or secrets. Remote run awaits an authorized push/PR.
- [x] **A5 Tag** – Annotated local tag `v0.7.0` prepared at the release commit; not pushed.
- [x] **A6 `.vscodeignore`** – Exclude `docs/**`, `ARCHITECTURE.md`, `.vscode-test/**` and development metadata; verify with the actual VSIX and CI checks.
- [x] Rebuild final VSIX, inspect contents, install in an isolated VS Code profile and run installed-package smoke checks (activation, language, symbols, completion, hover, diagnostics lifecycle, snippets).

## P1 – Coverage hardening (completed in 0.7.0)

- [x] **B1 Ownership modifiers in grammar** – `manual`/`managed` ownership scopes, `managed<T>`/`manual<T>` memory types, `comptime`, `readonly`, `register` and `where` scopes; covered by scope tests.
- [x] **B2 Qualified-call receivers in grammar** – Added `math3d`, `text_map`, `random`, `terminal`; chained type-qualified calls restricted to `random.Rng`, `terminal.Terminal`, `terminal.KeyEvent`, with a negative test for local receivers.
- [x] **B3 Bundled data** – Added verified member/signature entries for `math3d`, `text_map`, `random`, `Rng`, `terminal`, `Terminal` and `KeyEvent`, plus their types; no APIs invented. Completion now has 151 entries / 27 modules / 126 member APIs.
- [x] **B4 Snippets** – Added `closurefn`, `closure`, `genericfn`, `comptime`, `register`, `ownedptr`, `borrowptr`, `reprc`, `channel`, `propagate`, `try`, `impldrop`; total 38 prefixes, validated by unit tests and real Extension Host snippet insertion.
- [x] **B7 Fixtures** – Expanded to 25 files (15 valid including a 1,627-line fixture, 10 malformed covering every diagnostic code) with diagnostics, indexing and scope assertions.

## P2 – Future diagnostics expansion (not part of 0.7.0)

- [ ] **B5 New structural checks** – Candidate rules that are locally provable without type information:
  - missing `;` at end of a statement that requires one (careful with `}`-terminated declarations and `match` expressions);
  - `trait` used as a declaration (reserved keyword, compiler `NRQ3036`);
  - `register` binding with `&` or captured by an escaping closure;
  - mixed or duplicate ownership modifiers in one declaration.
- [ ] For every new code: add catalog entry, exact-range tests, README/ARCHITECTURE updates, and intentionally refresh the differential baseline.

## P3 – Tooling / optional work

- [x] **C2 Test discovery** – `scripts/run-unit-tests.js` discovers every `test/*.test.js`, spawns `node --test`, and exits nonzero on failure. `npm test` / `npm run test:unit` use it.
- [x] **C1 Extension Host tests** – `@vscode/test-electron` harness and 9-test suite covering providers, snippets, diagnostics lifecycle and cache behavior; passes locally in VS Code 1.146.0.
- [ ] **C4 Optional settings** – Consider `contributes.configuration` toggles (diagnostics on/off, completion on/off) only if requested; no settings were added in 0.7.0.
- [x] Update README/ARCHITECTURE/CHANGELOG and bump version to `0.7.0`.

## External / authorization-required steps

- [ ] Push `main` and tag `v0.7.0`, then confirm the CI workflow is green on GitHub.
- [ ] Publish to the VS Code Marketplace after supplying the real publisher identity and explicitly authorizing publication.

## Explicitly out of scope (by design – do not treat as defects)

- Language server / LSP, compiler invocation, network, background process, telemetry.
- Formatter / code actions / semantic tokens / signature help / workspace symbols / cross-file or import resolution / type inference.
- Incremental parsing (whole-document rebuild on edit is documented and benchmarked).
- Block comment nesting, `record`/`union` constructs (not in language), rename of modules and impl blocks.
- Complete compiler-equivalent diagnostics or a generated full standard-library table.

## Definition of done (v0.7.0 local release)

1. P0 local items complete; final VSIX installed from an isolated profile passed installed-package smoke checks.
2. `npm test` green (173/173), `npm run test:integration` green (9/9), and the VSIX contains only runtime assets, icon and standard package docs.
3. README, ARCHITECTURE, STATUS, TODO and CHANGELOG match shipped behavior; version is `0.7.0`.
4. Local annotated tag `v0.7.0` exists at the release commit. Remote push, remote CI confirmation and Marketplace publication remain external actions.
