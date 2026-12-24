# Nirqoba for VS Code

Offline language support for **Nirqoba**, a general-purpose programming language. The extension gives `.nrqba` files syntax highlighting, comment and bracket behaviour, smart indentation, folding, snippets, an outline, document navigation, safe local rename, context-aware completion, bundled hover help and trustworthy local structural diagnostics.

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
- **Local diagnostics:** reliable structural, declaration and scope problems appear in the Problems panel and as squiggles while you edit. Diagnostics refresh on open, change and save, and clear when the document closes. They use only the local parser and symbol index; no compiler is run.

The local parser tokenizes comments, strings and character literals so braces and declaration-like words inside them cannot change the outline. It matches braces and brackets, then reads declarations from tokens rather than line patterns. A local symbol index adds declaration identity, parent scope, qualified names and verified reference ranges. A separate diagnostic engine runs over a prebuilt index.

In the VS Code adapter, diagnostics, outline, definition, references, rename and completion share one versioned analysis per open document. `src/documentState.js` stores that state in a `WeakMap` keyed by the document object. A numeric `document.version` is authoritative; unversioned documents compare their current text. Change events invalidate the state before the refresh, and close events invalidate it and delete the document's diagnostics, so closed documents are not retained. Each edit still rebuilds the full index; incremental parsing is not used. This is a lightweight syntactic parser: it does **not** type-check, resolve imports or evaluate expressions.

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
| `NRQ2001` | Error | Two or more navigable declarations have the same name in the same parent scope. The later declaration is marked and the first is shown as related information. |
| `NRQ2002` | Error | An `impl` header with a body is missing its interface, `for` keyword or target type. |
| `NRQ2003` | Error | A finished `type` alias ends with `;` but has no `=`. |
| `NRQ3001` | Error | `self` appears outside a method of a class, struct, interface or `impl` block. One report is produced for each affected scope. |

Diagnostics ignore comments and literal contents. Nested `()`, `[]` and `{}` are matched with a stack. Malformed declarations suppress their downstream unclosed-body symptom, and duplicate diagnostics for the same issue are removed. A parse or index is never repeated merely to run another pass.

### What is deliberately not reported

- **Unknown identifiers and calls.** The extension has no import resolution or compiler symbol table, so it cannot distinguish a valid external name from a typo. It does not label every unknown identifier as undefined.
- **Receiver members.** `value.field` needs type inference; unknown receivers are not errors here.
- **Type, ownership, borrow, numeric and overload errors.** These need compiler semantics and are outside the local model.
- **Interface conformance, missing implementations and missing bodies.** The extension checks syntax it can see, not whether a program is complete or type-correct.
- **Ambiguous local references.** A duplicate declaration is reported as a declaration problem, but references to the ambiguous name are not additionally reported.
- **Incomplete editing states.** An unfinished type alias, generic list or declaration without a body is not invented as an error when the parser cannot establish malformation.

Diagnostics update synchronously from the current document. There are no timers, background workers or arbitrary debounce delays.

`scripts/performance-benchmark.js` measures generated small, medium, large, deeply nested, malformed and declaration-heavy files. Paired five-round medians (two warm-up runs per round) on a clean v0.5.0 copy and the optimized tree gave a large 18,001-line full-pass median of 37.55 ms versus 248.49 ms, and index construction of 30.19 ms versus 260.97 ms. Medium full analysis fell from 11.82 ms to 5.04 ms. The baseline was reproduced on the same machine with the same script. Timings vary under background load, structural diagnostics stayed effectively flat (2.33 ms to 2.36 ms), and no incremental parsing is involved. `ARCHITECTURE.md` has runtime details, methodology and complete before/after tables.

## Testing and CI

```sh
npm test                    # discovers and runs every test/*.test.js unit file
npm run test:integration    # runs the real VS Code Extension Host suite
npm run package             # builds the VSIX (prepublish runs npm test)
```

The unit runner (`scripts/run-unit-tests.js`) automatically discovers all `test/*.test.js` files, so new test files are never silently skipped. The suite covers the tokenizer, parser, symbol index, navigation, completion, hover, diagnostics, cache lifecycle, snippets, grammar scopes, a 25-file fixture corpus, differential snapshots, offline boundaries and release metadata.

The Extension Host suite uses `@vscode/test-electron` with real VS Code and no compiler. It activates the extension and verifies language/provider registration, completion, hover, definition, references, rename, document symbols, snippet expansion, diagnostics open/edit/close behavior and per-document cache reuse, refresh and cleanup. Set `VSCODE_EXECUTABLE_PATH` to use an installed VS Code; otherwise the harness downloads a stable VS Code build for testing. Extension Host tests and test tooling are development-only and are not shipped in the VSIX.

GitHub Actions (`.github/workflows/ci.yml`) runs on pull requests and pushes to `main`: unit tests on Node 22 and 24, Extension Host tests under `xvfb`, and VSIX packaging with required/forbidden content checks. CI never publishes or uses release secrets.

## Installation

### From a VSIX file

```sh
code --install-extension nirqoba-syntax-highlighter-0.7.0.vsix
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

VS Code 1.85 or later. There are no runtime dependencies and no compiler requirement.

## Current limitations

- **Document-scoped navigation only.** Definition, references and rename work inside one open document. There is no workspace index, cross-file resolution, import resolution or compiler symbol table.
- **Syntactic resolution only.** The parser recognises documented declaration syntax and can miss deliberately unusual formatting. It does not type-check, infer the type of arbitrary receivers, support overloads or follow imported symbols. Unqualified calls use lexical scope; fields need `self.` or a resolved struct-literal type.
- **Rename is deliberately conservative.** It refuses module names, impl blocks, ambiguous declarations, unresolved calls or members, conflicting names and names shadowed by a local binding. Unresolved occurrences remain untouched because changing them could corrupt the source.
- **Syntax-aware completion only.** Context detection is line-local and heuristic. It does not resolve modules, types or scopes; member menus are limited to verified standard-library APIs and declarations in the current document. Bundled standard-library data is a curated, reference-verified subset (151 completion entries, 27 modules, 126 member APIs), not a generated copy of the complete standard library.
- **Structural diagnostics only.** The Problems panel reports only problems the local parser and symbol index can prove. It does not type-check, resolve imports, validate receiver members or reproduce compiler diagnostics. Use the Nirqoba compiler for complete validation.
- **Some unresolved references are intentionally quiet.** Imported modules, external symbols and unknown identifiers are not marked undefined because cross-file resolution is unavailable. A limitation of the extension is not presented as a language error.
- **Diagnostics are conservative near incomplete edits.** A finished malformed construct is reported; a declaration that is merely unfinished at the end of the file is usually left alone until it can be classified.
- **Whole-document reanalysis after edits.** The cache avoids rebuilds for repeated provider calls on an unchanged document. An edit invalidates that document's cached index and diagnostics, and the next operation re-tokenizes and re-indexes the whole document. There is no incremental parsing.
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
| Declaration and self diagnostic passes | `src/diagnosticSymbols.js` |
| Diagnostic orchestration | `src/diagnostics.js` |
| Versioned per-document analysis cache | `src/documentState.js` |
| VS Code provider registration and diagnostic lifecycle | `src/extension.js` |
| Unit tests, fixtures and differential snapshots | `test/`, `test/fixtures/`, `test/snapshots/` |
| Automatic unit test discovery | `scripts/run-unit-tests.js` |
| Extension Host harness and suite | `test/extensionHost/` |
| CI workflow | `.github/workflows/ci.yml` |

The adapter creates one diagnostic collection and registers six providers for the `nirqoba` language: document symbols, completion, hover, definition, references and rename. It also registers four document lifecycle listeners: open, change, save and close. Diagnostics are set for Nirqoba documents and deleted when a document closes. Diagnostics, outline, navigation, rename and completion reuse the versioned per-document index and diagnostics from `src/documentState.js`; change and close events invalidate that state. See `ARCHITECTURE.md` for parser, symbol identity, diagnostics, cache, navigation, testing and grammar details.

## Publishing

`package.json` includes the `nirqoba` extension icon and repository, bugs and homepage links for `https://github.com/builtbyahnaf/Nirqoba-Syntax-Highlighter`. Before a Marketplace release, replace the local placeholder `publisher` value (`nirqoba`) with the real Marketplace publisher ID; that account identity is an external prerequisite. The VSIX can be built and installed locally without a Marketplace account.

## License

MIT. The full text is in the `LICENSE` file in this package.
