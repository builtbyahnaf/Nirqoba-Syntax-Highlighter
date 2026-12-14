# Change Log

All notable changes to the Nirqoba VS Code extension are recorded here.

## [0.4.0] - 2026-12-14

### Added

- Document-scoped symbol index with declaration identity, parent scope, qualified names, visibility, ambiguity tracking and verified reference ranges.
- Go to Definition for local functions, methods, structs, classes, interfaces, enums, type aliases, modules, fields and enum variants.
- Find References for verified local declarations and usages, with optional declaration inclusion.
- Safe Rename Symbol for local functions, methods, types, fields and variants. Invalid, reserved, conflicting, shadowed and unresolved renames are rejected with a clear error.
- Context resolution for type positions, calls, qualified members, `self.` members and struct-literal field labels. Unresolved receivers return no result instead of a guess.
- Local type suggestions in type positions and imported-module suggestions after `import`, with duplicate labels removed.
- Navigation tests for every declaration family, references before and after declarations, nested shadowing, duplicates, qualified names, rename safety, malformed input and large files.
- `scripts/navigation-benchmark.js` for parsing, index construction and each provider operation.

### Changed

- The VS Code adapter now registers six providers: document symbols, completion, hover, definition, references and rename.
- Symbol records expose exact selection offsets in addition to line and character ranges.
- `parseDocument(text)` returns one tokenization for both symbols and navigation; `parseSymbols(text)` remains compatible.
- Rename checks comments, strings, unrelated identifiers, unresolved calls and members, same-scope conflicts and local shadowing before it generates edits.
- Version is now `0.4.0`.

### Validation

- 97 tests pass; all 75 v0.3.0 tests remain and were not weakened.
- Isolated VS Code 1.146.0: definition jumped from the call to the declaration, references listed two results, rename changed both the declaration and call, completion showed only the 11 `memory` APIs, and hover showed the bundled signature and example.
- No runtime dependencies, network access, language server, compiler call or external process.

## [0.3.0] - 2026-12-13

### Added

- Local tokenizer with source offsets, line/column data, comment masking, strings, character literals, escapes and multi-character operators.
- Structural parser with bracket matching, declaration hierarchy, exact declaration and selection ranges, multiline declarations, generics, qualified impl names, fields, enum variants and methods.
- Malformed-input recovery for unclosed blocks, incomplete declarations and generics, unterminated literals, empty files, deep nesting and large files.
- Syntax-aware completion contexts for `import`, `let`/`var`/`const`, type positions, generic argument lists, known module members, unknown member access and `self.` members.
- Bundled hover signatures, examples and usage notes for common control flow and standard-library entries.
- Qualified hover lookup such as `memory.allocate`.
- Parser, malformed-input, hierarchy, range, context and member tests; 75 tests pass.
- `ARCHITECTURE.md` and `scripts/benchmark.js`.

### Changed

- Replaced the line-based structure scanner with a tokenizer plus token-level structural parser.
- Split the runtime into `parser.js`, `languageData.js`, `languageService.js` and the thin `extension.js` adapter.
- Completion now filters suggestions by syntactic context instead of always returning every entry.
- Hover now renders signatures and examples as Markdown code blocks.
- Version is now `0.3.0`.

### Fixed

- Braces and declaration keywords inside comments and literals no longer corrupt outline ranges.
- Methods in `impl` blocks now attach to the impl instead of becoming top-level declarations.
- Generic fields with commas inside `<...>` are recognised.
- Incomplete declarations no longer swallow the following declaration's body.

## [0.2.0] - 2026-12-13

### Added

- Offline document symbols and outline navigation for modules, functions, structs, classes, enums, interfaces, type aliases, impls, fields, enum variants and methods.
- Static completion for keywords, types, built-in functions and standard modules.
- Hover help from bundled local documentation.
- Tests for activation without network access, local providers, dependency boundaries and packaged runtime resources.

### Changed

- The extension is now fully offline. It has no language server, no LSP client, no compiler dependency, no external process and no network calls.
- The manifest now has a local extension entry point and activates only for the `nirqoba` language.
- The VSIX includes the local runtime modules and excludes tests, scripts and context documents.

## [0.1.0] - 2026-12-13

### Added

- Nirqoba language registration: ID `nirqoba`, `.nrqba` files, `source.nrqba` scope.
- TextMate grammar for comments, strings, characters, numbers, declarations, keywords, types, built-ins, operators and punctuation.
- Language configuration for comments, brackets, auto-closing, surrounding pairs, indentation, folding and block-comment continuation.
- Snippets for functions, modules, imports, types, control flow, async tasks, error handling, variables, pointers, FFI and documentation comments.
- Grammar, manifest, editor-configuration, scope and snippet tests.
- VSIX packaging configuration.

### Fixed grammar defects

- Quoted import paths and import aliases are now highlighted. Previously only dotted module names matched.
- `extern`, `static` and `register` no longer share the visibility scope. They now use modifier scopes that match their role.
- Escape handling now matches the language reference in both string and character literals: `\'` works in strings and `\"` works in characters.
- Qualified standard-library calls now include `list`, `hashmap`, `set`, `math` and `option`.
- Generic type paths such as `list.List<int>` are no longer treated as function calls.
- Compound operators are matched before their single-character prefixes; this order is covered by tests.
