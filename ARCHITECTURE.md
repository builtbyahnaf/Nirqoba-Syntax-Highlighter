# Local Intelligence Architecture

This document describes the offline language services in version 0.8.0. Everything runs inside the VS Code extension host. There is no language server, compiler call, network request, background worker or runtime dependency.

## Pipeline

```
document text
   |
   v
src/parser.js: tokenize, comment removal and bracket matching
   |
   v
declaration scan -> hierarchy -> members
   |
   v
src/symbolIndex.js: identity, scope segments, name maps, qualified names, verified references
   |
   +--> src/diagnosticStructural.js: delimiters, literals, names, generics, modifiers, signatures, ownership placement
   |
   +--> src/diagnosticSymbols.js: duplicates, impl headers, type aliases and self
   |
   +--> src/diagnosticDeclarations.js: visibility misuse, method bodies, module/import placement, main signature
   |
   +--> src/diagnostics.js: diagnoseIndex over one index with option filtering, deduplication and sorting
   |
   +--> src/languageService.js: symbols, completion contexts, hover lookup
   |
   v
src/documentState.js: versioned WeakMap cache of one index plus per-options diagnostics per document
   |
   v
src/extension.js: cached providers, one diagnostic collection, lifecycle invalidation and setting-driven refresh
```

Diagnostic modules:

| Module | Responsibility |
| --- | --- |
| `src/diagnosticCatalog.js` | Stable code, severity, category, title and description catalog for all 29 codes. |
| `src/diagnosticShared.js` | Shared sets, delimiter maps, token-range conversion, diagnostic construction and shared visibility-context collection. |
| `src/diagnosticStructural.js` | Delimiter, literal, declaration-name, generic, reserved `trait`, visibility-modifier, generic-parameter, signature, `register`, `mut`, `borrow` and ownership-combination passes (`NRQ1001`–`NRQ1017`). |
| `src/diagnosticSymbols.js` | Duplicate (`NRQ2001`), impl (`NRQ2002`), type-alias (`NRQ2003`) and self (`NRQ3001`) passes. |
| `src/diagnosticDeclarations.js` | Visibility misuse (`NRQ2014`), interface method bodies (`NRQ2015`), required method bodies (`NRQ2016`), module/import placement (`NRQ2017`–`NRQ2020`) and `main` signatures (`NRQ2021`). |
| `src/diagnostics.js` | Public `analyze`, `diagnoseIndex` over an existing index, option normalization/filtering, deduplication, sorting and re-exports. |

`src/languageData.js` owns the bundled keyword, type, built-in, module and member API tables plus hover metadata. It has no VS Code imports. It exposes 151 completion entries (62 keywords, 60 types, 29 built-ins), 27 standard modules and 126 qualified member APIs across 20 receiver tables (`memory`, `list`, `text`, `string`, `result`, `channel`, `task`, `math`, `fs`, `file`, `env`, `time`, `drop`, `math3d`, `text_map`, `random`, `Rng`, `terminal`, `Terminal`, `KeyEvent`). Types `Vec3`, `Vec4`, `Mat4`, `Rng`, `Terminal` and `KeyEvent` come from the language reference; entries are hand-curated from verified documentation and never generated or invented.

## Tokenizer

`tokenize(text)` is a single forward scan. It produces tokens with:

- `type`: `keyword`, `identifier`, `number`, `string`, `char`, `comment` or `punctuation`
- `value`, `start`, `end`
- `line`, `column`, `endLine`, `endColumn`

The tokenizer recognises:

- `//` line comments and `/* ... */` block comments. Block comments do not nest.
- Double-quoted strings and single-quoted character literals with backslash escapes. An unterminated literal stops at the end of its line.
- Identifiers, decimal/hex/binary-style number runs and the language's multi-character punctuators.
- CRLF and LF input.

Trivia is skipped without losing offsets. `maskSource(text)` replaces comments and literals with spaces while preserving newlines and total length.

Scanning uses direct character dispatch rather than per-character regular expressions: comments and literals locate their terminators with `indexOf`, a first-character map selects multi-character operators, identifiers are sliced once from the source, and line/column tracking handles LF, CRLF and escapes exactly. `parseDocument(text)` returns `tokens`, `codeTokens`, `symbols` and `bracketMatches`. The symbol index reuses `bracketMatches` instead of matching delimiters again. The parser also stores bracket matches in a boundary map instead of temporary `_open` and `_close` fields on symbols.

## Structural parser

`parseSymbols(text)` works on the token stream, not on line text.

1. Tokenize the document.
2. Remove comment tokens. Strings and characters stay as single opaque tokens, so braces or keywords inside them cannot affect structure.
3. Match `{}`, `()` and `[]` with stacks. Unmatched openers get no match; this is handled as incomplete input.
4. Scan tokens for declaration keywords. The declaration start is the previous statement boundary (`;`, `{`, `}`, `:`), which keeps visibility modifiers, annotations and FFI prefixes in the range.
5. Find a declaration's body or terminator by scanning tokens. For functions, the parameter list is skipped first, so default values or nested parentheses do not confuse body detection. A new declaration keyword before a body stops recovery instead of swallowing the next declaration.
6. Build a hierarchy by sorting declarations by offset and using containment. Child symbols attach to the innermost enclosing declaration.
7. Add fields for `struct` and `class` bodies and variants for `enum` bodies. Methods are `function` declarations whose syntactic parent is a class, struct, interface or impl.

Generics use a balanced `<...>` scan that treats `>>` and `>>>` as repeated closers. Qualified names are rendered from their tokens for impl names such as `std.Sized for Box<int>`.

Each symbol exposes:

- `name`, `kind`, `detail`
- `startOffset`, `endOffset`
- `selectionOffset`, `selectionEndOffset`
- `start`, `end` and `selection` as `{line, character}` ranges
- legacy `startLine`, `endLine`, `selectionLine`, `selectionCharacter`
- `children`

Selection ranges cover only the declared name. Declaration ranges start at the first modifier or annotation and end at the closing brace or semicolon.

Supported kinds: `module`, `function`, `method`, `struct`, `class`, `interface`, `enum`, `type`, `impl`, `field` and `variant`.

`parseDocument(text)` returns the token stream and symbols from one tokenization. `parseSymbols(text)` remains the compatibility facade. This lets navigation reuse token offsets instead of parsing the document twice.

## Symbol identity and references

`buildSymbolIndex(text, { documentId })` turns parser symbols into document-scoped records. Each record contains:

- `name`, `kind`, `documentId`
- the parser symbol and its exact declaration and name ranges
- `parent` and the nearest lexical `scope`
- `qualifiedName`, such as `visual.Point.x` or `visual.Counter.next`
- `visibility` when a `public`, `private` or `protected` modifier is present
- `ambiguous` when another navigable declaration has the same name in the same parent
- `references`, containing verified token ranges

A declaration is identified by its document and source position, not by its spelling. A reference resolves only when the surrounding structure establishes a target:

- type positions in parameters, fields, return types, type aliases, impl headers, local declarations, casts, `sizeof` and generic arguments;
- function and constructor call positions;
- qualified accesses where the receiver is a local type or module, including `Shape.Circle` and `Counter.make`;
- `self.field` and `self.method()` inside a class, struct, interface or impl;
- field labels in a struct literal whose type name resolves locally.

Unqualified calls and type names walk the nearest scope outward. Local parameters and bindings shadow outer functions and types. Duplicate declarations in one scope are marked ambiguous and are not resolved. Arbitrary expression identifiers and unresolved receivers are never matched by spelling alone.

Lookup data is precomputed during index construction: `scopeSegments` stores scope intervals for binary-search `scopeAt(offset)` lookups, `childrenByName` and `rootsByName` map direct children and roots by name, `selectionRecords` is sorted for binary-search declaration lookup, and `duplicateGroups` is shared with diagnostics. `RECEIVER_KINDS` is a static set. Local declaration scanning is shared, parameter type marking and binding collection use one pass, and references stay in source order without a redundant sort or parent-ambiguity walk.

The index does not infer local variable types. `value.field` therefore has no definition or reference unless `value` is a resolved type name or `self`. Impl block names are compound ranges, not renameable identifiers; the interface and target type names inside an impl header resolve normally.

## Diagnostics

The diagnostic modules are pure local modules with no VS Code imports. `src/diagnostics.js` is the public entry point:

```js
analyze(text, { documentId, enabled, structural, declaration, reference, showInformation })
diagnoseIndex(index, options)
```

One call builds one symbol index with `buildSymbolIndex(text, { documentId })` and reuses that index's tokens, code tokens, records and scopes. It does not re-tokenize or re-parse for individual passes or option combinations. Results are deduplicated by code, range and message, then sorted by source position and code.

`DEFAULT_DIAGNOSTIC_OPTIONS` is a frozen object with five boolean keys, all `true`: `enabled`, `structural`, `declaration`, `reference` and `showInformation`. `normalizeDiagnosticOptions(options)` copies only boolean values and falls back to the default for anything else. `diagnosticOptionsKey(options)` renders the normalized values as a five-bit string (`"11111"` for the defaults).

Option handling in `diagnoseIndex(index, options)`:

- `enabled: false` returns an empty list before running any pass.
- `structural: false` skips all `NRQ1xxx` passes; `declaration: false` skips duplicates, impl, type-alias and declaration-rule passes; `reference: false` skips the self pass.
- `showInformation: false` removes `severity === 'information'` results (`NRQ1009` only). Warnings such as `NRQ2020` remain.
- Deduplication and sorting run on the filtered list. Pass results are unchanged for a given set of enabled categories.

Each `analyze`/`diagnoseIndex` call with an existing index is still one linear pass over prebuilt token and record structures; there is no second parse or second index build.

A diagnostic contains `code`, `severity`, `category`, `message`, exact `range` and optional `relatedInformation` entries with exact ranges. Codes are stable and are this extension's own numbering, independent of compiler diagnostic codes even where numbers overlap:

| Family | Codes | Setting category | Purpose |
| --- | --- | --- | --- |
| Structural | `NRQ1001`-`NRQ1017` | `structural` | delimiters, literals, declaration names, unclosed generics, reserved `trait`, visibility modifier conflicts/duplicates, generic parameter shape/duplicates, function signatures/parameter duplicates, `register`/`mut`/`borrow` placement and conflicting ownership qualifiers |
| Declaration | `NRQ2001`-`NRQ2003`, `NRQ2014`-`NRQ2021` | `declaration` | same-scope duplicates, malformed `impl` headers, type alias missing `=`, visibility misuse, interface method bodies, missing method bodies, module/import placement, duplicate module declarations, late imports and invalid `main` signatures |
| Reference | `NRQ3001` | `reference` | `self` outside a method |

Severities come from the catalog: all rules are errors except `NRQ2020` (warning) and `NRQ1009` (information).

### Pass order and rules

Structural passes run first (when `structural` is enabled):

1. **Delimiter pass (`NRQ1001`/`NRQ1002`/`NRQ1003`).** A stack matches `()`, `[]` and `{}` over code tokens only, so comments and literal contents are ignored. A mismatch recovers to the matching opener when one exists, discards the damaged fragment and suppresses a residual unclosed outer delimiter from that damage. At the end, only the deepest remaining opener is reported; other remaining openers become related information. A malformed declaration or unclosed generic before the opener suppresses `NRQ1001`.
2. **Literal pass (`NRQ1004`).** String and character tokens are checked for a closing quote. An odd run of backslashes before the final quote leaves the literal unterminated.
3. **Declaration-name pass (`NRQ1005`).** A declaration keyword (`module`, `function`, `struct`, `class`, `enum`, `interface`, `type`) that is not followed by an identifier is reported, unless it is preceded by `@`, `.` or `::`. A declaration with a missing name suppresses its unclosed body symptom.
4. **Generic-closure pass (`NRQ1006`).** A `<` immediately after a declaration name is scanned with balanced `>>`/`>>>` handling. If a body or terminator arrives before the matching `>`, the generic list is reported; an unfinished list at end of file is not. A malformed generic suppresses its downstream unclosed body.
5. **Reserved-trait pass (`NRQ1007`).** A `trait` keyword token not preceded by `.` or `::` is reported with a message to use `interface` with `impl`.
6. **Visibility-modifier pass (`NRQ1008`/`NRQ1009`).** Visibility tokens (`public`, `private`, `protected`) are grouped per declaration record or per statement segment, using the shared `collectVisibilityContext` helper. Tokens on declaration prefixes and struct/class fields count as allowed positions; tokens qualified by `.`/`::`, regions at malformed brace depth and unknown contexts are ignored. Within a group, two different modifiers produce `NRQ1008` on the conflicting modifier with the first as related information; repeated identical modifiers produce `NRQ1009` (information) on the duplicate with the first as related information.
7. **Generic-parameter pass (`NRQ1010`/`NRQ1011`).** For a closed generic list on any declaration record (function, method, struct, class, interface, enum, type, impl), top-level comma segments are split while skipping bracketed groups and nested angle lists. An empty segment or a segment that is neither one identifier nor `const Name: Type` produces `NRQ1010` over the `<...>` range. Otherwise duplicate names produce `NRQ1011` on the later name with the first as related information; a name is reported at most once per list. Unclosed lists are left to the closure pass.
8. **Signature pass (`NRQ1012`/`NRQ1013`).** For function and method records, the header after the name (and optional closed generic list) is scanned for `(`. Reaching `{`, `;` or `}` first produces `NRQ1012` on the declared name; a new declaration keyword or end of file ends the scan without a report. An empty `()` is valid. For a closed parameter list, top-level segments are split: empty segments (leading comma, doubled comma or trailing comma) report `NRQ1012` on the responsible comma; other non-variadic segments whose last token is a repeated identifier report `NRQ1013` on the later parameter with the first as related information, at most once per name. Segments containing `...` are skipped.
9. **`register` placement (`NRQ1014`).** `register` not immediately followed by `let` or `var` is reported on the keyword. Missing next token is ignored.
10. **`mut` placement (`NRQ1015`).** `mut` not immediately preceded by `borrow` is reported on the keyword.
11. **`borrow` qualifiers (`NRQ1016`).** After `borrow` (and optional `mut`), the target must be `ptr`, `array_view` (with optional `<...>`), or an identifier source label followed by `array_view`. Missing next token is ignored. Anything else is reported on `borrow`.
12. **Ownership combinations (`NRQ1017`).** Adjacent ownership qualifiers (`owned`, `shared`, `managed`, `manual`, `borrow`) are reported on the second qualifier with the first as related information. A single `ptr` between two qualifiers is crossed (`owned shared ptr`, `owned ptr shared`), and the scanner then advances past the pair so overlapping triples are not reported twice.

Declaration passes run next (when `declaration` is enabled):

13. **Duplicate pass (`NRQ2001`).** Navigable records are grouped by parent identity and name using the shared `duplicateGroups`. The later declaration is reported, with the first declaration as related information and a count for groups larger than two. Nested scopes and separate parents are respected. Module records are excluded because duplicate top-level modules are reported as `NRQ2019`.
14. **Impl pass (`NRQ2002`).** With a body or terminator present, an `impl` header must have an interface identifier before `for` and a target identifier after it. Generic parameters before the interface are skipped.
15. **Type-alias pass (`NRQ2003`).** A type declaration that reaches `;` without `=` is reported. An unfinished alias at end of file is not.
16. **Visibility misuse (`NRQ2014`).** Visibility tokens outside allowed declaration/field prefixes are reported once per statement segment. Messages distinguish `let`/`var`/`const` bindings, enum variants, interface methods and `impl` declarations from other positions. Tokens inside malformed regions are skipped.
17. **Interface method bodies (`NRQ2015`).** A method whose parent is an `interface` is checked from the close of its parameter list to the first `{`, stopping at `;`, `}` or a new declaration keyword. A `{` body is reported on the brace.
18. **Required method bodies (`NRQ2016`).** A method in a `struct`, `class` or `impl` block whose header contains no `extern` token before the parameter list is checked for `;` before `{`. A semicolon is reported on the semicolon; `extern` methods and headerless/incomplete methods are skipped.
19. **Module and import placement (`NRQ2017`–`NRQ2020`).** One linear scan tracks brace depth and top-level declaration keywords. `module` inside braces reports `NRQ2017`; top-level `module` after the first reports `NRQ2019` on the keyword with the first module related; `import` inside braces reports `NRQ2018`; a top-level `import` after the first top-level declaration keyword reports `NRQ2020` (warning) on the `import` keyword with the first declaration related. Tokens preceded by `.` or `::` are ignored.
20. **`main` signature (`NRQ2021`).** A top-level function named `main` is checked when its header has no `extern`, `@`, string token or calling convention before the name and has a closed parameter list. Any non-comma token between the parentheses reports `NRQ2021` on the name range. Return-type tokens before `function` (after skipping visibility, `static`, `comptime`, `async` and annotations) must be a single `int` or `void`; anything else reports `NRQ2021` over the return-type token range. Annotations with malformed structure or body-less headers are skipped.

Reference pass runs last (when `reference` is enabled):

21. **Self pass (`NRQ3001`).** `self` is accepted only when a callable scope is inside a class, struct, interface or `impl`. One report is produced per affected scope.

### What is not reported

There is no undefined-name pass. Imports, external names, unknown calls, arbitrary receivers and ambiguous local references are deliberately left alone because the local model cannot prove them wrong. These compiler-level diagnostics are outside the extension: type checking and mismatches, borrow/lifetime validity and outliving, ownership-move errors, numeric conversion errors, overload resolution, generic constraint satisfaction, interface conformance and missing implementations, unreachable code, missing returns and control-flow errors. Even overlapping `NRQxxxx` numbers do not imply compiler equivalence.

### VS Code adapter and settings

The VS Code adapter creates one `createDiagnosticCollection('nirqoba')`, analyses open, changed and saved Nirqoba documents, and deletes a document's diagnostics when it closes. Existing open documents are analysed once at activation.

Five resource-scoped boolean settings are contributed in `package.json` and read per document with `vscode.workspace.getConfiguration('nirqoba', document.uri).get('diagnostics.<key>')`:

| Setting | Key passed to `diagnoseIndex` |
| --- | --- |
| `nirqoba.diagnostics.enabled` | `enabled` |
| `nirqoba.diagnostics.structural` | `structural` |
| `nirqoba.diagnostics.declaration` | `declaration` |
| `nirqoba.diagnostics.reference` | `reference` |
| `nirqoba.diagnostics.showInformation` | `showInformation` |

All default to `true`, preserving the v0.7.0 set of findings. `readDiagnosticOptions` only forwards boolean values; anything else falls back to defaults. When `enabled` is `false`, the adapter deletes the collection entry for the document and returns without calling `getDocumentAnalysis` or `getDocumentDiagnostics`, so no parse, index build or diagnostic pass runs. Other settings filter passes as described above. The workspace `onDidChangeConfiguration` listener checks whether `nirqoba.diagnostics` or any individual key changed and, if so, refreshes every open Nirqoba document immediately. Provider functionality (outline, navigation, rename, completion, hover) never consults diagnostic settings and keeps working while diagnostics are disabled.

### Per-document analysis cache

`src/documentState.js` owns a module-level `WeakMap` keyed by the VS Code document object. Each entry stores the document version, text, built symbol index, a default `diagnostics` field and a `diagnosticsByOptions` `Map` keyed by the five-bit option key. `getDocumentAnalysis(document)` validates the entry by numeric `document.version`; for unversioned documents it compares `getText()` with the cached text. A mismatch rebuilds the entry. `getDocumentDiagnostics(document, options)` normalizes the options, returns the existing result for that key when cached, and otherwise runs `diagnoseIndex` on the cached index. The default key also populates `state.diagnostics` so existing callers see no change.

Because the option key space is five booleans, each document state holds at most 32 diagnostic result lists, all released with the state on edit invalidation or close. Navigation and diagnostic passes share the same index.

Lifecycle rules are explicit:

- `onDidChangeTextDocument` invalidates the document state before refreshing diagnostics, so stale navigation, references, rename edits or diagnostics cannot be served for the new version.
- `onDidSaveTextDocument` reuses the valid cached state and republishes diagnostics; no reanalysis is needed for an unchanged version.
- `onDidCloseTextDocument` invalidates the entry and deletes the document's diagnostics collection entry.
- `onDidChangeConfiguration` affecting diagnostics refreshes open documents from their existing state and index; it does not invalidate the index.
- `WeakMap` keys are not enumerable, and close explicitly removes state, so closed documents are not retained. There is no content-keyed or unbounded global cache.
- Diagnostics refresh synchronously. There are no timers, background workers or debounce delays.

## Navigation operations

- `getDefinition(index, offset)` returns the declaration range of the record at a declaration or verified reference, or nothing when it is unresolved or ambiguous.
- `getReferences(index, offset, includeDeclaration)` returns the declaration when requested and all verified reference ranges in the current document.
- `prepareRename(index, offset)` returns a rename target only for a unique, supported local declaration. Module names return nothing.
- `getRenameRanges(index, offset, newName)` validates the identifier against Nirqoba lexical rules and bundled reserved names, rejects conflicts in the same scope, rejects unresolved occurrences that could refer to the symbol, and rejects names shadowed by a local binding at a verified call site. It returns exact ranges for the declaration and references.

Extension providers obtain their index from `getDocumentAnalysis(document)`, so outline, definition, references and rename on the same document version share one build. Completion uses a cached index when present for `self.`, local-type and imported-module suggestions; the text-only path remains the fallback and produces the same entries and order.

## Malformed input

All parsing is iterative except hierarchy sorting and cleanup. Incomplete input is normal:

- Unclosed blocks end at the last token.
- Unmatched brackets are ignored.
- Unterminated strings and comments are consumed without throwing.
- A missing declaration body stops at the next declaration keyword.
- Empty and trivia-only documents return an empty symbol list.
- Deeply nested blocks do not cause recursive parsing.

The parser itself only keeps the outline useful while the user types; it does not report errors. The diagnostic engine applies the conservative checks above and does not treat every unfinished construct as malformed. The newer checks follow the same rule: unclosed generic lists, body-less headers, annotations with malformed structure, `extern` methods, variadic parameter segments and regions at malformed brace depth are skipped rather than guessed.

## Completion contexts

`getCompletionContext(text, lineText, character, offset)` inspects the text before the cursor and returns one of:

| Context | Trigger examples | Entries |
| --- | --- | --- |
| `modules` | `import `, `import li` | standard modules and imports already in the document |
| `types` | `let `, `var `, `as `, `-> `, `ptr `, `borrow `, `where T: `, `Result<` | known types and local type declarations |
| `members` | `memory.`, `memory.al`, `list.`, `task.`, `self.` | verified APIs or enclosing type members |
| `none` | declaration names, unknown member access | no suggestions |
| `all` | ordinary expression positions | all 151 static entries |

`self.` and type positions read declarations from the current document, using the provided cached index when available. `self.` finds the innermost enclosing container and lists that container's fields and methods. Type positions add local struct, class, interface, enum and type-alias names after the bundled types, with duplicate labels removed. Import positions add aliases or module names already imported by the document. Other member menus are receiver-filtered from the bundled API tables. Unknown receivers return no suggestions instead of keyword noise.

## Hover

`findDocumentationForLine(lineText, character)` first checks for a qualified receiver (`memory.allocate`, `math3d.mat4_identity`, `terminal.Terminal.new`) and resolves the member entry, then falls back to the bundled word table. Entries may contain a summary, signature, example and notes. The VS Code adapter renders them as Markdown with `nirqoba` code blocks.

## Grammar and snippets (0.7.0)

`syntaxes/nirqoba.tmLanguage.json` adds scopes for constructs that were previously unscoped or too broad, without changing the handling of comments, strings and characters:

- `propagate` is `keyword.operator.propagation.nirqoba`; `..` and `..=` are `keyword.operator.range.nirqoba`.
- `comptime` and `readonly` are storage modifiers (`storage.modifier.comptime.nirqoba`, `storage.modifier.readonly.nirqoba`); `register` is `storage.modifier.register.nirqoba`; `where` is `keyword.other.where.nirqoba`.
- Contextual `manual` and `managed` in ownership positions are `storage.modifier.ownership.nirqoba`; `managed<T>` and `manual<T>` are `support.type.memory.nirqoba`.
- `static_assert(` is `support.function.builtin.nirqoba`.
- Standard receivers `math3d`, `text_map`, `random` and `terminal` join the qualified-call receiver list. Chained standard-library type calls are matched only for the known types `random.Rng`, `terminal.Terminal` and `terminal.KeyEvent`: the module is `support.class.builtin.nirqoba`, the type is `support.type.builtin.nirqoba` and the method is `support.function.builtin.nirqoba`. Unknown receivers such as a local `widget.Terminal.new()` are deliberately not matched.

The snippet set grew from 26 to 38 prefixes: `closurefn`, `closure`, `genericfn`, `comptime`, `register`, `ownedptr`, `borrowptr`, `reprc`, `channel`, `propagate`, `try` and `impldrop`. All snippet bodies are checked for balanced delimiters and valid tokenization, and expansion through the real editor snippet engine is covered by the Extension Host suite. `trait` remains reserved and is not offered. The grammar and snippets are unchanged in 0.8.0.

## Fixtures, test discovery and Extension Host

`test/fixtures/` holds 45 `.nrqba` programs: the 7 original base fixtures, 8 expanded valid fixtures (`closures`, `comments_literals`, `generics`, `large_generated` at 1,627 lines, `nested_declarations`, `ownership_managed`, `realistic_app`, `stdlib_usage`) and 30 malformed fixtures (the original 10 one-per-code files plus 20 added in 0.8.0 for the new diagnostic rules). `test/fixtures.test.js` verifies zero diagnostics and clean indexing on valid fixtures, expected diagnostic codes and severities on every malformed fixture, and targeted TextMate scopes for contexts including comments, literals, ownership, generics and standard-library calls.

`scripts/run-unit-tests.js` discovers every `test/*.test.js` file automatically (excluding Extension Host integration files) and runs them with `node --test`, propagating a nonzero exit code on failures. `npm test` and `npm run test:unit` both use this runner; standalone benchmark scripts remain separate.

The real VS Code suite lives in `test/extensionHost/`: `runTest.js` starts `@vscode/test-electron` against an installed VS Code when `VSCODE_EXECUTABLE_PATH` is set (otherwise a downloaded stable build) with a temporary workspace, and `suite/index.js` runs twelve sequential tests: activation/language registration, completion, hover, definition/references/rename, document symbols, snippet insertion through `editor.action.insertSnippet`, diagnostics open/edit/close lifecycle, non-Nirqoba isolation, cache reuse/refresh/close cleanup, live diagnostic setting changes refreshing open documents, disabled diagnostics staying cleared across multiple isolated documents, and providers/navigation continuing to work while diagnostics are disabled. Documents are created as untitled in-memory editors so close events are deterministic; no compiler or network service is involved. `.github/workflows/ci.yml` runs this suite under `xvfb` on Linux.

## Testing and performance

The unit suite covers tokenizer offsets, masking, hierarchy, exact ranges, multiline declarations, generics, nested declarations, comments and strings, malformed input, deep nesting, large files, completion contexts, `self.` and local-type completion, hover content, definition for every declaration family, references before and after declarations, shadowing, duplicates, qualified names, rename safety, diagnostic ranges, delimiter recovery, duplicate scopes, unresolved-reference quietness, diagnostic options and per-option caching, setting-driven refresh, disabled behavior, multi-document isolation, the expanded fixture corpus, grammar scopes for 0.7.0 constructs, snippets, release metadata, manifest defaults and offline boundaries.

The 0.8.0 unit suite has **199 passing tests across 16 test files**. All 173 v0.7.0 tests remain and none were weakened or skipped. The 26 added tests cover every new diagnostic code, duplicate/conflict reporting, nested scopes, modifier combinations, generic and signature errors, incomplete states, cascade suppression, option filtering and the per-options cache, settings integration, manifest settings defaults, the 20 new malformed fixtures, and the v0.8.0 differential snapshot. `test/offline.test.js` audits every runtime file including `src/diagnosticDeclarations.js` and the benchmark scripts.

### Benchmark methodology

Measurements were taken on Windows 10.0.26300 x64 (12 logical CPUs, 12th Gen Intel Core i5-1235U, 16 GB RAM) with Node v24.22.1 (V8 13.6.233.17-node.58) and npm 11.19.1. For the 0.8.0 comparison, the same `scripts/diagnostics-benchmark.js` was run on the working tree and on a clean extract of annotated tag `v0.7.0` (`ba68419`) on the same machine in one session. Each number is an average over 6-50 iterations after two warm-up runs; the machine was shared, so single-run values are indicative rather than portable guarantees. No fastest run was selected. Generated workloads are small (181 lines), medium (3,601 lines), large (18,001 lines), deep (`((((...))))`, 4 lines), malformed (201 lines), declaration-heavy (1,002 lines) and new-rules (785 lines, 725 diagnostics). Parse includes tokenization; index includes parsing. Diagnostic passes run on one prebuilt index.

### Diagnostics: v0.7.0 versus v0.8.0

| Case | Lines | Index v0.7.0 | Index v0.8.0 | Struct v0.7.0 | Struct v0.8.0 | Symbol v0.7.0 | Symbol v0.8.0 | Full v0.7.0 | Full v0.8.0 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Small | 181 | 0.40 ms | 0.42 ms | 0.06 ms | 0.17 ms | 0.04 ms | 0.11 ms | 0.37 ms | 0.45 ms |
| Medium | 3,601 | 6.69 ms | 7.02 ms | 0.54 ms | 1.28 ms | 0.17 ms | 0.85 ms | 7.01 ms | 9.15 ms |
| Large | 18,001 | 41.09 ms | 41.18 ms | 2.87 ms | 12.98 ms | 1.00 ms | 8.10 ms | 47.17 ms | 67.78 ms |
| Deep | 4 | 0.44 ms | 0.15 ms | 0.03 ms | 0.05 ms | 0.01 ms | 0.03 ms | 0.32 ms | 0.41 ms |
| Malformed | 201 | 1.07 ms | 1.06 ms | 0.12 ms | 0.24 ms | 0.08 ms | 0.24 ms | 1.21 ms | 1.30 ms |
| Declarations | 1,002 | 6.34 ms | 6.26 ms | 0.59 ms | 1.45 ms | 0.22 ms | 0.71 ms | 6.75 ms | 8.42 ms |
| New-rules | 785 | - | 4.07 ms | - | 1.86 ms | - | 1.20 ms | - | 6.64 ms |

Tokenization and parsing are unchanged (large tokenize 9.68 versus 8.86 ms, parse 19.54 versus 16.33 ms, within run-to-run noise; index 41.18 versus 41.09 ms). The full pass is higher only because more rules execute. The "symbol" column now includes the declaration-rule pass, and the structural column covers twelve passes instead of four. Index construction does not run diagnostics, so it is unaffected.

### Category breakdown on a prebuilt index (v0.8.0)

| Case | Diags | Duplicates | Impls | Aliases | Declaration rules | Self | Structural | Symbol |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Small | 0 | 0.003 ms | 0.004 ms | 0.001 ms | 0.030 ms | 0.003 ms | 0.17 ms | 0.11 ms |
| Medium | 0 | 0.021 ms | 0.081 ms | 0.003 ms | 0.706 ms | 0.060 ms | 1.28 ms | 0.85 ms |
| Large | 0 | 0.121 ms | 0.581 ms | 0.013 ms | 5.002 ms | 0.441 ms | 12.98 ms | 8.10 ms |
| Deep | 0 | 0.000 ms | 0.006 ms | 0.000 ms | 0.031 ms | 0.004 ms | 0.05 ms | 0.03 ms |
| Malformed | 81 | 0.004 ms | 0.009 ms | 0.000 ms | 0.114 ms | 0.003 ms | 0.24 ms | 0.24 ms |
| Declarations | 0 | 0.037 ms | 0.088 ms | 0.015 ms | 0.570 ms | 0.041 ms | 1.45 ms | 0.71 ms |
| New-rules | 725 | 0.058 ms | 0.034 ms | 0.003 ms | 0.564 ms | 0.033 ms | 1.86 ms | 1.20 ms |

### Option filtering on a prebuilt index (v0.8.0)

| Case | Default | No information | Structural off | Declaration off | Reference off | Disabled |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Medium | 2.278 ms | 2.276 ms | 0.593 ms | 1.374 ms | 2.136 ms | 0.0003 ms |
| Large | 16.993 ms | 17.771 ms | 6.275 ms | 9.143 ms | 16.247 ms | 0.0004 ms |
| Malformed | 0.326 ms | 0.320 ms | 0.141 ms | 0.179 ms | 0.298 ms | 0.0003 ms |
| Declarations | 2.324 ms | 2.170 ms | 0.821 ms | 1.267 ms | 1.472 ms | 0.0003 ms |
| New-rules | 2.550 ms | 2.448 ms | 1.022 ms | 1.528 ms | 2.307 ms | 0.0003 ms |

Disabled returns in under a microsecond because it exits before any pass. Category toggles skip the corresponding pass group; `showInformation: false` removes only the informational result.

### Config-change refresh

`scripts/diagnostics-benchmark.js` opens a fresh fake document per sweep, builds its state once, then requests diagnostics for all 31 non-default option combinations on the same document and verifies the state object and index are reused.

| Case | Option sets | Mean refresh per uncached option set | Cold open (index + default diagnostics) |
| --- | ---: | ---: | ---: |
| Medium | 31 | 0.620 ms | 18.59 ms |
| Large | 31 | 5.703 ms | 60.66 ms |
| Malformed | 31 | 0.073 ms | 1.18 ms |
| Declarations | 31 | 0.503 ms | 9.35 ms |
| New-rules | 31 | 0.567 ms | 5.88 ms |

A real setting change usually moves between two cached keys, so the common path is a `Map` lookup; the sweep measures the worst case of an option set never seen before on that document version. Re-parsing or re-indexing would multiply the cost by roughly ten on the large file.

### Cached provider sequence

`scripts/cache-benchmark.js` measures a provider sequence with medians of 3 rounds on medium (1,801 lines) and large (9,001 lines) generated documents. The uncached sequence runs one diagnostics pass, five definition calls that rebuild the index each time, and text-based completion. The cached sequence runs one diagnostics pass on a fresh fake document, then five definition calls and completion through `src/documentState.js`. Cached steady runs the five cached definitions and indexed completion on an already-cached document.

| Metric | Medium v0.7.0 | Medium v0.8.0 | Large v0.7.0 | Large v0.8.0 |
| --- | ---: | ---: | ---: | ---: |
| Diagnostics | 3.26 ms | 4.79 ms | 19.29 ms | 26.11 ms |
| Uncached navigation (5x) | 15.27 ms | 15.52 ms | 92.34 ms | 87.21 ms |
| Text completion | 1.43 ms | 1.20 ms | 6.60 ms | 6.98 ms |
| Indexed navigation (5x) | 0.001 ms | 0.001 ms | 0.001 ms | 0.001 ms |
| Indexed completion | 0.04 ms | 0.04 ms | 0.18 ms | 0.18 ms |
| Uncached sequence | 18.83 ms | 20.68 ms | 110.29 ms | 121.10 ms |
| Cached sequence | 3.51 ms | 4.20 ms | 17.09 ms | 28.35 ms |
| Cached steady | 0.058 ms | 0.038 ms | 0.302 ms | 0.255 ms |

Indexed navigation, indexed completion and cached-steady timings are unchanged (differences are within noise). The cached sequence and diagnostics line are higher because the default diagnostics pass now executes the additional rules; the cache itself still replaces five index rebuilds with one build per document version. The cache holds one complete index and up to 32 diagnostic result lists per open document, bounded by open documents and released on close; it does not reduce memory for a single large open file.

### Earlier optimization baseline (0.6.0)

The v0.6.0 paired optimization (v0.5.0 baseline versus v0.6.0 on paired five-round medians) reduced large index construction from 260.97 ms to 30.19 ms and large full analysis from 248.49 ms to 37.55 ms, with medium full analysis falling from 11.82 ms to 5.04 ms. Those gains came from the tokenizer, bracket matching, single-tokenization parsing and precomputed symbol lookups, which 0.8.0 still uses; 0.8.0's regression is confined to the diagnostics pass itself and is explained by the new rules above.

### Differential correctness

`scripts/differential.js --write` originally recorded exact outputs into snapshots; `test/snapshots/v0.5.0-differential.json` is kept as a historical record. `test/snapshots/v0.7.0-differential.json` remains unchanged and is still checked against all fixtures plus synthetic navigation, scopes, duplicates, malformed input, generics, CRLF and large cases, comparing exact token streams, parsed symbols, full index records, definition/reference/rename results, diagnostics, completion entries and hover content. `v0.8.0` adds `test/snapshots/v0.8.0-differential.json`, written with `node scripts/differential.js --write-v080 test/snapshots/v0.8.0-differential.json` and checked with `--check-v080` or the second test in `test/differential.test.js`. Its two synthetic inputs (`structural_rules` and `declaration_rules`) exercise all 19 new codes and record exact diagnostic codes, severities, messages, ranges and related information. Any future behavior change must update the snapshots deliberately rather than weakening the comparison.

### Correctness fixes in 0.7.0 (retained)

- Parser member scanning stays aligned after a nested brace inside a method body, so methods following a nested block or closure still receive correct member ranges and parents.
- Symbol indexing no longer crashes or shadows an outer type when `sizeof(T)` names a local declaration inside a function; `sizeof` type arguments resolve through the same type-position path as other casts and generic arguments.

## Known limits

- Document-scoped only: no cross-file or workspace index, import resolution or compiler symbol table.
- Syntax only: no type checking, overload resolution, borrow/lifetime validation or expression evaluation.
- Arbitrary receiver types are not inferred. Fields resolve through `self.` or a resolved struct-literal type.
- Modules and impl blocks are not renameable. Interface and target type names inside an impl header do resolve.
- Duplicate declarations in one scope are ambiguous and produce no navigation or rename result.
- `self.` members and local type suggestions come from the current document only.
- Standard-library member lists contain only APIs verified from the bundled language reference.
- Unusual whitespace or non-documented syntax may produce an incomplete outline, an unresolved reference or no diagnostic.
- Diagnostics are local and syntactic only: the 29 rules cover structural, declaration and self placement checks. Type, ownership-move, borrow validity, overload, conformance, control-flow and other compiler diagnostics are not reproduced, and extension `NRQxxxx` codes are independent of compiler numbering.
- Diagnostic settings are five boolean toggles; individual rules, severities and messages are not configurable.
- Unknown identifiers, imported symbols and arbitrary receiver members are intentionally not reported as unresolved.
- Formatting remains outside this extension by design.
- Performance limits remain: analysis is synchronous and single-threaded, tokenization and parsing rewrite the whole document, and an edit invalidates the document cache so the next operation re-indexes the full document. There is no incremental parsing.
- Large-document costs are dominated by tokenization/parsing in index construction (41.18 ms of the 67.78 ms large full pass in the 0.8.0 run); the expanded diagnostic pass accounts for the rest and is the reason the full pass grew from 47.17 ms in 0.7.0. Setting changes reuse the index and cost one diagnostic pass per uncached option combination.
- Timings are local shared-machine measurements and vary under background load; they are not portable performance guarantees.
