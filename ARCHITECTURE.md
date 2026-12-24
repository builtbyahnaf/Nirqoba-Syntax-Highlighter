# Local Intelligence Architecture

This document describes the offline language services in version 0.7.0. Everything runs inside the VS Code extension host. There is no language server, compiler call, network request, background worker or runtime dependency.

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
   +--> src/diagnosticStructural.js: delimiter, literal, declaration-name and generic checks
   |
   +--> src/diagnosticSymbols.js: duplicates, impl headers, type aliases and self
   |
   +--> src/diagnostics.js: diagnoseIndex over one index, deduplication and sorting
   |
   +--> src/languageService.js: symbols, completion contexts, hover lookup
   |
   v
src/documentState.js: versioned WeakMap cache of one index and diagnostics per document
   |
   v
src/extension.js: cached providers, one diagnostic collection and lifecycle invalidation
```

Diagnostic modules:

| Module | Responsibility |
| --- | --- |
| `src/diagnosticCatalog.js` | Stable code, severity, category and description catalog. |
| `src/diagnosticShared.js` | Shared sets, delimiter maps, token-range conversion and diagnostic construction. |
| `src/diagnosticStructural.js` | Delimiter, literal, declaration-name and generic passes. |
| `src/diagnosticSymbols.js` | Duplicate, impl, type-alias and self passes. |
| `src/diagnostics.js` | Public `analyze`, `diagnoseIndex` over an existing index, deduplication, sorting and re-exports. |

`src/languageData.js` owns the bundled keyword, type, built-in, module and member API tables plus hover metadata. It has no VS Code imports. In 0.7.0 it exposes 151 completion entries (62 keywords, 60 types, 29 built-ins), 27 standard modules and 126 qualified member APIs across 20 receiver tables (`memory`, `list`, `text`, `string`, `result`, `channel`, `task`, `math`, `fs`, `file`, `env`, `time`, `drop`, `math3d`, `text_map`, `random`, `Rng`, `terminal`, `Terminal`, `KeyEvent`). Types `Vec3`, `Vec4`, `Mat4`, `Rng`, `Terminal` and `KeyEvent` were added from the language reference; entries are hand-curated from verified documentation and never generated or invented.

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
analyze(text, { documentId })
```

One call builds one symbol index with `buildSymbolIndex(text, { documentId })` and reuses that index's tokens, code tokens, records and scopes. It does not re-tokenize or re-parse for individual passes. Results are deduplicated by code, range and message, then sorted by source position and code.

`diagnoseIndex(index)` runs the diagnostic passes over an existing index; `analyze` builds one index and delegates to it. Diagnostic passes reuse `duplicateGroups`, use one `scopeAt` lookup for `self`, reuse `isAngleCloseRun` for angle-bracket runs, and avoid temporary slices and regex helper calls in hot paths. Codes, severities, ranges, related information, pass order and detection rules are unchanged from 0.5.0.

A diagnostic contains `code`, `severity`, `category`, `message`, exact `range` and optional `relatedInformation` entries with exact ranges. Codes are stable:

| Family | Codes | Purpose |
| --- | --- | --- |
| Structural | `NRQ1001`-`NRQ1006` | unclosed, unexpected and mismatched delimiters; unterminated literals; missing declaration names; unclosed generic lists |
| Declaration and scope | `NRQ2001`-`NRQ2003` | same-scope duplicate declarations; malformed `impl` headers; type alias missing `=` |
| Reference | `NRQ3001` | `self` outside a method |

The pass order is deliberate:

1. **Delimiter pass.** A stack matches `()`, `[]` and `{}` over code tokens only, so comments and literal contents are ignored. A mismatch recovers to the matching opener when one exists, discards the damaged fragment and suppresses a residual unclosed outer delimiter from that damage. At the end, only the deepest remaining opener is reported; other remaining openers become related information.
2. **Literal pass.** String and character tokens are checked for a closing quote. An odd run of backslashes before the final quote leaves the literal unterminated.
3. **Declaration-name pass.** A declaration keyword that is not followed by an identifier is reported. A declaration with a missing name suppresses its unclosed body symptom.
4. **Generic pass.** A `<` immediately after a declaration name is scanned with balanced `>>`/`>>>` handling. If a body or terminator arrives before the matching `>`, the generic list is reported; an unfinished list at end of file is not. A malformed generic suppresses its downstream unclosed body.
5. **Duplicate pass.** Navigable records are grouped by parent identity and name. The later declaration is reported, with the first declaration as related information. Nested scopes and separate parents are respected.
6. **Impl pass.** With a body or terminator present, an `impl` header must have an interface identifier before `for` and a target identifier after it. Generic parameters before the interface are skipped.
7. **Type-alias pass.** A type declaration that reaches `;` without `=` is reported. An unfinished alias at end of file is not.
8. **Self pass.** `self` is accepted only when a callable scope is inside a class, struct, interface or `impl`. One report is produced per affected scope.

There is no undefined-name pass. Imports, external names, unknown calls, arbitrary receivers and ambiguous local references are deliberately left alone because the local model cannot prove them wrong. Type checking, overload resolution, ownership and borrow checking are outside the extension.

The VS Code adapter creates one `createDiagnosticCollection('nirqoba')`, analyses open, changed and saved Nirqoba documents, and deletes a document's diagnostics when it closes. Existing open documents are analysed once at activation.

### Per-document analysis cache

`src/documentState.js` owns a module-level `WeakMap` keyed by the VS Code document object. Each entry stores the document version, text, built symbol index and optional diagnostics. `getDocumentAnalysis(document)` validates the entry by numeric `document.version`; for unversioned documents it compares `getText()` with the cached text. A mismatch rebuilds the entry. `getDocumentDiagnostics(document)` calls `diagnoseIndex` on the cached index, so structural and symbol diagnostics share the same analysis as navigation.

Lifecycle rules are explicit:

- `onDidChangeTextDocument` invalidates the document state before refreshing diagnostics, so stale navigation, references, rename edits or diagnostics cannot be served for the new version.
- `onDidSaveTextDocument` reuses the valid cached state and republishes diagnostics; no reanalysis is needed for an unchanged version.
- `onDidCloseTextDocument` invalidates the entry and deletes the document's diagnostics collection entry.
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

The parser itself only keeps the outline useful while the user types; it does not report errors. The diagnostic engine applies the conservative checks above and does not treat every unfinished construct as malformed.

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

The snippet set grew from 26 to 38 prefixes: `closurefn`, `closure`, `genericfn`, `comptime`, `register`, `ownedptr`, `borrowptr`, `reprc`, `channel`, `propagate`, `try` and `impldrop`. All snippet bodies are checked for balanced delimiters and valid tokenization, and expansion through the real editor snippet engine is covered by the Extension Host suite. `trait` remains reserved and is not offered.

## Fixtures, test discovery and Extension Host

`test/fixtures/` now holds 25 `.nrqba` programs: the original 7 base fixtures, 8 expanded valid fixtures (`closures`, `comments_literals`, `generics`, `large_generated` at 1,627 lines, `nested_declarations`, `ownership_managed`, `realistic_app`, `stdlib_usage`) and 10 malformed fixtures, one per diagnostic code. `test/fixtures.test.js` verifies zero diagnostics and clean indexing on valid fixtures, expected diagnostic codes on malformed fixtures, and targeted TextMate scopes for contexts including comments, literals, ownership, generics and standard-library calls.

`scripts/run-unit-tests.js` discovers every `test/*.test.js` file automatically (excluding Extension Host integration files) and runs them with `node --test`, propagating a nonzero exit code on failures. `npm test` and `npm run test:unit` both use this runner; standalone benchmark scripts remain separate.

The real VS Code suite lives in `test/extensionHost/`: `runTest.js` starts `@vscode/test-electron` against an installed VS Code when `VSCODE_EXECUTABLE_PATH` is set (otherwise a downloaded stable build) with a temporary workspace, and `suite/index.js` runs nine sequential tests: activation/language registration, completion, hover, definition/references/rename, document symbols, snippet insertion through `editor.action.insertSnippet`, diagnostics open/edit/close lifecycle, non-Nirqoba isolation and cache reuse/refresh/close cleanup. Documents are created as untitled in-memory editors so close events are deterministic; no compiler or network service is involved. `.github/workflows/ci.yml` runs this suite under `xvfb` on Linux.

## Testing and performance

The suite covers tokenizer offsets, masking, hierarchy, exact ranges, multiline declarations, generics, nested declarations, comments and strings, malformed input, deep nesting, large files, completion contexts, `self.` and local-type completion, hover content, definition for every declaration family, references before and after declarations, shadowing, duplicates, qualified names, rename safety, diagnostic ranges, delimiter recovery, duplicate scopes, unresolved-reference quietness, diagnostic lifecycle, the expanded fixture corpus, grammar scopes for 0.7.0 constructs, snippets, release metadata and offline boundaries.

The 0.7.0 unit suite has **173 passing tests across 16 test files**. All 154 v0.6.0 tests remain, including the original v0.5.0 tests, and none were weakened or skipped. The 19 added tests cover the 0.7.0 grammar scopes and chained standard-library calls, standard-library data, new snippets, the expanded fixture corpus, parser member scanning after nested braces, `sizeof` type-argument resolution and release metadata/package/CI guards. `test/offline.test.js` also audits `src/documentState.js` and the new benchmark scripts. Performance-sensitive core code was unchanged in 0.7.0 apart from the two correctness fixes; the benchmark tables below remain the v0.6.0 measurements.

### Benchmark methodology

Measurements were taken on Windows 10.0.26300 x64 (12 logical CPUs, 12th Gen Intel Core i5-1235U, 16 GB RAM) with Node v24.22.1 (V8 13.6.233.17-node.58) and npm 11.19.1. The machine was shared and had background CPU load, so the comparison is paired: the same `scripts/performance-benchmark.js` runs on a clean v0.5.0 copy at commit `e6dab4e` and on the optimized tree. Each reported number is the median of 5 rounds; each round is an average over 5-20 iterations after two warm-up runs. The baseline was reproduced on this machine before using the numbers. No fastest run was selected.

Generated workloads are small (181 lines), medium (3,601 lines), large (18,001 lines), deeply nested (`((((...))))`, 4 lines), malformed (201 lines, 81 diagnostics), and declaration-heavy (1,002 lines). Parse includes tokenization; index includes parsing. Definition, references and rename use one prebuilt index. Structural and symbol diagnostics run on one prebuilt index; full analysis builds one index and runs both diagnostic families. Completion context is context detection only; completion entries also build the list. Hover is a bundled documentation lookup on a fixed line.

The original v0.5.0 release recorded index/full medians of 0.52/0.35 ms (small), 12.29/12.01 ms (medium), 272.36/319.29 ms (large), 0.51/0.59 ms (deep), 2.20/1.94 ms (malformed) and 29.05/28.23 ms (declarations). The clean paired reproduction below is the comparison baseline; later unpaired runs on the noisy machine varied by hundreds of milliseconds on the large case and were not used.

### Index and full diagnostics: paired medians

| Workload | Lines | Index v0.5.0 | Index v0.6.0 | Full v0.5.0 | Full v0.6.0 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Small | 181 | 0.34 ms | 0.16 ms | 0.37 ms | 0.27 ms |
| Medium | 3,601 | 11.36 ms | 4.79 ms | 11.82 ms | 5.04 ms |
| Large | 18,001 | 260.97 ms | 30.19 ms | 248.49 ms | 37.55 ms |
| Deep | 4 | 0.36 ms | 0.24 ms | 0.28 ms | 0.19 ms |
| Malformed | 201 | 1.45 ms | 0.54 ms | 1.57 ms | 0.87 ms |
| Declarations | 1,002 | 19.25 ms | 6.13 ms | 23.43 ms | 5.90 ms |

### Large document: paired stages

| Stage | v0.5.0 | v0.6.0 |
| --- | ---: | ---: |
| Tokenize | 10.32 ms | 5.56 ms |
| Parse (includes tokenize) | 18.74 ms | 11.76 ms |
| Symbol index | 260.97 ms | 30.19 ms |
| Definition lookup | 0.000 ms | 0.000 ms |
| References lookup | 0.036 ms | 0.017 ms |
| Rename validation | 6.375 ms | 0.792 ms |
| Structural diagnostics | 2.33 ms | 2.36 ms |
| Symbol diagnostics | 1.13 ms | 0.62 ms |
| Full diagnostics | 248.49 ms | 37.55 ms |
| Completion context | 0.000 ms | 0.000 ms |
| Completion entries | 20.47 ms | 12.40 ms |
| Hover lookup | 0.001 ms | 0.001 ms |

Structural diagnostics are effectively flat (2.33 ms to 2.36 ms, within noise); no structural-diagnostic speedup is claimed. Other improvements on the medium workload include tokenize 1.76 to 1.02 ms, parse 3.01 to 2.00 ms, rename validation 0.216 to 0.057 ms and completion entries 3.02 to 1.95 ms. Definition, hover and completion context are below 0.001 ms at these sizes and are reported as measured.

### Cached provider sequence

`scripts/cache-benchmark.js` measures a provider sequence with medians of 3 rounds on medium (1,801 lines) and large (9,001 lines) generated documents. The uncached sequence runs one diagnostics pass, five definition calls that rebuild the index each time, and text-based completion. The cached sequence runs one diagnostics pass on a fresh fake document, then five definition calls and completion through `src/documentState.js`. Cached steady runs the five cached definitions and indexed completion on an already-cached document. The v0.5.0 tree has no cached path, so only its uncached columns apply.

| Metric | Medium v0.5.0 | Medium v0.6.0 | Large v0.5.0 | Large v0.6.0 |
| --- | ---: | ---: | ---: | ---: |
| Diagnostics | 6.21 ms | 2.74 ms | 120.85 ms | 15.86 ms |
| Uncached navigation (5x) | 27.51 ms | 13.82 ms | 585.95 ms | 80.06 ms |
| Text completion | 1.75 ms | 0.80 ms | 11.46 ms | 7.52 ms |
| Indexed navigation (5x) | 0.007 ms | 0.000 ms | 0.029 ms | 0.001 ms |
| Indexed completion | 0.00 ms | 0.03 ms | 0.01 ms | 0.09 ms |
| Uncached sequence | 33.65 ms | 17.44 ms | 829.64 ms | 98.72 ms |
| Cached sequence | - | 2.56 ms | - | 15.88 ms |
| Cached steady | - | 0.049 ms | - | 0.279 ms |

Indexed navigation and indexed completion use an already-built index in both trees; they are not a cache-lifecycle comparison. The cached sequence includes one required diagnostics pass for a fresh document version; subsequent provider calls reuse that version's index. The cache benchmark is the measured justification for the per-document cache.

The older `scripts/diagnostics-benchmark.js` and `scripts/navigation-benchmark.js` remain runnable for continuity. Current diagnostics-benchmark readings include large index 32.21 ms and full 35.13 ms; current navigation-benchmark readings on its 3,201-line workload are parse 2.38 ms, index build 4.28 ms, definition lookup 0.001 ms, references lookup 0.004 ms, rename lookup 0.119 ms and definition with index build 4.86 ms. These are separate-fixture readings, not mixed into the paired tables above.

### Differential correctness

`scripts/differential.js --write` originally recorded exact v0.5.0 outputs from commit `e6dab4e` into `test/snapshots/v0.5.0-differential.json`; that file is kept as a historical record. Because 0.7.0 intentionally expands completion/hover data and fixes parser and index behavior, a new intentional baseline was recorded in `test/snapshots/v0.7.0-differential.json`, and both `scripts/differential.js` and `test/differential.test.js` now default to and check that snapshot. Coverage includes all fixtures plus synthetic navigation, scopes, duplicates, malformed input, generics, CRLF and large cases, comparing exact token streams, parsed symbols, full index records, definition/reference/rename results, diagnostics (codes, severities, ranges, messages and related information), completion entries and hover content. Any future behavior change must update the snapshot deliberately rather than weakening the comparison.

### Correctness fixes in 0.7.0

- Parser member scanning stays aligned after a nested brace inside a method body, so methods following a nested block or closure still receive correct member ranges and parents.
- Symbol indexing no longer crashes or shadows an outer type when `sizeof(T)` names a local declaration inside a function; `sizeof` type arguments resolve through the same type-position path as other casts and generic arguments.

## Known limits

- Document-scoped only: no cross-file or workspace index, import resolution or compiler symbol table.
- Syntax only: no type checking, overload resolution or expression evaluation.
- Arbitrary receiver types are not inferred. Fields resolve through `self.` or a resolved struct-literal type.
- Modules and impl blocks are not renameable. Interface and target type names inside an impl header do resolve.
- Duplicate declarations in one scope are ambiguous and produce no navigation or rename result.
- `self.` members and local type suggestions come from the current document only.
- Standard-library member lists contain only APIs verified from the bundled language reference.
- Unusual whitespace or non-documented syntax may produce an incomplete outline, an unresolved reference or no diagnostic.
- Diagnostics are structural and local only: no type checking, ownership checking, overload resolution, import resolution, receiver-member validation or compiler-equivalent analysis.
- Unknown identifiers, imported symbols and arbitrary receiver members are intentionally not reported as unresolved.
- Formatting remains outside this extension by design.
- Performance limits remain: analysis is still synchronous and single-threaded, tokenization and parsing rewrite the whole document, and an edit invalidates the document cache so the next operation re-indexes the full document. There is no incremental parsing.
- Large-document costs remain dominated by tokenization/parsing in index construction (30.19 ms of the 37.55 ms large full pass), completion entries still scan document text (12.40 ms), and structural diagnostics did not measurably improve. The cache holds one complete index and diagnostics per open document, bounded by open documents and released on close; it does not reduce memory for a single large open file.
- Timings are local shared-machine medians and vary under background load; they are not portable performance guarantees.
