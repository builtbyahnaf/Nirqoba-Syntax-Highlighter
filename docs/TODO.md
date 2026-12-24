# TODO – Audit Follow-ups

Derived from `docs/STATUS.md` (v0.6.0 audit baseline, updated through the 0.8.0 release).
IDs match the gaps in `STATUS.md`.

## P0 – Release readiness

- [x] **A1 Icon** – Add `icon.png` (128×128) using the Nirqoba brand gradient and `"icon": "icon.png"` in `package.json`. Guarded by `test/release.test.js`.
- [ ] **A2 Publisher** – Set `publisher` to the real Marketplace publisher ID (requires the external account / `vsce create-publisher`). Current value `nirqoba` is a documented local placeholder.
- [x] **A3 Metadata** – Add `repository`, `bugs`, `homepage` URLs; drop `--allow-missing-repository` from the package script.
- [x] **A4 CI** – Add `.github/workflows/ci.yml` running unit tests on Node 22/24, real Extension Host tests under `xvfb`, and VSIX packaging with required/forbidden content checks. No release automation, publishing or secrets. Remote run awaits an authorized push/PR.
- [x] **A5 Tag** – Annotated local tags `v0.7.0` and `v0.8.0` exist at their release commits; neither has been pushed.
- [x] **A6 `.vscodeignore`** – Exclude `docs/**`, `ARCHITECTURE.md`, `.vscode-test/**` and development metadata; verified against the actual VSIX and CI checks.
- [x] Rebuild the final VSIX, inspect contents, install in an isolated VS Code profile and run installed-package smoke checks (activation/language, providers/navigation, new-rule diagnostics, live settings and disabled mode, snippets).

## P1 – Coverage hardening (completed in 0.7.0)

- [x] **B1 Ownership modifiers in grammar** – `manual`/`managed` ownership scopes, `managed<T>`/`manual<T>` memory types, `comptime`, `readonly`, `register` and `where` scopes; covered by scope tests.
- [x] **B2 Qualified-call receivers in grammar** – Added `math3d`, `text_map`, `random`, `terminal`; chained type-qualified calls restricted to `random.Rng`, `terminal.Terminal`, `terminal.KeyEvent`, with a negative test for local receivers.
- [x] **B3 Bundled data** – Added verified member/signature entries for `math3d`, `text_map`, `random`, `Rng`, `terminal`, `Terminal` and `KeyEvent`, plus their types; no APIs invented. Completion has 151 entries / 27 modules / 126 member APIs.
- [x] **B4 Snippets** – Added 12 snippets (closures, generic + `where`, `comptime`, `register`, ownership pointers, `@repr(C)`, channel, propagation, `?`, `Drop`); total 38 prefixes, validated by unit tests and real Extension Host snippet insertion.

## P1 – Diagnostic intelligence and configuration (completed in 0.8.0)

- [x] **B5 Diagnostics expansion** – Added 19 locally provable rules with catalog entries, exact-range tests, fixtures and README/ARCHITECTURE documentation:
  - Structural `NRQ1007`–`NRQ1017`: reserved `trait`, conflicting visibility, duplicate visibility (information), malformed generic parameter lists, duplicate generic parameters, malformed function signatures/missing parameter list, duplicate parameters, invalid `register` placement, invalid `mut` placement, invalid `borrow` qualifier, conflicting ownership qualifiers.
  - Declaration `NRQ2014`–`NRQ2021`: visibility misuse, interface method body, missing method body, `module` outside top level, `import` outside top level, duplicate module declaration (replaces `NRQ2001` for modules and suppresses cascade), import after top-level declaration (warning), invalid `main` signature.
- [x] **B7 Fixtures** – Expanded to 45 files (15 valid including a 1,627-line fixture, 30 malformed covering every one of the 29 codes, including warning and information severities) with diagnostics, indexing and scope assertions.
- [x] **C1 Extension Host experiments** – Expanded from 9 to 12 tests: live diagnostic settings refresh, disabled diagnostics staying cleared across isolated documents, and providers/navigation remaining functional while diagnostics are disabled.
- [x] **C4 Optional settings** – Added five resource-scoped boolean settings, all default `true` (`nirqoba.diagnostics.enabled`, `.structural`, `.declaration`, `.reference`, `.showInformation`), with live refresh of open documents, complete clearing when disabled and immediate selective updates. Every setting is documented in README/ARCHITECTURE.
- [x] **Diagnostics caching** – Added a bounded per-option cache (up to 32 normalized boolean combinations per document state) keyed by a five-bit option key, with correct invalidation on edit/close and per-document isolation. Default-option results remain on `state.diagnostics`.
- [x] **Benchmarking** – Extended `scripts/diagnostics-benchmark.js` with v0.7.0 comparisons, category breakdowns, per-option timings, config-change refresh and a new-rules corpus; no unexplained regressions and index/parse time unchanged.
- [x] **Differential snapshot** – Preserved `v0.7.0-differential.json` unchanged and added `v0.8.0-differential.json` plus `--write-v080`/`--check-v080` modes covering all 19 new codes.
- [x] **Offline audit** – `src/diagnosticDeclarations.js` included in the runtime file/resource audit; no LSP, compiler, external executable, network, telemetry, background service or runtime dependency added.

## P2 – Future diagnostics expansion (not part of 0.8.0)

- [ ] **B5 follow-ups** – Remaining locally provable candidates:
  - missing `;` at end of a statement that requires one (careful with `}`-terminated declarations and `match` expressions);
  - `register` binding with `&` or captured by an escaping closure;
  - additional placement/declaration checks only where the language reference makes them unambiguous.
- [ ] Type, borrow and ownership checking, unknown-identifier/member analysis, compiler-backed semantics, cross-file/import resolution and workspace intelligence remain out of scope unless deliberately scheduled.
- [ ] For every new code: add catalog entry, exact-range tests, fixtures, README/ARCHITECTURE updates, and intentionally refresh the differential baseline.
- [ ] Finer-grained settings (per-code toggles/severity overrides) only if requested; current settings are boolean only.

## P3 – Tooling / optional work

- [x] **C2 Test discovery** – `scripts/run-unit-tests.js` discovers every `test/*.test.js`, spawns `node --test`, and exits nonzero on failure. `npm test` / `npm run test:unit` use it.
- [x] Update README/ARCHITECTURE/CHANGELOG/STATUS/TODO and bump version to `0.8.0`.

## External / authorization-required steps

- [ ] Push `main` and tags `v0.7.0`/`v0.8.0`, then confirm the CI workflow is green on GitHub.
- [ ] Publish to the VS Code Marketplace after supplying the real publisher identity and explicitly authorizing publication.

## Explicitly out of scope (by design – do not treat as defects)

- Language server / LSP, compiler invocation, network, background process, telemetry.
- Formatter / code actions / semantic tokens / signature help / workspace symbols / cross-file or import resolution / type inference.
- Compiler-equivalent diagnostic semantics or compiler diagnostic numbering (extension `NRQxxxx` codes are independent).
- Incremental parsing (whole-document rebuild on edit is documented and benchmarked).
- Block comment nesting, `record`/`union` constructs (not in language), rename of modules and impl blocks.
- Complete compiler-equivalent diagnostics or a generated full standard-library table.

## Definition of done (v0.8.0 local release)

1. P0 local items complete; final VSIX built from the release commit, installed into a fresh isolated profile and passed installed-package smoke checks.
2. `npm test` green (199/199, 16 files), `npm run test:integration` green (12/12 in VS Code 1.146.0), and the VSIX contains only runtime assets, icon and standard package docs (22 entries).
3. README, ARCHITECTURE, STATUS, TODO and CHANGELOG match shipped behavior; version is `0.8.0` in `package.json` and `package-lock.json`.
4. Local annotated tag `v0.8.0` exists at the release commit; release history uses at least 25 meaningful conventional commits since `v0.7.0`. Remote push, remote CI confirmation and Marketplace publication remain external actions.
