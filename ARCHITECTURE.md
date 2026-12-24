# Local Intelligence Architecture

This document describes the offline language services in version 0.10.0 (Advanced Editor Experience & Structural Intelligence). Everything runs inside the VS Code extension host. There is no language server, compiler call, network request, background worker or runtime dependency. The 0.10.0 editor providers, the shared structure layer, settings and benchmark methodology are documented in the dedicated sections below; all 0.9.5 parser, index, diagnostics and quick-fix behavior remains unchanged.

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
   +--> src/structure.js: cached headers, parameters, generics, modifiers, signatures, brace depths, local bindings, call contexts, statement bounds
   |
   +--> src/diagnosticStructural.js: delimiters, literals, names, generics, modifiers, signatures, ownership placement
   |
   +--> src/diagnosticSymbols.js: duplicates, impl headers, type aliases and self
   |
   +--> src/diagnosticDeclarations.js: visibility misuse, method bodies, module/import placement, main signature
   |
   +--> src/diagnostics.js: diagnoseIndex over one index with option filtering, deduplication and sorting
   |
   +--> src/languageService.js: symbols, completion contexts (including scoped locals and parsed members), hover lookup
   |
   +--> src/semanticTokens.js: parser-derived semantic token list cached on the index and delta encoding
   |
   +--> src/formatter.js: conservative token-preserving document, range and on-type formatting
   |
   +--> src/signatureHelp.js: structural and verified built-in signature resolution
   |
   +--> src/foldingRanges.js, src/selectionRanges.js: cached folding ranges and nested selection chains
   |
   v
src/documentState.js: versioned WeakMap cache of one index plus per-options diagnostics per document
   |
   +--> src/quickFixes.js: deterministic minimal edits for supported diagnostics
   |
   v
src/extension.js: 14 cached providers, quick-fix code actions, semantic token emitter, one diagnostic collection, lifecycle invalidation and setting-driven refresh
```

Diagnostic modules:

| Module | Responsibility |
| --- | --- |
| `src/diagnosticCatalog.js` | Stable code, severity, category, title and description catalog for all 30 codes. |
| `src/diagnosticShared.js` | Shared sets, delimiter maps, token-range conversion, diagnostic construction, cached per-index token facts and cached visibility-context collection. |
| `src/diagnosticStructural.js` | Unterminated-block-comment, delimiter, literal, declaration-name, generic, reserved `trait`, visibility-modifier, generic-parameter, signature, `register`, `mut`, `borrow` and ownership-combination passes (`NRQ1001`-`NRQ1018`). |
| `src/diagnosticSymbols.js` | Duplicate (`NRQ2001`), impl (`NRQ2002`), type-alias (`NRQ2003`) and self (`NRQ3001`) passes. |
| `src/diagnosticDeclarations.js` | Visibility misuse (`NRQ2014`), interface method bodies (`NRQ2015`), required method bodies (`NRQ2016`), module/import placement (`NRQ2017`-`NRQ2020`) and `main` signatures (`NRQ2021`). |
| `src/diagnostics.js` | Public `analyze`, `diagnoseIndex` over an existing index, option normalization/filtering, deduplication, sorting and re-exports. |
| `src/quickFixes.js` | Deterministic quick-fix construction from indexed diagnostics, exact line-start offset mapping and minimal edits. |

Editor feature modules added in 0.10.0:

| Module | Responsibility |
| --- | --- |
| `src/structure.js` | Pure structural query layer over the cached parser index: header bounds, parameters, generics, modifiers, signatures, brace depths, local bindings, local and generic name resolution, call contexts and statement bounds. Caches a structure table on `index.structure` (and brace depths on `index.braceDepths`). |
| `src/semanticTokens.js` | Semantic token legend, classification from index records, local bindings, parameters, generics and verified built-in data, cached on `index.semanticTokens`, and VS Code delta encoding. |
| `src/formatter.js` | Line-based conservative formatting: indentation from brace/paren depth, safe inter-token spacing, verbatim literals and comments, CRLF preservation, structural-unsafe bailout, range isolation and on-type edits. |
| `src/signatureHelp.js` | Structural signature extraction and resolution for local functions/methods, `self.` members, unique local type receivers, documented built-in functions and documented member APIs; nested-parenthesis active parameter calculation. |
| `src/foldingRanges.js` | Declaration, multiline block comment and contiguous import-group folding ranges cached on `index.foldingRanges`. |
| `src/selectionRanges.js` | Inner-to-outer selection chains from nearest token, enclosing statement, enclosing declaration or bracket group and full document. |

`src/languageData.js` owns the bundled keyword, type, built-in, module and member API tables plus hover metadata. It has no VS Code imports. It exposes 151 completion entries (62 keywords, 60 types, 29 built-ins), 27 standard modules and 126 qualified member APIs across 20 receiver tables (`memory`, `list`, `text`, `string`, `result`, `channel`, `task`, `math`, `fs`, `file`, `env`, `time`, `drop`, `math3d`, `text_map`, `random`, `Rng`, `terminal`, `Terminal`, `KeyEvent`). Types `Vec3`, `Vec4`, `Mat4`, `Rng`, `Terminal` and `KeyEvent` come from the language reference; entries are hand-curated from verified documentation and never generated or invented.

## Tokenizer

`tokenize(text)` is a single forward scan. It produces tokens with:

- `type`: `keyword`, `identifier`, `number`, `string`, `char`, `comment` or `punctuation`
- `value`, `start`, `end`
- `line`, `column`, `endLine`, `endColumn`

The tokenizer recognises:

- `//` line comments and `/* ... */` block comments. Block comments do not nest. An unterminated block comment is consumed to the end of the document as one comment token; `NRQ1018` reports that token's exact range.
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

Structural and declaration passes share derived data cached per index in a `WeakMap` in `src/diagnosticShared.js`: `getTokenFacts(index)` builds statement starts, bracket depths, binding positions and ordered occurrence lists for keywords, declaration keywords, brackets, comments and literals once; `collectVisibilityContext(index)` builds allowed/disallowed visibility contexts once using a sweep and stack over records/statements. Rules iterate these indexed lists rather than rescanning all tokens per check, and module/import placement considers only depth-0 entries (plus nested `module`/`import` violations). The cache key is the index object, so a new document version or new index naturally rebuilds derived facts and closed documents retain nothing.

A diagnostic contains `code`, `severity`, `category`, `message`, exact `range` and optional `relatedInformation` entries with exact ranges. Codes are stable and are this extension's own numbering, independent of compiler diagnostic codes even where numbers overlap:

| Family | Codes | Setting category | Purpose |
| --- | --- | --- | --- |
| Structural | `NRQ1001`-`NRQ1018` | `structural` | unterminated block comments, delimiters, literals, declaration names, unclosed generics, reserved `trait`, visibility modifier conflicts/duplicates, generic parameter shape/duplicates, function signatures/parameter duplicates, `register`/`mut`/`borrow` placement and conflicting ownership qualifiers |
| Declaration | `NRQ2001`-`NRQ2003`, `NRQ2014`-`NRQ2021` | `declaration` | same-scope duplicates, malformed `impl` headers, type alias missing `=`, visibility misuse, interface method bodies, missing method bodies, module/import placement, duplicate module declarations, late imports and invalid `main` signatures |
| Reference | `NRQ3001` | `reference` | `self` outside a method |

Severities come from the catalog: all rules are errors except `NRQ2020` (warning) and `NRQ1009` (information).

### Pass order and rules

Structural passes run first (when `structural` is enabled). A comment pass (`NRQ1018`) runs before them over the cached comment-token list: a block comment token whose text does not end with `*/` is reported over the full token range. Block comments do not nest, so `/**/` is valid and `/*/` is not. The remaining structural passes run in this order:

1. **Delimiter pass (`NRQ1001`/`NRQ1002`/`NRQ1003`).** A stack matches `()`, `[]` and `{}` over code tokens only, so comments and literal contents are ignored. A mismatch recovers to the matching opener when one exists, discards the damaged fragment and suppresses a residual unclosed outer delimiter from that damage. At the end, only the deepest remaining opener is reported; other remaining openers become related information. A malformed declaration or unclosed generic before the opener suppresses `NRQ1001`.
2. **Literal pass (`NRQ1004`).** String and character tokens are checked for a closing quote. An odd run of backslashes before the final quote leaves the literal unterminated.
3. **Declaration-name pass (`NRQ1005`).** A declaration keyword (`module`, `function`, `struct`, `class`, `enum`, `interface`, `type`) that is not followed by an identifier is reported, unless it is preceded by `@`, `.` or `::`. A declaration with a missing name suppresses its unclosed body symptom.
4. **Generic-closure pass (`NRQ1006`).** A `<` immediately after a declaration name (including declarations with a visibility prefix such as `public impl<T>`) is scanned with balanced `>>`/`>>>` handling. Function-type parameters such as `fn(int) -> int` inside generic lists are skipped as balanced groups, so they no longer trigger false positives. If a body or terminator arrives before the matching `>`, the generic list is reported; an unfinished list at end of file is not. A malformed generic suppresses its downstream unclosed body.
5. **Reserved-trait pass (`NRQ1007`).** A `trait` keyword token not preceded by `.` or `::` is reported with a message to use `interface` with `impl`.
6. **Visibility-modifier pass (`NRQ1008`/`NRQ1009`).** Visibility tokens (`public`, `private`, `protected`) are grouped per declaration record or per statement segment using the cached `collectVisibilityContext` sweep/stack helper. Tokens on declaration prefixes and struct/class fields count as allowed positions; tokens qualified by `.`/`::` (including member accesses such as `foo.private`), regions at malformed brace depth and unknown contexts are ignored. Within a group, two different modifiers produce `NRQ1008` on the conflicting modifier with the first as related information; repeated identical modifiers produce `NRQ1009` (information) on the duplicate with the first as related information.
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
19. **Module and import placement (`NRQ2017`-`NRQ2020`).** One linear scan tracks brace depth and top-level declaration keywords. `module` inside braces reports `NRQ2017`; top-level `module` after the first reports `NRQ2019` on the keyword with the first module related; `import` inside braces reports `NRQ2018`; a top-level `import` after the first top-level declaration keyword reports `NRQ2020` (warning) on the `import` keyword with the first declaration related. Tokens preceded by `.` or `::` are ignored.
20. **`main` signature (`NRQ2021`).** A top-level function named `main` is checked when its header has no `extern`, `@`, string token or calling convention before the name and has a closed parameter list. Any non-comma token between the parentheses reports `NRQ2021` on the name range. Return-type tokens before `function` (after skipping visibility, `static`, `comptime`, `async` and annotations) must be a single `int` or `void`; anything else reports `NRQ2021` over the return-type token range. Annotations with malformed structure or body-less headers are skipped.

Reference pass runs last (when `reference` is enabled):

21. **Self pass (`NRQ3001`).** `self` is accepted only when a callable scope is inside a class, struct, interface or `impl`. One report is produced per affected scope.

### Quick fixes

`src/quickFixes.js` is a pure local module with no VS Code imports. `buildQuickFixes(index, diagnostics)` accepts a prebuilt symbol index and diagnostic list and returns deduplicated `{ code, title, diagnostic, edits }` entries. Diagnostic ranges are converted to token offsets by binary search over precomputed line starts (`computeLineStarts`/`positionAtOffset`), avoiding a text rescan per diagnostic, and an empty diagnostic list returns immediately.

The supported relationships are intentionally limited to cases the local parser can prove without guessing:

| Code | Fix | Guard |
| --- | --- | --- |
| `NRQ1007` | Replace `trait` with `interface`. | Only when the trait body contains method signatures only. |
| `NRQ1008` / `NRQ1009` / `NRQ2014` | Remove a visibility modifier and one adjacent space/tab (trailing first, otherwise one leading). | Only when the diagnostic range resolves to the modifier token. |
| `NRQ1012` | Remove an unexpected comma, or insert `()` after the function/method name or closed generics. | Only when the malformed header/segment is unambiguous. |
| `NRQ1014` | Swap directly adjacent `var`/`let` and `register`, preserving `[ \t]+`. | Only when separated solely by spaces or tabs. |
| `NRQ1017` | Remove the later ownership qualifier and one adjacent space/tab. | Only when the diagnostic range resolves to the later qualifier. |

Unsupported codes yield no fix. Duplicate fixes are suppressed by `code|line|character|title`. Edits preserve surrounding formatting and never touch comments or literals because resolution is token-based.

### What is not reported

There is no undefined-name pass. Imports, external names, unknown calls, arbitrary receivers and ambiguous local references are deliberately left alone because the local model cannot prove them wrong. These compiler-level diagnostics are outside the extension: type checking and mismatches, borrow/lifetime validity and outliving, ownership-move errors, numeric conversion errors, overload resolution, generic constraint satisfaction, interface conformance and missing implementations, unreachable code, missing returns and control-flow errors. Even overlapping `NRQxxxx` numbers do not imply compiler equivalence.

### VS Code adapter and settings

The VS Code adapter creates one `createDiagnosticCollection('nirqoba')`, analyses open, changed and saved Nirqoba documents, and deletes a document's diagnostics when it closes. Existing open documents are analysed once at activation.

For diagnostics, five resource-scoped boolean settings are contributed in `package.json` and read per document with `vscode.workspace.getConfiguration('nirqoba', document.uri).get('diagnostics.<key>')`:

| Setting | Key passed to `diagnoseIndex` |
| --- | --- |
| `nirqoba.diagnostics.enabled` | `enabled` |
| `nirqoba.diagnostics.structural` | `structural` |
| `nirqoba.diagnostics.declaration` | `declaration` |
| `nirqoba.diagnostics.reference` | `reference` |
| `nirqoba.diagnostics.showInformation` | `showInformation` |

All default to `true`, preserving the v0.7.0 set of findings. `readDiagnosticOptions` only forwards boolean values; anything else falls back to defaults. When `enabled` is `false`, the adapter deletes the collection entry for the document and returns without calling `getDocumentAnalysis` or `getDocumentDiagnostics`, so no parse, index build or diagnostic pass runs. Other settings filter passes as described above. The workspace `onDidChangeConfiguration` listener checks whether `nirqoba.diagnostics` or any individual key changed and, if so, refreshes every open Nirqoba document immediately. Editor provider functionality (outline, navigation, rename, completion, hover, semantic tokens, formatting, signature help, folding ranges and selection ranges) never consults diagnostic settings and keeps working while diagnostics are disabled.

As of 0.9.5 the adapter registered seven providers (document symbols, completion, hover, definition, references, rename and code actions) plus five workspace listeners and the diagnostic collection, for 13 subscriptions. In 0.10.0 the registration grew to fourteen providers (adding semantic tokens, document formatting, range formatting, on-type formatting, signature help, folding ranges and selection ranges), five workspace listeners, the diagnostic collection and the semantic tokens change emitter, for 21 subscriptions; see "Editor settings, provider registration and refresh (0.10.0)" above. `NirqobaCodeActionProvider` runs only for Nirqoba documents with diagnostics enabled. It takes context diagnostics, filters them by the requested range and by live settings (category and information visibility from the catalog), and only falls back to cached document diagnostics when the context list is empty. Unsupported diagnostics produce no action. Returned actions are `QuickFix` kind with exact workspace edits and carry the associated diagnostic when supplied by the context. Applying an edit triggers the normal change lifecycle, so diagnostics refresh immediately after a fix or manual edit.

### Per-document analysis cache

`src/documentState.js` owns a module-level `WeakMap` keyed by the VS Code document object. Each entry stores the document version, text, built symbol index, a default `diagnostics` field and a `diagnosticsByOptions` `Map` keyed by the five-bit option key. `getDocumentAnalysis(document)` validates the entry by numeric `document.version`; for unversioned documents it compares `getText()` with the cached text. A mismatch rebuilds the entry. `getDocumentDiagnostics(document, options)` normalizes the options, returns the existing result for that key when cached, and otherwise runs `diagnoseIndex` on the cached index. The default key also populates `state.diagnostics` so existing callers see no change.

Because the option key space is five booleans, each document state holds at most 32 diagnostic result lists, all released with the state on edit invalidation or close. Navigation, editor and diagnostic passes share the same index. In 0.10.0 the index also holds the lazily cached `structure`, `semanticTokens`, `braceDepths` and `foldingRanges` data, so all of them are invalidated together on edit and released with the state on close. Selection ranges are not stored on the index; they are recomputed per request.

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
| `types` | `let `, `var `, `as `, `-> `, `ptr `, `borrow `, `where T: `, `Result<` | known types, local type declarations and in-scope generic parameters |
| `members` | `memory.`, `memory.al`, `list.`, `task.`, `self.`, `LocalType.` | verified APIs, enclosing type members or parsed local-type members |
| `none` | declaration names, unknown member access | no suggestions |
| `all` | ordinary expression positions | 151 bundled entries plus in-scope locals, parameters, generic parameters and document functions when an index is supplied |

`self.` and type positions read declarations from the current document, using the provided cached index when available. `self.` finds the innermost enclosing container and lists that container's fields and methods (plus impl target members). Type positions add local struct, class, interface, enum and type-alias names and in-scope generic parameters after the bundled types, with duplicate labels removed. Import positions add aliases or module names already imported by the document. Other member menus are receiver-filtered from the bundled API tables; an identifier receiver that is not a local binding or generic parameter and does not match a bundled receiver may list parsed fields and methods of a local type record with that name. Unknown and local-variable receivers return no suggestions instead of keyword noise. In 0.10.0 the completion provider obtains the document analysis on demand, so the first completion request uses the indexed structure even before diagnostics have run.

## Hover

`findDocumentationForLine(lineText, character)` first checks for a qualified receiver (`memory.allocate`, `math3d.mat4_identity`, `terminal.Terminal.new`) and resolves the member entry, then falls back to the bundled word table. Entries may contain a summary, signature, example and notes. The VS Code adapter renders them as Markdown with `nirqoba` code blocks.

In 0.10.0 the hover provider first tries local hover, using the same document index:

- a local parameter, `let`/`var`/`const` binding or generic type parameter resolved at the position shows its local kind and, for parameters, its declared parameter text; a binding shows its keyword;
- a member after `self.` shows its kind, owning type name and structural signature when the member resolves uniquely;
- a locally resolved declaration shows its kind and structural signature.

Local hover returns plain Markdown with `nirqoba` code fences and falls back to the bundled documentation lookup when nothing local resolves. Unknown words still produce no hover.

## Structure layer (0.10.0)

`src/structure.js` is a pure module shared by every editor provider. It works only from the token stream and symbol index already cached for the document; it never re-tokenizes, invokes the parser separately or fabricates types. `ensureStructure(index)` lazily builds and stores `index.structure`:

- `byId[record.id]` holds each record's header bounds (`headerOf`), parameter list (`parametersOf`), generic parameters (`genericsOf`), prefix modifiers (`modifiersOf`) and collapsed signature text (`signatureOf`).
- `bindings` collects `let`/`var`/`const` names with depth, scope record and name range; `bindingsByName`, `parametersByName` and `genericsByName` group them for lookup.
- Parameters are collected from declaration parameter lists, generic parameters from closed generic lists on functions, methods, types and impls (each entry carries an exact `range`), and both are grouped by name for shadowing-aware resolution.

`resolveLocalBinding(index, name, offset)` returns the nearest binding that starts before the offset, has depth at most the reference depth and whose scope contains the reference scope; a later binding at the same or deeper level shadows an earlier one. `resolveLocalName` checks parameters and bindings; `resolveGenericName` checks generic parameters. `braceDepths`/`depthAtOffset` cache brace depth per code token. `callAt(index, offset)` scans backwards over balanced brackets to the innermost open call at the cursor (or at a comma or closer boundary), skips a generic argument list after the callee, and counts top-level commas before the cursor with nested `()`, `[]`, `<>` and brace awareness; incomplete calls use the last token as the provisional closer. It returns the callee token, optional `.`/`::` receiver token and `activeParameter`. `statementBoundsAt` scans outwards over balanced brackets to statement, colon or brace boundaries for selection ranges. `tokenAtOffset` and `tokenIndexAtOffset` provide binary-search token lookup.

Every cache lives on the index object (`index.structure`, `index.braceDepths`, `index.semanticTokens`, `index.foldingRanges`), so an edit invalidates the index and all derived editor data together, and closing a document releases them with the document state. Producers and consumers never hold results beyond the index.

## Semantic tokens (0.10.0)

`computeSemanticTokens(index)` returns `{ line, character, length, tokenType, tokenModifiers }` entries and caches them on `index.semanticTokens`. The legend declared to VS Code is:

- token types: `namespace`, `type`, `class`, `enum`, `interface`, `struct`, `typeParameter`, `parameter`, `variable`, `property`, `enumMember`, `function`, `method`;
- token modifiers: `declaration`, `readonly`, `static`, `defaultLibrary`.

Classification rules:

- Declarations and verified references use the indexed record kind (`module` to `namespace`, `struct`, `class`, `interface`, `enum`, `type`, `function`, `method`, `field` to `property`, `variant` to `enumMember`). Declaration-name tokens get the `declaration` modifier; matching `static`/`readonly` prefix modifiers and built-in default-library markers are added where established.
- Local bindings, parameters and generic type parameters are classified in their scopes using the same shadowing-aware resolution as completion and signature help; references that resolve to them use `variable`, `parameter` or `typeParameter`.
- Documented built-in modules, types and functions from `src/languageData.js` are marked `defaultLibrary`. Qualified built-in member names are classified when the receiver is a documented module or built-in type; import-alias member calls and unknown receiver members are left to TextMate.
- Keyword and storage-modifier keyword tokens are never given semantic token types. Multi-line tokens are skipped.
- A claimed-offset set prevents a token from receiving more than one classification; the parser/index remains authoritative for what is classified.

The VS Code provider checks `isNirqobaDocument`, checks `nirqoba.semanticHighlighting.enabled` for that document and returns `undefined` without touching analysis when disabled. Otherwise it obtains the index from `getDocumentAnalysis(document)`, computes cached tokens and returns `new vscode.SemanticTokens(encodeSemanticTokens(tokens))`. Encoding emits standard five-integer deltas (deltaLine, deltaStart, length, tokenType index, tokenModifiers bitset). Because the token list is cached on the index and the emitter refreshes on Nirqoba edits when the setting is enabled, repeated requests do not recompute and edits cannot serve stale tokens.

## Formatter (0.10.0)

`src/formatter.js` is line-based and token-preserving with no VS Code imports and no external formatter.

- `normalizeFormatOptions` accepts `{ indentWidth, useTabs }`: integer widths are clamped to 1 to 8 (default 4), non-integers fall back to 4, and `useTabs` accepts only booleans.
- `analyzeLines` tokenizes the normalized text once, marks recognized generic angle tokens (`markGenericAngles`), records tokens per line, brace depth and paren/bracket depth per line, and lines occupied by multiline comments, strings or character literals (`skipLines`). `isStructurallyUnsafe` reports an unterminated block comment, string or character literal, or any unbalanced `()`, `[]` or `{}`; when unsafe, every formatting entry point returns the source unchanged.
- Formatted lines are rebuilt from token values with `buildLine`/`needsSpace`: indentation follows depth (a leading closer reduces its own line by one level, and lines inside open parentheses gain one level); spaces before `, ; ) ] . ::` are removed; `,` and `;` are followed by one space; binary operators and `=` get surrounding spaces; recognized generic angle brackets stay tight; unary `- + * & ~` stay attached based on the previous token; `?` and `:` keep the presence or absence of the original adjacent gap; comments stay verbatim; blank or tokenless lines have trailing whitespace trimmed. Lines in `skipLines` are left byte-for-byte unchanged.
- `formatDocument(text, options)` returns a string and preserves CRLF when the input used CRLF (`normalizeWithEol`). `formatRange(text, range, options)` computes line formatting from the whole tokenized document so brace depth is correct, but applies new text only to lines inside the inclusive range, treating an end at column 0 as exclusive; other lines are copied from the source. `formatOnType(text, position, character, options)` returns at most one line edit for the current line and only for `}` or newline; semicolons and other characters return `[]`. Formatting is idempotent because spacing rules depend only on token values and the presence of punctuation gaps.

The VS Code providers map these strings to minimal `TextEdit`s: document formatting emits one full-document replace only when text changed (restoring the original CRLF); range formatting emits per-line replacements only for changed lines inside the range; on-type formatting emits one line replacement at the requested line. `readFormatOptions(document)` reads the two resource-scoped format settings on every request, so option changes take effect on the next format action. Unchanged output returns an empty edit list.

## Signature help (0.10.0)

`getSignatureHelp(index, offset)` uses `callAt` to locate the active call and `resolveCallee` to resolve it conservatively:

- `self.name(` resolves through `selfMemberAt` inside the innermost enclosing class, struct, interface or `impl` block. Inherent `impl Box {` blocks are not indexed as impl scopes, so their members are not resolved this way.
- `Receiver.name(` resolves only when `Receiver` is an identifier that is not shadowed by a local binding or generic parameter and uniquely names a local `struct`, `class`, `interface`, `enum` or `type` with exactly one non-ambiguous method of that name. Duplicate or ambiguous methods resolve to nothing. Otherwise the receiver falls back to documented built-in member data (`memberEntries(receiver)`), which requires a verified entry with a signature.
- Unqualified `name(` is rejected when a local binding or generic parameter of that name resolves at the callee position (resolution only considers bindings declared at or before that offset and inside the reference scope, so a later binding does not hide an earlier call target). A locally resolved function or method must be unique; otherwise the documented built-in function table is consulted. Only built-in entries with `kind === 'builtin'` and a documented signature produce help; `input` has no documented signature and returns nothing.

Locally resolved signatures come from the declaration's structural parameters (`structure.parameters`), with parameter labels exactly as declared; no types or documentation are invented. Built-in signatures are parsed from the bundled verified signature text with nested `<>`, `()` and `[]` awareness. Zero-parameter signatures return one signature with no parameters and `activeParameter: 0`. Otherwise `activeParameter` is `callAt`'s nested-parenthesis-aware count, clamped to the parameter count minus one. Calls with incomplete parentheses still resolve using the provisional closer. The result carries one signature (no overload sets), `activeSignature: 0`, and documentation only when the bundled entry provides it. Ambiguous, duplicate, shadowed, unresolved and undocumented callees return `undefined`. The provider registers with trigger characters `(` and `,` and retrigger character `,`.

## Folding and selection ranges (0.10.0)

`computeFoldingRanges(index)` caches `index.foldingRanges`. Ranges are deduplicated `{ start, end }` zero-based line pairs with `end > start`:

- records of kind `struct`, `class`, `interface`, `enum`, `impl`, `function`, `method` and `type` fold from their header's first token line to the closing brace line when a body is matched, or to the terminator line (`;`) for body-less declarations with a terminator after the header;
- block comment tokens that start with `/*` and span multiple lines fold from the comment's start line to its end line (an unclosed block comment that spans lines still folds to its consumed end);
- contiguous runs of top-level import declarations fold as a group.

The provider returns `FoldingRange[]` with `start` and `end`; invalid bounds are never produced because non-finite values and `end <= start` are skipped.

`chainForOffset(index, offset)` returns ranges from innermost to outermost: the token at the offset (or a one-character fallback range when the cursor is between tokens), the enclosing statement from `statementBoundsAt`, enclosing declarations from the index, enclosing bracket groups, and the full document range. Ranges are appended only when they are not identical to the previous range and are contained by it, so the chain is strictly nested and ordered. `selectionRangesAt(index, offsets)` maps several offsets directly. The VS Code provider converts each chain into a linked `SelectionRange` (`parent` points outward) for each requested position; a position with no usable token still yields a valid full-document range. Selection ranges are not cached on the index and are recomputed per request.

## Completion, hover and definition extensions (0.10.0)

The completion service consumes the structure layer when an index is available:

- In ordinary expression positions, `localSymbolEntries(index, offset)` adds fields and methods of each enclosing scope, in-scope parameters declared before the cursor, in-scope generic parameters, prior `let`/`var`/`const` bindings whose scope contains the cursor, and document functions. Entries are appended after the bundled completion table and deduplicated by label, so a bundled label wins a collision. The VS Code adapter assigns `sortText` groups so local bindings and members sort first, then generic parameters, local types, local functions, modules, types and the remaining bundled entries.
- `self.` lists parsed fields and methods of the innermost enclosing container (plus the impl target when present). An identifier receiver first uses the bundled member table when it matches a known module or built-in type; otherwise, if the receiver is not a local binding or generic parameter, it lists parsed members of a local type record with that name. Other receivers produce no member menu; there is no receiver type inference.
- Type positions add in-scope generic parameters and local types after the bundled types. Context detection uses token structure rather than line patterns alone; trailing type contexts such as `let T ` are classified before declaration branches. Unknown receivers and ordinary local-variable receivers still produce no suggestions.

The completion provider obtains `getDocumentAnalysis(document)` on demand so scoped completion works on the first request before diagnostics have warmed the cache. Definition retains the existing indexed lookup and falls back to local binding, parameter or generic resolution at the token under the cursor. Hover uses the local lookup described above. All three providers normalize the incoming position with `positionOffset`, which wraps plain `{ line, character }` objects in a real `vscode.Position` before calling strict `TextDocument.offsetAt`.

## Editor settings, provider registration and refresh (0.10.0)

`package.json` contributes three resource-scoped editor settings in addition to the five diagnostic booleans:

| Setting | Type / default | Reader and behavior |
| --- | --- | --- |
| `nirqoba.semanticHighlighting.enabled` | boolean / `true` | `readSemanticHighlightingEnabled(document)`: only a boolean disables; any other value defaults to `true`. Checked inside the semantic token provider before any analysis, and by the edit-driven refresh function so edits do not fire semantic refreshes while disabled. |
| `nirqoba.format.indentWidth` | integer 1 to 8 / `4` | Read by `readFormatOptions(document)` on each formatting request and normalized (integer in 1 to 8, otherwise 4). |
| `nirqoba.format.useTabs` | boolean / `false` | Read by `readFormatOptions(document)`; only booleans are accepted. |

Activation creates one diagnostic collection, a semantic-tokens `EventEmitter`, and registers fourteen providers: document symbols, completion, hover, definition, references, rename, code actions, document semantic tokens, document formatting, range formatting, on-type formatting (`}` and `\n` first triggers), signature help (`(` and `,` triggers, `,` retrigger), folding ranges and selection ranges. Together with the five workspace listeners (open, change, save, close and configuration change), the collection and the emitter, `context.subscriptions` holds 21 entries.

Lifecycle rules for the new providers:

- Change events invalidate the document state, refresh diagnostics and, for Nirqoba documents with semantic highlighting enabled, fire the semantic tokens change event so VS Code requests fresh tokens.
- Closing or changing a document releases the cached structure, semantic tokens and folding ranges along with its index; the semantic emitter holds no per-document state.
- A configuration change affecting `nirqoba.semanticHighlighting` or `nirqoba.semanticHighlighting.enabled` fires the semantic emitter; disabling takes effect on the next provider request, where the provider returns `undefined` immediately. Format settings need no listener because they are read per request.
- Every provider guards on `isNirqobaDocument` and returns empty/no result for other languages. Diagnostics disabled does not affect semantic tokens, formatting, signature help, folding, selection, completion, hover or navigation.

## Grammar and snippets (0.7.0)

`syntaxes/nirqoba.tmLanguage.json` adds scopes for constructs that were previously unscoped or too broad, without changing the handling of comments, strings and characters:

- `propagate` is `keyword.operator.propagation.nirqoba`; `..` and `..=` are `keyword.operator.range.nirqoba`.
- `comptime` and `readonly` are storage modifiers (`storage.modifier.comptime.nirqoba`, `storage.modifier.readonly.nirqoba`); `register` is `storage.modifier.register.nirqoba`; `where` is `keyword.other.where.nirqoba`.
- Contextual `manual` and `managed` in ownership positions are `storage.modifier.ownership.nirqoba`; `managed<T>` and `manual<T>` are `support.type.memory.nirqoba`.
- `static_assert(` is `support.function.builtin.nirqoba`.
- Standard receivers `math3d`, `text_map`, `random` and `terminal` join the qualified-call receiver list. Chained standard-library type calls are matched only for the known types `random.Rng`, `terminal.Terminal` and `terminal.KeyEvent`: the module is `support.class.builtin.nirqoba`, the type is `support.type.builtin.nirqoba` and the method is `support.function.builtin.nirqoba`. Unknown receivers such as a local `widget.Terminal.new()` are deliberately not matched.

The snippet set grew from 26 to 38 prefixes: `closurefn`, `closure`, `genericfn`, `comptime`, `register`, `ownedptr`, `borrowptr`, `reprc`, `channel`, `propagate`, `try` and `impldrop`. All snippet bodies are checked for balanced delimiters and valid tokenization, and expansion through the real editor snippet engine is covered by the Extension Host suite. `trait` remains reserved and is not offered. The snippet set is unchanged in 0.8.0 through 0.10.0.

In 0.10.0 the grammar gives keyword groups distinct theme-aware scopes without changing comment, string or literal precedence:

- operational keywords use `keyword.control.*` (`keyword.control.nirqoba` for `if`/`else`/`while`/`do`/`for`/`in`/`break`/`continue`/`return`/`switch`/`case`/`default`/`match`/`defer`/`goto`, `keyword.control.flow.nirqoba`, `keyword.control.exception.nirqoba`, `keyword.control.async.nirqoba`, `keyword.control.module.nirqoba` and `keyword.control.import.nirqoba`);
- access modifiers (`public`, `private`, `protected`) use `entity.name.type.visibility.nirqoba`;
- binding keywords (`let`, `const`, `var`) use `variable.other.binding.nirqoba`;
- ownership and pointer keywords (`owned`, `borrow`, `shared`, `out`, `manual`, `managed`, `ptr`, `mut` in ownership positions) use `variable.other.ownership.nirqoba`;
- `static`, `register`, `comptime`, `readonly`, `extern`, calling-convention keywords and `resource` remain `storage.modifier.*`.

`package.json` contributes no palette or token-color overrides, so each external theme decides the actual colors. Eight synthetic theme fixtures under `test/fixtures/themes/` and `test/themeScopes.test.js` verify that real theme-like token color rules give these groups distinct colors (13 of 13 surveyed colors distinct across the fixture set); a single-hue theme can still render them identically by its own choice. The manifest also declares `icons/nirqoba-file.png` (32x32 PNG, 2,684 bytes) as the `nirqoba` language file icon. `test/textHygiene.test.js` scans source, resources and documentation for em/en dashes and mojibake; 0.10.0 removed the remaining em dashes and uses plain ASCII separators in hover Markdown and docs.

## Fixtures, test discovery and Extension Host

`test/fixtures/` holds 52 `.nrqba` programs, preserving all 47 pre-0.10.0 fixtures and adding 5 editor fixtures:

- The 47 earlier fixtures are the 7 original base fixtures, 9 expanded valid fixtures (`closures`, `comments_literals`, `generics`, `large_generated` at 1,627 lines, `nested_declarations`, `ownership_managed`, `precision_valid`, `realistic_app`, `stdlib_usage`) and 31 malformed fixtures (the original 10 one-per-code files, 20 added in 0.8.0 for the new diagnostic rules, and `unterminated_block_comment` for `NRQ1018`). `precision_valid` covers `fn(...)` function types inside generic lists, member names matching qualifier keywords and balanced block comments. `test/fixtures.test.js` verifies zero diagnostics and clean indexing on valid fixtures, expected diagnostic codes and severities on every malformed fixture, and targeted TextMate scopes for contexts including comments, literals, ownership, generics and standard-library calls. These 47 fixtures and the four differential snapshots are unchanged in 0.10.0.
- The 5 editor fixtures under `test/fixtures/editor/` are `editor_showcase.nrqba` (declarations, nested scopes, locals, generics, `self.` access and built-ins for the editor providers), `editor_formatting.nrqba` with its expected output `editor_formatting.expected.nrqba`, `editor_incomplete.nrqba` (usable with a missing terminator) and `editor_malformed.nrqba` (malformed input for safety checks). `test/editorFixtures.test.js` verifies every editor fixture across diagnostics, structure, formatting, semantic tokens, signature help, folding, selection and completion/hover/definition safety; that the showcase drives verified signatures, folding and semantic declarations; that the incomplete and malformed fixtures keep every provider safe while reporting their verified diagnostics; and that the formatting fixture matches its snapshot and the snapshot is stable under repeated formatting.

`test/fixtures/themes/` holds 8 synthetic external-theme-like JSON fixtures (`builtin-dark-like`, `builtin-light-like`, `github-light-like`, `monokai-like`, `night-owl-like`, `nord-like`, `one-dark-like`, `tokyo-night-like`) plus a README. `test/themeScopes.test.js` covers built-in and external theme families, checks the sample keywords carry the expected grammar scopes before theme resolution, verifies access, operational and binding keywords resolve to distinct theme-provided colors and that legacy storage scopes would collapse the distinctions, checks each fixture keeps a harmonic palette across code categories, and confirms the extension contributes no hardcoded palette overrides. These JSON files are small synthetic test inputs, not real theme files and not shipped palettes.

`test/textHygiene.test.js` scans extension source, resources, fixtures and documentation for em/en dashes and mojibake, and checks hover Markdown separators are plain ASCII.

`scripts/run-unit-tests.js` discovers every `test/*.test.js` file automatically (excluding Extension Host integration files) and runs them with `node --test`, propagating a nonzero exit code on failures. `npm test` and `npm run test:unit` both use this runner; standalone benchmark scripts remain separate.

The real VS Code suite lives in `test/extensionHost/`: `runTest.js` starts `@vscode/test-electron` against an installed VS Code when `VSCODE_EXECUTABLE_PATH` is set (otherwise a downloaded stable build) with a temporary workspace, and `suite/index.js` runs 26 sequential tests. The 15 pre-0.10.0 tests remain: activation/language registration, completion, hover, definition/references/rename, document symbols, snippet insertion through `editor.action.insertSnippet`, diagnostics open/edit/close lifecycle, non-Nirqoba isolation, cache reuse/refresh/close cleanup, live diagnostic setting changes refreshing open documents, disabled diagnostics staying cleared across multiple isolated documents, providers/navigation continuing to work while diagnostics are disabled, quick-fix code actions applying edits and immediately refreshing diagnostics across multiple documents, unsupported diagnostics being skipped while live settings are followed, and missing-parameter/signature-only-trait quick fixes applying cleanly. The 11 added tests cover the theme-safe manifest contributions and `.nrqba` file icon, semantic token legend/data, live semantic setting toggling without diagnostics, document formatting against the fixture snapshot and live indentation settings, range formatting editing only requested lines, on-type formatting reacting only to braces and newlines, verified signature help and silence for unknown receivers, folding of declarations/comments/import groups, nested selection chains, scope-aware completion without cached diagnostics, and local hover/definition in the real editor. Quick-fix tests query `vscode.executeCodeActionProvider` with the `quickfix` kind and select actions carrying workspace edits, so VS Code's built-in non-quickfix and Copilot chat actions do not affect assertions. `NIRQOBA_EH_FILTER` optionally limits a run to tests whose name contains the supplied substring.

Documents are created as untitled in-memory editors so close events are deterministic; no compiler or network service is involved. The suite passed 26/26 locally on Windows against VS Code 1.85.0 (an isolated downloaded build at the declared minimum) and VS Code 1.146.0 (installed current stable). On the 1.146.0 host, closing a document tab leaves the document in `workspace.textDocuments` and does not fire `onDidCloseTextDocument`; the `closeDocument` helper therefore waits for tabs to disappear for every document and waits for removal from `workspace.textDocuments` only for untitled documents, which does close normally. Cache-clearing assertions use untitled documents and explicit close events. `.github/workflows/ci.yml` runs this suite under `xvfb` on Linux; Linux and macOS were not executed locally in this environment.

## Testing and performance

The unit suite covers tokenizer offsets, masking, hierarchy, exact ranges, multiline declarations, generics, nested declarations, comments and strings, malformed input, deep nesting, large files, completion contexts, `self.` and local-type completion, hover content, definition for every declaration family, references before and after declarations, shadowing, duplicates, qualified names, rename safety, diagnostic ranges, delimiter recovery, duplicate scopes, unresolved-reference quietness, diagnostic options and per-option caching, setting-driven refresh, disabled behavior, multi-document isolation, quick-fix exact edits and edge cases, cached diagnostic facts and visibility reuse, the expanded fixture corpus, grammar scopes, snippets, release metadata, manifest defaults, differential snapshots and offline boundaries. The 0.10.0 additions cover the shared structure layer (headers, parameters, generics, modifiers, signatures, brace depths, local and generic name resolution, call detection at argument, comma, empty-call, nested-call and incomplete-call boundaries, statement bounds and malformed input), semantic token legend, classification, encoding, caching and malformed input, formatter options, fixture snapshot, literal/comment/generic/shift/unary preservation, CRLF, range isolation, on-type edits and unsafe-document bailout, signature help for document functions, `self.` and type-qualified methods, documented built-ins, shadowing, ambiguity, unknown and non-call positions, folding ranges, selection ranges, the editor fixture corpus, synthetic theme scope distinctions, text hygiene, and 35 extension unit tests using a strict VS Code API double for provider registration, settings readers, editor providers and lifecycle. The five scope-aware completion tests live in `test/languageServiceScopes.test.js`, while the original `test/languageService.test.js` suite is preserved unmodified.

The 0.10.0 unit suite has **305 passing tests across 27 test files**. All **234** tests from 0.9.5 remain and pass unmodified (including all earlier v0.9.0, v0.8.0 and v0.7.0 tests); none were weakened or skipped. The 71 added tests are 59 tests across 10 new test files (`structure` 9, `semanticTokens` 7, `formatter` 11, `signatureHelp` 5, `foldingRanges` 5, `selectionRanges` 4, `editorFixtures` 5, `themeScopes` 6, `textHygiene` 2 and `languageServiceScopes` 5) plus 12 additions to existing files (`extension.test.js` 25 to 35, `manifest.test.js` 7 to 8 and `scopes.test.js` 24 to 25). `test/offline.test.js` audits every runtime file including `src/diagnosticDeclarations.js`, `src/quickFixes.js`, `src/structure.js`, `src/semanticTokens.js`, `src/formatter.js`, `src/signatureHelp.js`, `src/foldingRanges.js`, `src/selectionRanges.js` and the runtime boundary; the editor and earlier benchmark scripts are development-only and excluded from the VSIX. All four differential snapshots (`v0.5.0`, `v0.7.0`, `v0.8.0` and `v0.9.0`) remain unchanged and checked.

The 0.9.0 precision, quick-fix and performance tests remain: `NRQ1018` block-comment boundaries and CRLF ranges, precision fixes for function types/member names/visibility-prefixed impl generics, every quick-fix relationship and its exact resulting text, overlapping diagnostics, adjacent edits, nested scopes, multiline declarations, comments/strings, line-start/CRLF offset mapping, convergence, large diagnostic-heavy documents, range and live-setting filtering in the adapter, cached token-fact/visibility-context reuse, the fixture corpus, the v0.9.0 differential snapshot, and the expanded Extension Host checks.

### Benchmark methodology

Measurements were taken on Windows 10.0.26300 x64 (12 logical CPUs, 12th Gen Intel Core i5-1235U, 16 GB RAM) with Node v24.22.1 (V8 13.6.233.17-node.58) and npm 11.19.1. For the 0.9.0 comparison, `scripts/diagnostics-benchmark.js` and `scripts/cache-benchmark.js` were run sequentially on the working tree and on a clean checkout of annotated tag `v0.8.0` (`4ed89ff`) on the same machine in one session. Each diagnostics number is an average over iterations after two warm-up runs; cache-benchmark numbers are medians of three rounds. The machine was shared, so single-run values are indicative rather than portable guarantees. No fastest run was selected. Generated workloads are small (181 lines), medium (3,601 lines), large (18,001 lines), deep (`((((...))))`, 4 lines), malformed (201 lines), declaration-heavy (1,002 lines) and new-rules (785 lines, 725 diagnostics), plus v0.9.0 adversarial cases: generics (842 lines), visibility (4,252 lines), malformed (1,122 lines, 1,441 diagnostics) and quick-fix (722 lines, 641 diagnostics / 640 fixes). Parse includes tokenization; index includes parsing. Diagnostic passes run on one prebuilt index.

For the 0.9.5 comparison, `scripts/performance-benchmark.js`, `scripts/diagnostics-benchmark.js`, `scripts/cache-benchmark.js`, `scripts/navigation-benchmark.js`, `scripts/benchmark.js` and the new `scripts/stabilization-benchmark.js` (run with `node --expose-gc`) were executed sequentially on the working tree and on a clean detached worktree of tag `v0.9.0` (`00d3309`) in one session. Cache and stabilization were repeated to distinguish noise; a dedicated seven-sample probe of the 1,801-line cache workload measured full analysis at 2.58 ms (v0.9.0) versus 2.61 ms (v0.9.5). The stabilization script measures first-use/cold analysis separately from cached requests, uses fresh Node child processes for activation, versioned fake documents for edits, and forced GC (`global.gc`) before/after open-close and edit batches for retained-heap deltas. Timings are single-machine indications, not release guarantees.

For the 0.10.0 comparison, `scripts/editor-benchmark.js` (`npm run bench:editor`, run with `node --expose-gc`) was run sequentially on the working tree and on a clean detached worktree of annotated tag `v0.9.5` in one session, using `NIRQOBA_BENCH_ROOT` for the baseline source root and writing JSON with `NIRQOBA_BENCH_JSON_PATH`. Both runs used Node v24.22.1 on win32 x64, `NIRQOBA_BENCH_ROUNDS` at its default of 5, and report medians of 5 round averages unless noted. The synthetic workloads are small (8 units, 178 lines, 3,946 bytes) and large (300 units, 6,310 lines, 144,116 bytes). Shared metrics run on both versions: `collectSymbols` parse, index build, cached completion, definition, references and hover. The v0.10.0 editor metrics run on a fresh prebuilt index with cold index build, first request and repeated request separated, plus signature help at four typing positions, folding, selection at four positions, and formatting of a stripped-indent copy of each workload. Repeated warm batches use 5 consecutive batches on the small document after 5 warm-ups: semantic tokens 100 iterations per batch, format 20, signature 100, folding 100 and selection 100; the combined number is the sum of per-request medians. Rapid edits apply 30 versioned edits (3 warm-up edits excluded) to the large document, measuring shared analysis plus default diagnostics (`getDocumentAnalysis` and `getDocumentDiagnostics`) for both versions and analysis plus semantic encoding, folding, signature help and selection for v0.10.0. Config changes request 6 non-default diagnostic option sets on one stable large cached document twice (uncached then cached) over 5 rounds and check index identity; `semanticRefreshMs` is the first semantic token request on a diagnostics-warmed large index in round 0, simulating re-enabling the setting. Lifecycle invalidates and reanalyzes a small document 20 times, then opens 120 ephemeral small documents (computing semantic tokens and folding ranges for each), checks cache presence while open and after close, and with `--expose-gc` records `heapUsed` after forced GC before open, while open and after close. No fastest run was selected; the machine was shared, so values are indicative and not portable guarantees.

### Stabilization: v0.9.0 versus v0.9.5

| Workload / metric | v0.9.0 | v0.9.5 | Notes |
| --- | ---: | ---: | --- |
| Large 18,001-line prebuilt default diagnostics | 2.346 ms | 2.459 ms | Shared-machine noise; cached scans unchanged |
| Large structural diagnostics | 1.25 ms | 1.37 ms | Noise |
| Large symbol/declaration diagnostics | 0.83 ms | 0.17 ms | Binary-search declaration end |
| Large full analysis | 33.25 ms | 33.83 ms | Index dominates |
| Large index construction | 26.87 ms | 27.90 ms | Noise; iterative traversal |
| Large config refresh (per uncached option set) | 1.019 ms | 1.152 ms | Index reused; still ~1 ms |
| Large cached provider sequence (median of 3 rounds) | 18.60 ms | 17.61 ms | Median across three repeated runs; full table below |
| Deep 5,000 nested structs: parse / index / analyze | 155.41 ms / `RangeError` / `RangeError` | 8.99 ms / 24.89 ms / 22.53 ms | v0.9.0 index and analyze overflow the stack |
| Deep 12,000 nested structs: parse / index / analyze | `RangeError` / `RangeError` / `RangeError` | 15.46 ms / 37.76 ms / 61.83 ms | First-run stabilization values |
| 20,018-token mismatched delimiters: analyze | 10.09 ms | 7.51 ms | Linear recovery, no cross-type pairing |
| 10,000 stray closers (30,003 tokens): analyze | 18.83 ms | 22.09 ms | Repeated runs 22.24-22.88 vs 19.14-21.20 ms; linear scan, noise-range difference |
| 1,801-line document: cold analysis+diagnostics | 12.53 ms | 9.02 ms | First-use analysis |
| 1,801-line document: per-edit refresh (30 versions) | 3.99 ms | 4.26 ms | Full rebuild per edit; cached lookup 0.0013 ms |
| 400 open/close documents: retained heap delta | 2 KB-228 KB | 21 KB-51 KB | GC noise, no document cache retention across runs |
| 80 edits of one document: retained heap delta | +156-181 KB | -238 KB to +227 KB | GC noise, bounded single-state cache |
| Cold activation, fresh Node process (median of 5) | 1.64 ms | 2.07 ms | Minimal VS Code API double; within small absolute range |

The stabilization benchmark preserves the failing baseline behavior explicitly: v0.9.0's `parseDocument` recursed through symbol sorting for 12,000 nested declarations and its index record/taint walks overflowed at 5,000, whereas v0.9.5 uses iterative walks, matched-brace member skipping and a lazy heap for scope segments. The four long-malformed cases remain linear in token count. Repeated open/close and edit batches show no unbounded cache retention after GC; heap deltas are dominated by GC/JIT noise at this scale. No regression was judged actionable after repeat runs; the only repeatable improvement is binary-search declaration-end lookup in symbol/visibility diagnostics, and the only correctness-critical change is elimination of stack overflows and cross-type bracket pairing.

### Editor experience: v0.9.5 versus v0.10.0

Shared operations, edit/config refresh and lifecycle, with v0.9.5 and v0.10.0 measured in the same session:

| Metric | v0.9.5 | v0.10.0 |
| --- | ---: | ---: |
| Parse small / large (`collectSymbols`) | 0.09 / 4.08 ms | 0.13 / 4.76 ms |
| Index build small / large | 0.23 / 8.59 ms | 0.32 / 8.25 ms |
| Cached completion small / large (68 entries captured) | 0.01 / 0.14 ms | 0.01 / 0.19 ms |
| Definition / references / hover on large index | 0.0003 / 0.0006 / 0.0003 ms | 0.0002 / 0.0006 / 0.0003 ms |
| Rapid edits, large, shared path median / average (30 edits) | 9.72 / 11.39 ms | 9.66 / 11.13 ms |
| Rapid edits, large, analysis plus editor providers median / average (30 edits) | not applicable | 20.24 / 22.20 ms |
| Uncached / cached diagnostic option sets on large index | 0.30 / 0.002 ms | 0.32 / 0.002 ms |
| Invalidate and reanalyze small document (median of 20 cycles) | 0.145 ms | 0.231 ms |
| Open/analyze/close 120 documents: cached while open / after close | 120 / 0 | 120 / 0 |
| Semantic tokens and folding ranges computed across the 120 open documents | 0 / 0 | 33,840 / 3,120 |
| Retained heap delta after forced GC across the 120 documents | +0.01 MB | +0.01 MB |

The shared path is effectively unchanged within run-to-run noise; the small-workload differences are sub-millisecond absolute values. The v0.10.0-only rapid-edit path adds semantic token encoding, folding, signature help and selection to the analysis and is not comparable to the shared column. Config refresh reuses the cached index in both versions (`indexReused` true). Switching semantic highlighting back on against the diagnostics-warmed large index returned the first token request in 9.80 ms, with the index and structure already cached. Absolute heap baselines are higher in v0.10.0 because the editor modules are loaded (before 37.73 MB, open 63.45 MB, after 37.74 MB in v0.9.5 versus before 78.34 MB, open 114.81 MB, after 78.35 MB in v0.10.0), while the retained delta after close is 10,416 bytes versus 8,656 bytes; the delta is the meaningful indicator at this scale.

The v0.10.0 editor providers on a fresh prebuilt index (0.9.5 has no comparable modules):

| Operation | Small (178 lines) | Large (6,310 lines) |
| --- | --- | --- |
| Semantic tokens: cold index / first request / repeated request | 0.17 / 0.20 / 0.01 ms, 282 tokens | 7.60 / 11.51 / 0.27 ms, 10,210 tokens |
| Signature help: cold index / first request / repeated request | 0.17 / 0.05 / 0.0018 ms, `arg 1` | warm 0.0004 ms |
| Signature help while typing: 4 positions / per request | 0.0013 ms per position, 0.0050 ms per request | not measured |
| Folding ranges: cold index / first request / repeated request | 0.24 / 0.14 / 0.001 ms, 26 ranges | 7.80 / 2.92 / 0.013 ms, 902 ranges |
| Selection ranges: cold index / first request / repeated request (4 positions) | 0.16 / 0.055 / 0.055 ms; 0.014 ms per position; chain length 6 | warm 2.01 ms per request; 0.503 ms per position |
| Format document (stripped-indent copy) | 0.16 ms, changed | 5.37 ms, changed |
| Format range (12 lines) | not measured | 4.13 ms |
| On-type format (nested closing brace) | 0.112 ms, 1 edit | not measured |

First requests include computing and caching the result on the index; repeated requests read the cache and re-encode or re-map it. Selection ranges are the exception and are recomputed on every request, which explains the larger warm cost per position on the large file. Formatting tokenizes the whole document on each call; range formatting analyzes the whole large document but edits only the selected 12 lines. The semantic first-request cost on the large file is dominated by index construction (7.60 ms of 11.51 ms); repeated semantic requests take 0.27 ms.

Repeated warm batches on the small prebuilt document (per-request medians across 5 consecutive batches after 5 warm-ups; the first and last batch values are shown for drift):

| Provider | Batch size | First batch | Last batch | Median per request |
| --- | ---: | ---: | ---: | ---: |
| Semantic tokens (compute plus encode) | 100 | 0.010 ms | 0.006 ms | 0.0059 ms |
| Format document | 20 | 0.141 ms | 0.137 ms | 0.1370 ms |
| Signature help | 100 | 0.0013 ms | 0.0011 ms | 0.0011 ms |
| Folding ranges | 100 | 0.0009 ms | 0.0009 ms | 0.0007 ms |
| Selection ranges | 100 | 0.032 ms | 0.012 ms | 0.0133 ms |
| Combined per-request hot path (sum of medians) | | | | 0.1579 ms |

The first selection batch is slower before the chain settles; semantic, signature and folding requests do not drift across batches on an unchanged index.

### Diagnostics: v0.8.0 versus v0.9.0

| Case | Lines | Index v0.8.0 | Index v0.9.0 | Struct v0.8.0 | Struct v0.9.0 | Symbol v0.8.0 | Symbol v0.9.0 | Full v0.8.0 | Full v0.9.0 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Small | 181 | 0.29 ms | 0.31 ms | 0.15 ms | 0.07 ms | 0.09 ms | 0.01 ms | 0.28 ms | 0.31 ms |
| Medium | 3,601 | 4.57 ms | 4.62 ms | 0.96 ms | 0.22 ms | 0.56 ms | 0.07 ms | 5.73 ms | 5.78 ms |
| Large | 18,001 | 30.42 ms | 27.52 ms | 7.19 ms | 1.11 ms | 4.07 ms | 0.16 ms | 38.94 ms | 33.87 ms |
| Deep | 4 | 0.21 ms | 0.15 ms | 0.09 ms | 0.02 ms | 0.06 ms | 0.00 ms | 0.22 ms | 0.26 ms |
| Malformed | 201 | 0.69 ms | 0.60 ms | 0.15 ms | 0.07 ms | 0.13 ms | 0.05 ms | 1.11 ms | 0.77 ms |
| Declarations | 1,002 | 4.68 ms | 4.50 ms | 0.76 ms | 0.34 ms | 0.57 ms | 0.18 ms | 6.03 ms | 5.35 ms |
| New-rules | 785 | 3.85 ms | 3.18 ms | 2.38 ms | 0.41 ms | 0.98 ms | 0.23 ms | 4.49 ms | 4.51 ms |

On the large file, structural checks fell from 7.19 ms to 1.11 ms, symbol/declaration checks from 4.07 ms to 0.16 ms and full analysis from 38.94 ms to 33.87 ms. Small/deep/new-rules full-pass differences move within run-to-run noise; index construction does not run diagnostics and its large-file difference reflects shared-machine variance as well as cached token facts. The default **prebuilt-index** diagnostics pass, where the cached-scan optimization is concentrated, fell from 11.669 ms to 2.269 ms on the large file (about 81% faster), from 1.185 ms to 0.434 ms on medium, from 0.206 ms to 0.100 ms on malformed and from 1.379 ms to 1.068 ms on new-rules.

### Adversarial cases and quick-fix construction (v0.9.0)

| Case | Lines | Tokens | Diags | Index | Struct | Symbol | Full |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| adv-generics | 842 | 10,203 | 0 | 4.11 ms | 0.67 ms | 0.06 ms | 4.40 ms |
| adv-visibility | 4,252 | 22,253 | 0 | 7.70 ms | 0.23 ms | 0.19 ms | 10.07 ms |
| adv-malformed | 1,122 | 8,804 | 1,441 | 18.73 ms | 0.97 ms | 3.38 ms | 21.58 ms |
| adv-quickfix | 722 | 7,763 | 641 | 1.88 ms | 0.36 ms | 0.03 ms | 2.96 ms |

Quick-fix construction on a prebuilt index: `new-rules` (725 diagnostics / 300 fixes) 0.455 ms; `adv-malformed` (1,441 / 480) 0.449 ms; `adv-quickfix` (641 / 640) 0.546 ms; `malformed` (81 / 0) 0.044 ms. Any zero-diagnostic file returns in 0.000 ms without scanning line starts. Replacing per-diagnostic text rescans with line-start binary search reduced diagnostic-heavy quick-fix construction from tens of milliseconds to under 1 ms.

### Diagnostics: v0.7.0 versus v0.8.0 (historical)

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

### Category breakdown on a prebuilt index (v0.9.0)

| Case | Diags | Duplicates | Impls | Aliases | Declaration rules | Self | Structural | Symbol |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Small | 0 | 0.003 ms | 0.000 ms | 0.000 ms | 0.010 ms | 0.000 ms | 0.07 ms | 0.01 ms |
| Medium | 0 | 0.051 ms | 0.000 ms | 0.001 ms | 0.013 ms | 0.000 ms | 0.22 ms | 0.07 ms |
| Large | 0 | 0.069 ms | 0.000 ms | 0.007 ms | 0.093 ms | 0.000 ms | 1.11 ms | 0.16 ms |
| Deep | 0 | 0.000 ms | 0.000 ms | 0.000 ms | 0.000 ms | 0.000 ms | 0.02 ms | 0.00 ms |
| Malformed | 81 | 0.002 ms | 0.002 ms | 0.000 ms | 0.005 ms | 0.000 ms | 0.07 ms | 0.05 ms |
| Declarations | 0 | 0.025 ms | 0.008 ms | 0.006 ms | 0.061 ms | 0.000 ms | 0.34 ms | 0.18 ms |
| New-rules | 725 | 0.028 ms | 0.000 ms | 0.002 ms | 0.270 ms | 0.000 ms | 0.41 ms | 0.23 ms |

Compared with the v0.8.0 run (large structural 7.19 ms, declaration rules 3.401 ms, symbol total 4.07 ms), indexed occurrence lists and cached visibility contexts remove repeated token scans across every pass. The `symbols` column here is the symbol/declaration group (duplicates through declaration rules) reported by the benchmark script.

### Option filtering on a prebuilt index (v0.9.0)

| Case | Default | No information | Structural off | Declaration off | Reference off | Disabled |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Small | 0.018 ms | 0.026 ms | 0.008 ms | 0.016 ms | 0.020 ms | 0.0008 ms |
| Medium | 0.434 ms | 0.195 ms | 0.028 ms | 0.223 ms | 0.197 ms | 0.0002 ms |
| Large | 2.269 ms | 1.522 ms | 0.173 ms | 1.200 ms | 1.678 ms | 0.0003 ms |
| Deep | 0.018 ms | 0.018 ms | 0.001 ms | 0.017 ms | 0.018 ms | 0.0002 ms |
| Malformed | 0.100 ms | 0.058 ms | 0.023 ms | 0.110 ms | 0.063 ms | 0.0002 ms |
| Declarations | 0.367 ms | 0.439 ms | 0.109 ms | 0.250 ms | 0.387 ms | 0.0002 ms |
| New-rules | 1.068 ms | 0.803 ms | 0.365 ms | 0.502 ms | 0.545 ms | 0.0002 ms |

Disabled returns in under a microsecond because it exits before any pass. Category toggles skip the corresponding pass group; `showInformation: false` removes only the informational result. The v0.8.0 prebuilt default on the large file was 11.669 ms, so cached scanning cuts that path by about 81%.

### Config-change refresh

`scripts/diagnostics-benchmark.js` opens a fresh fake document per sweep, builds its state once, then requests diagnostics for all 31 non-default option combinations on the same document and verifies the state object and index are reused.

| Case | Option sets | Refresh v0.8.0 | Refresh v0.9.0 | Cold open v0.9.0 |
| --- | ---: | ---: | ---: | ---: |
| Medium | 31 | 0.339 ms | 0.059 ms | 4.75 ms |
| Large | 31 | 4.528 ms | 0.844 ms | 30.79 ms |
| Malformed | 31 | 0.058 ms | 0.016 ms | 0.64 ms |
| Declarations | 31 | 0.406 ms | 0.095 ms | 5.14 ms |
| New-rules | 31 | 0.348 ms | 0.139 ms | 3.43 ms |

A real setting change usually moves between two cached keys, so the common path is a `Map` lookup; the sweep measures the worst case of an option set never seen before on that document version. Re-parsing or re-indexing would multiply the cost by roughly ten on the large file. Refresh cost fell by 76-83% across cases because uncached option sweeps now reuse cached token facts and visibility contexts.

### Cached provider sequence

`scripts/cache-benchmark.js` measures a provider sequence with medians of 3 rounds on medium (1,801 lines) and large (9,001 lines) generated documents. The uncached sequence runs one diagnostics pass, five definition calls that rebuild the index each time, and text-based completion. The cached sequence runs one diagnostics pass on a fresh fake document, then five definition calls and completion through `src/documentState.js`. Cached steady runs the five cached definitions and indexed completion on an already-cached document.

| Metric | Medium v0.8.0 | Medium v0.9.0 | Large v0.8.0 | Large v0.9.0 |
| --- | ---: | ---: | ---: | ---: |
| Diagnostics | 4.00 ms | 2.75 ms | 16.71 ms | 16.37 ms |
| Uncached navigation (5x) | 10.62 ms | 10.14 ms | 65.34 ms | 59.51 ms |
| Text completion | 0.77 ms | 0.69 ms | 3.94 ms | 6.05 ms |
| Indexed navigation (5x) | 0.000 ms | 0.000 ms | 0.001 ms | 0.001 ms |
| Indexed completion | 0.03 ms | 0.02 ms | 0.09 ms | 0.10 ms |
| Uncached sequence | 16.40 ms | 12.99 ms | 81.64 ms | 81.51 ms |
| Cached sequence | 2.55 ms | 2.79 ms | 19.77 ms | 13.62 ms |
| Cached steady | 0.052 ms | 0.029 ms | 0.145 ms | 0.169 ms |

Indexed navigation, indexed completion and cached-steady timings are effectively unchanged (differences are within noise). Medium diagnostics fell from 4.00 ms to 2.75 ms and the large cached sequence fell from 19.77 ms to 13.62 ms (~31% faster). The cache still replaces five index rebuilds with one build per document version and holds one complete index plus up to 32 diagnostic result lists per open document, bounded by open documents and released on close; it does not reduce memory for a single large open file.

### Earlier optimization baseline (0.6.0)

The v0.6.0 paired optimization (v0.5.0 baseline versus v0.6.0 on paired five-round medians) reduced large index construction from 260.97 ms to 30.19 ms and large full analysis from 248.49 ms to 37.55 ms, with medium full analysis falling from 11.82 ms to 5.04 ms. Those gains came from the tokenizer, bracket matching, single-tokenization parsing and precomputed symbol lookups, which 0.9.0 still uses. The 0.8.0 diagnostics regression was recovered in 0.9.0 by caching shared token facts and visibility contexts and by resolving quick-fix ranges with line-start binary search.

### Differential correctness

`scripts/differential.js --write` originally recorded exact outputs into snapshots; `test/snapshots/v0.5.0-differential.json` is kept as a historical record. `test/snapshots/v0.7.0-differential.json` remains unchanged and is still checked against all fixtures plus synthetic navigation, scopes, duplicates, malformed input, generics, CRLF and large cases, comparing exact token streams, parsed symbols, full index records, definition/reference/rename results, diagnostics, completion entries and hover content. `test/snapshots/v0.8.0-differential.json` remains unchanged and is checked with `--check-v080`. Its two synthetic inputs (`structural_rules` and `declaration_rules`) exercise all 19 codes added in 0.8.0 at exact ranges and severities. `v0.9.0` adds `test/snapshots/v0.9.0-differential.json` (148,729 bytes), written with `node scripts/differential.js --write-v090 test/snapshots/v0.9.0-differential.json` and checked with `--check-v090` or the third test in `test/differential.test.js`. Its ten synthetic cases (`precision_brackets`, `precision_declarations`, `precision_member_access`, `comments`, `unterminated_comment`, `visibility_fixes`, `parameter_fixes`, `register_ownership_fixes`, `traits` and `nested_scopes`) lock exact diagnostic codes, severities, messages, ranges and related information, plus parsed symbols and index output where applicable. Any future behavior change must update the snapshots deliberately rather than weakening the comparison.

### Correctness fixes in 0.7.0 (retained)

- Parser member scanning stays aligned after a nested brace inside a method body, so methods following a nested block or closure still receive correct member ranges and parents.
- Symbol indexing no longer crashes or shadows an outer type when `sizeof(T)` names a local declaration inside a function; `sizeof` type arguments resolve through the same type-position path as other casts and generic arguments.

## Known limits

- Document-scoped only: no cross-file or workspace index, import resolution or compiler symbol table. Completion, hover, definition, references, rename, semantic tokens, signature help, folding and selection work inside one open document. Import-alias member calls are left to TextMate rather than classified semantically.
- Syntax only: no type checking, overload resolution, borrow/lifetime validation, receiver/type inference or expression evaluation. A local variable receiver such as `item.current(` gets no completion or signature. Fields resolve through `self.` or a resolved struct-literal type.
- Modules and inherent `impl Box {` blocks are not renameable, and inherent impl blocks are not indexed as impl scopes: their members are not resolved through `self.` and duplicate inherent methods are not signature-resolved. For a trait-style `impl`, members resolve through the indexed impl target where the index records it. Interface and target type names inside an impl header do resolve.
- Duplicate declarations in one scope are ambiguous and produce no navigation, rename or signature result.
- `self.` members, local type suggestions and local-type receiver members come from the current document only. Standard-library member lists contain only APIs verified from the bundled language reference. A receiver that is neither a bundled nor a local type yields no members.
- Completion is scope-aware but not type-aware. Local bindings come from lexical `let`/`var`/`const` scopes; a bundled label wins a duplicate-label collision; ordinary local-variable receivers get no member menu.
- Signature help is structural and conservative: one signature with no overload sets, exact declared parameter labels, and no invented types or documentation. Unresolved, shadowed, duplicate or ambiguous callees, local-variable receivers and undocumented built-ins (including `input`) return no signature.
- Semantic tokens are derived from parser records, scope-resolved locals, parameters, generics and bundled verified data; anything the parser cannot establish is left to TextMate. Keyword and modifier keyword tokens are intentionally not semantic token types. A theme that maps all token types and modifiers to one colour cannot show the distinctions.
- The formatter is line-based and conservative: indentation and inter-token spacing only. It does not wrap, split or join lines, change strings, character literals or comments, add or remove commas or semicolons, guess semicolon placement, or rewrite malformed syntax. Documents with unterminated literals/comments or unbalanced delimiters are returned untouched by document, range and on-type entry points. Range formatting still tokenizes and depth-analyses the whole document and only isolates the edits. On-type formatting reacts only to `}` and newline, not `;`.
- Folding: an unclosed block comment that spans lines still folds to its consumed end, and malformed braces follow the parser's recovery. Selection ranges are recomputed per request (about 0.5 ms per position on the 6,310-line benchmark document); semantic tokens and folding ranges are cached on the index.
- Highlighting depends on the active theme: the extension ships no hardcoded palette overrides, so an external theme decides whether the keyword groups are distinguishable. The `.nrqba` file icon is a manifest language icon and is shown only when the active file icon theme respects language icons; its explorer display was not visually verified in this environment.
- Unusual whitespace or non-documented syntax may produce an incomplete outline, an unresolved reference or no diagnostic.
- Diagnostics are local and syntactic only: the 30 rules cover structural, declaration and self placement checks. Type, ownership-move, borrow validity, overload, conformance, control-flow and other compiler diagnostics are not reproduced, and extension `NRQxxxx` codes are independent of compiler numbering.
- Diagnostic settings are five boolean toggles; individual rules, severities and messages are not configurable. Editor settings are semantic highlighting on/off, indentation width and tabs versus spaces; formatting is not configurable beyond those two indentation options.
- Quick fixes exist only for the seven documented diagnostic/fix relationships (`NRQ1007`, `NRQ1008`, `NRQ1009`, `NRQ1012`, `NRQ1014`, `NRQ1017` and `NRQ2014`); unsupported diagnostics show no code action and ambiguous cases are skipped rather than guessed.
- Missing-semicolon checks and `register` binding restrictions (`&` and capture by escaping closures) are not implemented because the offline parser has no reliable statement/binding model for them. No diagnostic or auto-fix is guessed for these.
- Unknown identifiers, imported symbols and arbitrary receiver members are intentionally not reported as unresolved.
- Performance limits remain: analysis is synchronous and single-threaded, tokenization and parsing rewrite the whole document, and an edit invalidates the document cache so the next operation re-indexes the full document. There is no incremental parsing. Selection ranges and formatting recompute per request; semantic tokens and folding ranges are cached on the index; structure is built lazily once per index.
- Large-document editor costs in the 0.10.0 run are dominated by index construction (7.60 ms of the 11.51 ms first semantic request, 7.80 ms of the 2.92 ms first folding request on the 6,310-line file), with selection at 0.503 ms per position and whole-document formatting at 5.37 ms. Setting changes reuse the index and cost one diagnostic pass per uncached option combination. The earlier 0.9.0 run recorded 27.52 ms of the 33.87 ms large full diagnostic pass in index construction.
- Timings are local shared-machine measurements and vary under background load; they are not portable performance guarantees.
