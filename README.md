# Nirqoba for VS Code

Offline language support for **Nirqoba**, a general-purpose programming language. The extension gives `.nrqba` files syntax highlighting, comment and bracket behaviour, smart indentation, folding, snippets, an outline, document navigation, safe local rename, context-aware completion, bundled hover help, trustworthy configurable local diagnostics and safe local quick fixes.

## Fully offline

This extension is self-contained. It uses only the VS Code API, bundled grammar files, bundled snippets and local JavaScript modules.

It does **not** use or need:

- a language server or LSP client;
- the Nirqoba compiler;
- an external executable;
- a background process;
- a network connection or remote service;
- downloaded language tooling.

Every editor feature works immediately after installation, with no other setup.

## Language identity

| Item | Value |
| --- | --- |
| Language name | Nirqoba |
| Language ID | `nirqoba` |
| File extension | `.nrqba` |
| TextMate scope | `source.nrqba` |

## Features

### Syntax highlighting

The TextMate grammar covers:

- `//` line comments, `/* */` block comments and `/** */` documentation comments.
- Double-quoted strings and single-quoted character literals, with valid escapes (`\n`, `\r`, `\t`, `\e`, `\0`, `\\`, `\"`, `\'`, `\xNN`) and invalid escapes marked as such.
- Decimal, hexadecimal and binary numbers, digit separators (`1_000_000`) and numeric suffixes.
- Modules, imports (including quoted paths and aliases), functions, structs, enums, classes, interfaces, type aliases and `impl` blocks.
- Control flow, exception handling (`attempt`, `fetch_error`, `error_type`, `fallback`, `resolve`, `propagate`), async and task keywords, plus `where`, `register`, `comptime` and `readonly`.
- Visibility and storage modifiers, calling conventions, ownership and pointer modifiers, including contextual `manual` and `managed` and the memory types `managed<T>` and `manual<T>`.
- Primitive, quantized, memory and concurrency types, `Result`, `Option`, standard-library types (`Vec3`, `Vec4`, `Mat4`, `Rng`, `Terminal`, `KeyEvent`) and their variants.
- Built-in functions (including `static_assert`), qualified standard-library calls, chained standard-library type calls such as `random.Rng.new(...)` and `terminal.KeyEvent...`, and `@repr(C)`.
- Operators and punctuation, including `=>`, `->`, `?`, `...`, `<<=`, `&&`, `OR`, `..` and `..=`.

Comments and strings take precedence over keyword matching.

### Editor behaviour

- `//` and `/* */` comments for toggle-comment and block-comment commands.
- Bracket matching and auto-closing for `{}`, `[]`, `()` and quotes.
- Quote auto-closing is disabled inside strings and comments.
- Indentation increases after an unclosed `{` and decreases on `}`.
- New lines inside `/* */` and `/** */` comments continue with ` * `.
- Folding for brace-delimited blocks, plus `// #region` and `// #endregion` markers.
- A Nirqoba-aware word pattern for word movement and selection.

### Snippets

Type a prefix and press Tab. Available snippets:

Core: `fn`, `main`, `module`, `import`, `importas`, `struct`, `enum`, `class`, `interface`, `impl`, `if`, `while`, `for`, `switch`, `match`, `async`, `task`, `attempt`, `attemptblock`, `let`, `var`, `const`, `ptr`, `defer`, `extern`, `doc`.

Additional snippets (38 prefixes in total): `closurefn`, `closure`, `genericfn`, `comptime`, `register`, `ownedptr`, `borrowptr`, `reprc`, `channel`, `propagate`, `try`, `impldrop`.

All snippet bodies use syntax from the Nirqoba language reference, and snippet expansion is exercised in the real VS Code Extension Host suite. `trait` is not offered because the language reserves it; use `interface` with `impl`.

### Local editor intelligence

These features run locally and do not need a server, compiler, network connection or background process:

- **Outline / document symbols:** modules, functions, structs, classes, enums, interfaces, type aliases, impls, fields, enum variants and methods appear in the Outline view and breadcrumbs. Nested declarations keep their syntactic parent, and ranges include multiline declarations.
- **Go to Definition:** jump to locally identifiable functions, methods, structs, classes, interfaces, enums, type aliases, modules, fields and enum variants. References before or after the declaration resolve from structural context, not from spelling alone.
- **Find References:** list the verified references to a local symbol in the current document. The declaration is included when VS Code asks for it. Comments, strings and unrelated identifiers are ignored.
- **Rename Symbol:** rename a locally identifiable declaration and its verified references in the current document. The new name must be a valid Nirqoba identifier and must not be a reserved name. Rename refuses ambiguous declarations, unresolved occurrences, conflicts and names that a local binding would shadow.
- **Context-aware completion:** 151 entries (62 keywords, 60 types and 29 built-ins), 27 standard modules and 126 verified qualified member APIs across 20 receivers, filtered by the syntax at the cursor. Type positions also offer local types, and `import` offers modules already imported by the document. Examples: modules after `import`, types after `let`/`var`/`as`/`->` and inside generic argument lists, and module APIs after `memory.`, `list.`, `task.`, `math3d.`, `text_map.`, `random.`, `terminal.` and other known receivers. Qualified receiver types such as `Rng`, `Terminal` and `KeyEvent` expose their verified methods. `self.` lists fields and methods of the enclosing class, struct, interface or impl block.
- **Hover help:** bundled documentation with the name, category, description, signature, a short Nirqoba example and usage notes where the language reference provides them. Qualified names such as `memory.allocate`, `math3d.mat4_identity` and `terminal.Terminal.new` resolve to the matching member entry.
- **Local diagnostics:** 30 reliable structural, declaration and scope rules appear in the Problems panel and as squiggles while you edit. Diagnostics refresh on open, change and save, refresh immediately when their settings change, and clear when the document closes. Categories and informational findings can be toggled in VS Code settings (see [Diagnostic settings](#diagnostic-settings)). They use only the local parser and symbol index; no compiler is run.
- **Safe local quick fixes:** the lightbulb / Code Actions menu offers deterministic, minimal edits for a small set of structural diagnostics when the parser proves the correction (see [Quick fixes](#quick-fixes)). Unsupported or ambiguous diagnostics are left untouched.

The local parser tokenizes comments, strings and character literals so braces and declaration-like words inside them cannot change the outline. It matches braces and brackets, then reads declarations from tokens rather than line patterns. A local symbol index adds declaration identity, parent scope, qualified names and verified reference ranges. A separate diagnostic engine runs over a prebuilt index.

In the VS Code adapter, diagnostics, outline, definition, references, rename and completion share one versioned analysis per open document. `src/documentState.js` stores that state in a `WeakMap` keyed by the document object. A numeric `document.version` is authoritative; unversioned documents compare their current text. Change events invalidate the state before the refresh, and close events invalidate it and delete the document's diagnostics, so closed documents are not retained. Diagnostic results are cached per document state for each normalized option combination (at most 32, because the five settings are boolean), so changing a setting refreshes diagnostics from the existing index without re-parsing or re-indexing. Each edit still rebuilds the full index; incremental parsing is not used. This is a lightweight syntactic parser: it does **not** type-check, resolve imports or evaluate expressions.

Navigation is document-scoped. It resolves fields through `self.` and struct-literal labels when the owning type is unambiguous. It does not infer the type of an arbitrary receiver, so `value.field` on a local variable returns no definition or reference. Methods resolve through `self.`, a local type name, or an unqualified call in the enclosing scope. Duplicate declarations with the same name in one scope are treated as ambiguous and produce no navigation result.

Completion is syntax-aware, not type-aware. `self.` and local type suggestions use declarations found in the current document; other member menus come from a fixed list of verified standard-library APIs. No standard-library function is invented.

## Diagnostics

Diagnostics are intentionally conservative. A problem is reported only when the local tokenizer, structural parser or symbol index can establish it without guessing about types, imports or compiler semantics.

| Code | Severity | Detection rule |
| --- | --- | --- |
| `NRQ1001` | Error | A `(`, `[` or `{` is still open at the end of the document. Only the deepest remaining opener is reported, with related information for outer openers. |
| `NRQ1002` | Error | A closing delimiter has no matching opener. |
| `NRQ1003` | Error | A closer does not match the innermost opener. Recovery discards the mismatched fragment and suppresses a residual unclosed outer delimiter from the same damage. |
| `NRQ1004` | Error | A string or character literal has no closing quote on its line. Escaped quotes and backslashes are respected. |
| `NRQ1005` | Error | `module`, `function`, `struct`, `class`, `enum`, `interface` or `type` is followed by something other than an identifier. |
| `NRQ1006` | Error | A declaration generic list starts with `<` and reaches a body or terminator without a matching `>`. Statically incomplete input at end of file is not reported. |
| `NRQ1007` | Error | The reserved `trait` keyword is used in a declaration position; use `interface` with `impl` instead. Qualified `receiver.trait` and `receiver::trait` accesses are ignored. |
| `NRQ1008` | Error | A declaration or field prefix combines two different visibility modifiers (`public`, `private`, `protected`). The conflicting modifier is marked and the first modifier is shown as related information. |
| `NRQ1009` | Information | A declaration or field prefix repeats the same visibility modifier. The repeated modifier is marked and the first is shown as related information. |
| `NRQ1010` | Error | A closed declaration generic parameter list has an empty segment (such as `<, T>`) or a parameter that is neither a name nor `const Name: Type`. |
| `NRQ1011` | Error | The same generic parameter name appears more than once in one generic list. The later parameter is marked and the first is shown as related information. |
| `NRQ1012` | Error | A function or method header reaches `{`, `;` or `}` without a parameter list, or a closed parameter list contains an empty segment (such as `(, int x)` or a trailing comma). |
| `NRQ1013` | Error | The same parameter name appears more than once in one function or method parameter list. The later parameter is marked and the first is shown as related information; variadic segments are skipped. |
| `NRQ1014` | Error | `register` is not immediately followed by `let` or `var`. |
| `NRQ1015` | Error | `mut` is not immediately preceded by `borrow`. |
| `NRQ1016` | Error | `borrow` is not followed by `ptr` or `array_view<...>` (optionally with `mut` and a source lifetime label before `array_view`). |
| `NRQ1017` | Error | Two ownership qualifiers (`owned`, `shared`, `managed`, `manual`, `borrow`) appear adjacent in one type prefix, optionally with `ptr` between them. The second qualifier is marked and the first is shown as related information. |
| `NRQ1018` | Error | A block comment starts with `/*` but reaches the end of the document without a closing `*/`. The comment token range is marked. Block comments do not nest; `/**/` is valid and `/*/` is unterminated. |
| `NRQ2001` | Error | Two or more navigable declarations have the same name in the same parent scope. The later declaration is marked and the first is shown as related information. Duplicate top-level `module` declarations are reported as `NRQ2019` instead. |
| `NRQ2002` | Error | An `impl` header with a body is missing its interface, `for` keyword or target type. |
| `NRQ2003` | Error | A finished `type` alias ends with `;` but has no `=`. |
| `NRQ2014` | Error | A visibility modifier appears somewhere other than a declaration or field prefix: on `let`/`var`/`const` bindings, enum variants, interface methods, `impl` declarations or ordinary statements. One report is produced per statement segment. |
| `NRQ2015` | Error | A method declared directly inside an `interface` has a `{ ... }` body; interface method signatures must end with `;`. The opening brace is marked. |
| `NRQ2016` | Error | A non-`extern` method declared in a `struct`, `class` or `impl` block ends with `;` instead of a body. The semicolon is marked. |
| `NRQ2017` | Error | A `module` declaration appears inside a brace-delimited block instead of at the top level. |
| `NRQ2018` | Error | An `import` declaration appears inside a brace-delimited block instead of at the top level. |
| `NRQ2019` | Error | A file has more than one top-level `module` declaration. The later `module` keyword is marked and the first is shown as related information; this replaces the generic duplicate-declaration report for modules. |
| `NRQ2020` | Warning | A top-level `import` appears after the first top-level declaration (`function`, `struct`, `class`, `enum`, `interface`, `impl`, `type`, `let`, `var` or `const`). The import keyword is marked and the first declaration is shown as related information. |
| `NRQ2021` | Error | A top-level, non-`extern`, unannotated `main` declares parameters or has a return type other than a single `int` or `void` token. Parameter declarations and the return type are reported separately. |
| `NRQ3001` | Error | `self` appears outside a method of a class, struct, interface or `impl` block. One report is produced for each affected scope. |

Codes are grouped by settings category: `NRQ1xxx` are structural rules, `NRQ2xxx` are declaration rules (with `NRQ2020` a warning) and `NRQ3xxx` are local reference rules. `NRQ1009` is the only informational diagnostic. These extension codes are independent of compiler diagnostic numbering; a matching number does not mean the compiler emits the same diagnostic.

Diagnostics ignore comments and literal contents. Nested `()`, `[]` and `{}` are matched with a stack. Malformed declarations suppress their downstream unclosed-body symptom, a duplicate top-level `module` is reported only as `NRQ2019` rather than also as `NRQ2001`, and duplicate diagnostics for the same issue are removed. A parse or index is never repeated merely to run another pass, and changing a diagnostic setting never re-parses or re-indexes the document.

### Quick fixes

Quick fixes are offered through VS Code's Code Actions (lightbulb) menu only for diagnostics the local parser can correct without guessing. Each fix is deterministic, preserves surrounding formatting and carries only the minimal edit required:

| Diagnostic | Quick fix |
| --- | --- |
| `NRQ1007` (reserved `trait`) | Replace `trait` with `interface`, only when the body contains method signatures only (no fields, bodies or other members). |
| `NRQ1008` (conflicting visibility) | Remove the later conflicting visibility modifier and one adjacent space or tab. |
| `NRQ1009` (duplicate visibility) | Remove the repeated visibility modifier and one adjacent space or tab. |
| `NRQ1012` (malformed parameter list) | Remove an unexpected comma, or insert `()` after the function or method name (including closed generics) when the parameter list is missing. |
| `NRQ1014` (`register` placement) | Swap directly adjacent `var`/`let` and `register`, preserving the separating space or tab. |
| `NRQ1017` (conflicting ownership) | Remove the later conflicting ownership qualifier and one adjacent space or tab. |
| `NRQ2014` (visibility misuse) | Remove the misplaced visibility modifier and one adjacent space or tab. |

Quick fixes skip diagnostics they cannot prove, including unsupported rules, ambiguous ownership/parameter cases, `trait` bodies that are not signature-only, and anything inside comments or strings. Actions follow live diagnostic settings and refresh immediately after edits or after applying a fix. No auto-fix is advertised for a rule that is not listed above.

### Diagnostic settings

Diagnostics can be configured in VS Code settings under **Nirqoba › Diagnostics**. Every setting is a boolean scoped to the resource and defaults to `true`, so the default configuration reports all 30 diagnostics. Changing any of them refreshes open Nirqoba documents immediately, without reloading VS Code.

| Setting | Default | Effect |
| --- | --- | --- |
| `nirqoba.diagnostics.enabled` | `true` | Master switch. When `false`, all diagnostics are cleared from the Problems panel for the document; the document is not parsed or re-indexed for diagnostics. |
| `nirqoba.diagnostics.structural` | `true` | Enables the structural rules `NRQ1001`-`NRQ1018` (delimiters, literals, malformed declarations, visibility modifiers, generics, signatures, `register`, `mut`, `borrow`, ownership combinations and unterminated block comments). |
| `nirqoba.diagnostics.declaration` | `true` | Enables the declaration rules `NRQ2001`-`NRQ2003` and `NRQ2014`-`NRQ2021` (duplicates, `impl` and type aliases, visibility misuse, method bodies, module/import placement and `main` signatures). |
| `nirqoba.diagnostics.reference` | `true` | Enables the local reference rule `NRQ3001` (`self` outside a method). |
| `nirqoba.diagnostics.showInformation` | `true` | Shows or hides informational diagnostics (`NRQ1009`, duplicate visibility modifiers). Warnings such as `NRQ2020` are not affected. |

Example `settings.json`:

```json
{
  "nirqoba.diagnostics.structural": false,
  "nirqoba.diagnostics.showInformation": false
}
```

Turning off one category leaves the other categories active. Disabling the master switch does not affect outline, navigation, rename, completion, hover or snippets.

### What is deliberately not reported

- **Unknown identifiers and calls.** The extension has no import resolution or compiler symbol table, so it cannot distinguish a valid external name from a typo. It does not label every unknown identifier as undefined.
- **Receiver members.** `value.field` needs type inference; unknown receivers are not errors here.
- **Type, borrow, lifetime, numeric and overload errors.** These need compiler semantics and are outside the local model. Ownership and borrow checks are limited to the syntactic placement of qualifiers (`register`, `mut`, `borrow` and conflicting ownership keywords), not whether a borrow is valid or outlives its referent.
- **Interface conformance and missing implementations.** Missing method bodies and interface method bodies are now checked structurally (`NRQ2015`, `NRQ2016`), but the extension does not verify that a type implements every interface member or that the body content is correct.
- **Ambiguous local references.** A duplicate declaration is reported as a declaration problem, but references to the ambiguous name are not additionally reported.
- **Incomplete editing states.** An unfinished type alias, generic list, signature or declaration without a body is not invented as an error when the parser cannot establish malformation.
- **Missing semicolons and `register` binding restrictions.** There is no reliable offline statement parser or local binding offset index yet, so missing-semicolon checks and `register` with `&` or captured by an escaping closure are not reported. These remain documented future candidates rather than guesses.
- **Compiler diagnostics generally.** This is not a replacement for the Nirqoba compiler. The extension reports only the 30 local rules listed above, and its `NRQxxxx` numbers are its own; they are not compiler error codes.

Diagnostics update synchronously from the current document. There are no timers, background workers or arbitrary debounce delays.

`scripts/diagnostics-benchmark.js` measures generated small, medium, large, deeply nested, malformed, declaration-heavy and new-rules files, plus adversarial generic, visibility, malformed and quick-fix corpora. A same-session comparison of `v0.8.0` and `v0.9.0` on the large 18,001-line file shows cached diagnostic reuse and indexed scans cut the default prebuilt-index diagnostics pass from 11.67 ms to 2.27 ms (about 81% faster), structural checks from 7.19 ms to 1.11 ms, symbol checks from 4.07 ms to 0.16 ms and full analysis from 38.94 ms to 33.87 ms (index building dropped from 30.42 ms to 27.52 ms in that run). Config-change refresh on that file fell from 4.528 ms to 0.844 ms per uncached option set versus 30.79 ms cold open; medium default diagnostics fell from 1.185 ms to 0.434 ms, malformed from 0.206 ms to 0.100 ms and new-rules from 1.379 ms to 1.068 ms. Quick-fix construction on a prebuilt index takes under 1 ms even on diagnostic-heavy input (adversarial 641 diagnostics / 640 fixes: 0.546 ms; adversarial malformed 1,441 diagnostics / 480 fixes: 0.449 ms; zero-diagnostic files return in 0.000 ms). Disabling diagnostics returns immediately without parsing. Timings vary under background load, and no incremental parsing is involved.

For the v0.9.5 stabilization candidate, the same benchmark scripts and a new `scripts/stabilization-benchmark.js` (`npm run bench:stabilization`) were run against a clean `v0.9.0` worktree in the same session. The candidate fixes stack-overflow failures on deeply nested declarations (5,000 nested structs now parse in 8.99 ms, index in 24.89 ms and analyze in 22.53 ms; 12,000 nested structs complete in 15.46 / 37.76 / 61.83 ms, where v0.9.0 throws `RangeError`), keeps 20,000-token malformed inputs linear, refreshes a 1,801-line document after each edit in 4.26 ms, keeps repeated cached definition lookups at 0.0013 ms, and retains no measurable cache growth after 400 open/close cycles or 80 edits of one document. Cold extension activation in a fresh Node process is within noise of v0.9.0 (1.79 ms median versus 1.66 ms). Large-file full analysis is 33.83 ms versus 33.25 ms and index construction 27.90 ms versus 26.87 ms in that run (shared-machine variance; no meaningful regression), while large prebuilt symbol diagnostics fell from 0.83 ms to 0.17 ms because declaration-end lookup is now binary-search based. `ARCHITECTURE.md` has runtime details, methodology and complete tables.

## Testing and CI

```sh
npm test                    # discovers and runs every test/*.test.js unit file
npm run test:integration    # runs the real VS Code Extension Host suite
npm run package             # builds the VSIX (prepublish runs npm test)
```

The unit runner (`scripts/run-unit-tests.js`) automatically discovers all `test/*.test.js` files, so new test files are never silently skipped. The 234-test suite covers the tokenizer, parser, symbol index, navigation, completion, hover, diagnostics for all 30 rules, quick-fix edits and edge cases, diagnostic options and per-option cache behavior, cache lifecycle, optimization cache reuse, snippets, grammar scopes, a 47-file fixture corpus (16 valid and 31 malformed), the preserved v0.7.0 and v0.8.0 differential snapshots plus the v0.9.0 diagnostic snapshot, offline boundaries, release metadata and manifest settings defaults. Six v0.9.5 regression tests cover CRLF escaped string continuations, nested-generic type-alias termination, mismatch-safe bracket recovery, and iterative parsing, indexing, analysis, scope lookup and document-symbol conversion for thousands of nested declarations.

The Extension Host suite uses `@vscode/test-electron` with real VS Code and no compiler. Its 15 tests activate the extension and verify language/provider registration, completion, hover, definition, references, rename, document symbols, snippet expansion, diagnostics open/edit/close behavior, per-document cache reuse, refresh and cleanup, live diagnostic setting changes refreshing open documents, disabled diagnostics staying cleared across isolated documents, providers and navigation continuing to work while diagnostics are disabled, quick-fix code actions applying edits and refreshing diagnostics immediately, unsupported diagnostics being skipped while settings are followed, and missing-parameter and signature-only trait quick fixes. Set `VSCODE_EXECUTABLE_PATH` to use an installed VS Code; otherwise the harness downloads a stable VS Code build for testing. Extension Host tests and test tooling are development-only and are not shipped in the VSIX.

GitHub Actions (`.github/workflows/ci.yml`) runs on pull requests and pushes to `main`: unit tests on Node 22 and 24, Extension Host tests under `xvfb`, and VSIX packaging with required/forbidden content checks. CI never publishes or uses release secrets.

## Installation

### From a VSIX file

```sh
code --install-extension nirqoba-syntax-highlighter-0.9.5.vsix
```

Reload VS Code after the install. Open any `.nrqba` file. The status bar shows **Nirqoba** and highlighting starts at once.

### From source

```sh
npm install
npm test
npm run package
```

`npm run package` writes the VSIX to the project root. It runs the test suite first. Run `npm run test:integration` separately to exercise the real VS Code Extension Host.

## Requirements

VS Code 1.85 or later. The Extension Host suite was executed locally on Windows against VS Code 1.85.0 (the declared minimum) and 1.146.0 (current stable at audit time), both 15/15 passing. Linux and macOS were not executed in this environment and remain unverified locally. There are no runtime dependencies and no compiler requirement.

## Current limitations

- **Document-scoped navigation only.** Definition, references and rename work inside one open document. There is no workspace index, cross-file resolution, import resolution or compiler symbol table.
- **Syntactic resolution only.** The parser recognises documented declaration syntax and can miss deliberately unusual formatting. It does not type-check, infer the type of arbitrary receivers, support overloads or follow imported symbols. Unqualified calls use lexical scope; fields need `self.` or a resolved struct-literal type.
- **Rename is deliberately conservative.** It refuses module names, impl blocks, ambiguous declarations, unresolved calls or members, conflicting names and names shadowed by a local binding. Unresolved occurrences remain untouched because changing them could corrupt the source.
- **Syntax-aware completion only.** Context detection is line-local and heuristic. It does not resolve modules, types or scopes; member menus are limited to verified standard-library APIs and declarations in the current document. Bundled standard-library data is a curated, reference-verified subset (151 completion entries, 27 modules, 126 member APIs), not a generated copy of the complete standard library.
- **Local syntactic diagnostics only.** The Problems panel reports only problems the local parser and symbol index can prove, using the 30 rules above. It does not type-check, resolve imports, validate receiver members, check borrow/lifetime semantics or reproduce compiler diagnostics. Its `NRQxxxx` codes are independent of compiler diagnostic numbering. Use the Nirqoba compiler for complete validation.
- **Quick fixes are intentionally narrow.** Only the seven diagnostic/fix relationships in [Quick fixes](#quick-fixes) are offered. The extension never invents a fix for duplicates, unknown symbols, missing semicolons, malformed generics or ambiguous parameter/ownership cases; unsupported diagnostics simply show no code action. Missing-semicolon and `register` binding (`&`/escaping closure) checks are not implemented because the offline parser does not provide a reliable statement/binding model for them.
- **Diagnostic settings are toggles, not a rule editor.** The five boolean settings enable or disable the master switch, the three categories and informational findings. Individual rules, severities and custom messages cannot be configured.
- **Some unresolved references are intentionally quiet.** Imported modules, external symbols and unknown identifiers are not marked undefined because cross-file resolution is unavailable. A limitation of the extension is not presented as a language error.
- **Diagnostics are conservative near incomplete edits.** A finished malformed construct is reported; a declaration that is merely unfinished at the end of the file is usually left alone until it can be classified. `main` checks skip `extern`, annotated or calling-convention headers, and malformed headers.
- **Whole-document reanalysis after edits.** The cache avoids rebuilds for repeated provider calls on an unchanged document, and diagnostic setting changes reuse the cached index. An edit invalidates that document's cached index and diagnostics, and the next operation re-tokenizes and re-indexes the whole document. There is no incremental parsing.
- **No formatter.** The extension does not change whitespace or code layout.
- **No language server, by design.** There is no LSP client, server process or remote service, now or as a hidden fallback.
- **`trait` is reserved.** It is highlighted but not offered in snippets.
- **Block comments do not nest.** The language ends a block comment at the first `*/`.
- **Lexical highlighting.** Generated or macro-like code that breaks the documented syntax can be coloured incorrectly.

## Architecture

| Part | Source |
| --- | --- |
| Language registration, grammar and snippets | `package.json` contributions |
| Editor configuration | `language-configuration.json` |
| Syntax rules | `syntaxes/nirqoba.tmLanguage.json` |
| Tokenizer and structural parser | `src/parser.js` |
| Bundled completion and hover data | `src/languageData.js` |
| Context detection and service facade | `src/languageService.js` |
| Document symbol index and navigation | `src/symbolIndex.js` |
| Diagnostic catalog and shared helpers | `src/diagnosticCatalog.js`, `src/diagnosticShared.js` |
| Structural diagnostic passes | `src/diagnosticStructural.js` |
| Duplicate, impl, type-alias and self passes | `src/diagnosticSymbols.js` |
| Declaration placement, body, visibility and `main` passes | `src/diagnosticDeclarations.js` |
| Diagnostic orchestration and option filtering | `src/diagnostics.js` |
| Deterministic quick-fix construction | `src/quickFixes.js` |
| Versioned per-document analysis and per-options diagnostics cache | `src/documentState.js` |
| VS Code provider registration, code actions and diagnostic lifecycle | `src/extension.js` |
| Unit tests, fixtures and differential snapshots | `test/`, `test/fixtures/`, `test/snapshots/` |
| Automatic unit test discovery | `scripts/run-unit-tests.js` |
| Extension Host harness and suite | `test/extensionHost/` |
| CI workflow | `.github/workflows/ci.yml` |

The adapter creates one diagnostic collection and registers seven providers for the `nirqoba` language: document symbols, completion, hover, definition, references, rename and quick-fix code actions. It also registers five workspace listeners: open, change, save, close and configuration change (13 subscriptions in total). Diagnostics are read from the per-document `nirqoba.diagnostics.*` settings, set for Nirqoba documents and deleted when a document closes or diagnostics are disabled. Code actions filter requested diagnostics by live diagnostic settings and requested range, and are never offered for unsupported rules. A configuration change affecting any diagnostic setting refreshes every open Nirqoba document immediately, and changing a setting reuses the existing index and per-options diagnostics. Diagnostics, outline, navigation, rename and completion reuse the versioned per-document index and diagnostics from `src/documentState.js`; change and close events invalidate that state. See `ARCHITECTURE.md` for parser, symbol identity, diagnostics, quick fixes, cache, navigation, testing and grammar details.

## Publishing

`package.json` includes the `nirqoba` extension icon and repository, bugs and homepage links for `https://github.com/builtbyahnaf/Nirqoba-Syntax-Highlighter`. Before a Marketplace release, replace the local placeholder `publisher` value (`nirqoba`) with the real Marketplace publisher ID; that account identity is an external prerequisite. The VSIX can be built and installed locally without a Marketplace account.

## License

MIT. The full text is in the `LICENSE` file in this package.
