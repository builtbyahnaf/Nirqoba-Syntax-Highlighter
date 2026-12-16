# Local Intelligence Architecture

This document describes the offline language services in version 0.6.0. Everything runs inside the VS Code extension host. There is no language server, compiler call, network request, background worker or runtime dependency.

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

`src/languageData.js` owns the bundled keyword, type, built-in, module and member API tables plus hover metadata. It has no VS Code imports.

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
| `all` | ordinary expression positions | all 137 static entries |

`self.` and type positions read declarations from the current document, using the provided cached index when available. `self.` finds the innermost enclosing container and lists that container's fields and methods. Type positions add local struct, class, interface, enum and type-alias names after the bundled types, with duplicate labels removed. Import positions add aliases or module names already imported by the document. Other member menus are receiver-filtered from the bundled API tables. Unknown receivers return no suggestions instead of keyword noise.

## Hover

`findDocumentationForLine(lineText, character)` first checks for a qualified receiver (`memory.allocate`) and resolves the member entry, then falls back to the bundled word table. Entries may contain a summary, signature, example and notes. The VS Code adapter renders them as Markdown with `nirqoba` code blocks.

## Testing and performance

The suite covers tokenizer offsets, masking, hierarchy, exact ranges, multiline declarations, generics, nested declarations, comments and strings, malformed input, deep nesting, large files, completion contexts, `self.` and local-type completion, hover content, definition for every declaration family, references before and after declarations, shadowing, duplicates, qualified names, rename safety, diagnostic ranges, delimiter recovery, duplicate scopes, unresolved-reference quietness, diagnostic lifecycle and offline boundaries.

The final suite has 135 passing tests. The v0.4.0 suite had 97; all 97 remain and none were weakened. The v0.3.0 suite had 75; all 75 also remain.

Benchmark input for parsing is the existing 3,002-line, 55,774-byte, 401-top-level-symbol source. Five local runs produced parse averages of 5.33, 5.19, 4.11, 4.20 and 3.59 ms, with a median of 4.20 ms. Version 0.3.0 recorded 3.25 ms in its earlier run. No parser speedup is claimed: the added index work is separate from parsing.

The navigation benchmark adds real call sites: 3,201 lines, 61,943 bytes, 801 records and 199 verified references. Five local runs gave medians of 4.50 ms for parsing, 10.46 ms for index construction, 0.002 ms for a definition lookup on a built index, 0.008 ms for a references lookup, 0.240 ms for rename validation and 10.10 ms for a full definition operation that builds one index. The first measured index implementation took 90.64 ms; reusing token offsets and scanning modifiers backwards reduced it to about 10 ms on the same input. There is no implicit cache: each extension operation builds one index.

The diagnostic benchmark uses reproducible generated fixtures for small, medium, large, deeply nested, malformed and declaration-heavy input. Five local runs produced these medians of the per-run averages, in milliseconds:

| Case | Lines | Bytes | Tokens | Records | Diagnostics | Tokenize | Parse | Index | Structural | Symbol | Full |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Small | 181 | 3,893 | 806 | 41 | 0 | 0.34 | 0.36 | 0.52 | 0.07 | 0.05 | 0.35 |
| Medium | 3,601 | 79,633 | 16,196 | 801 | 0 | 2.81 | 4.27 | 12.29 | 0.30 | 0.20 | 12.01 |
| Large | 18,001 | 400,433 | 80,996 | 4,001 | 0 | 9.68 | 19.27 | 272.36 | 4.13 | 2.52 | 319.29 |
| Deep | 4 | 1,251 | 1,213 | 2 | 0 | 1.77 | 0.79 | 0.51 | 0.05 | 0.01 | 0.59 |
| Malformed | 201 | 4,863 | 843 | 121 | 81 | 0.18 | 0.45 | 2.20 | 0.11 | 0.07 | 1.94 |
| Declarations | 1,002 | 43,044 | 10,803 | 1,601 | 0 | 1.47 | 3.87 | 29.05 | 0.59 | 0.59 | 28.23 |

Parse includes tokenization; index includes parsing. Structural and symbol diagnostics run against one prebuilt index. Full analysis builds one index and runs both diagnostic families, so the full column is not a simple addition of the adjacent columns. The medium diagnostic workload is larger than the v0.4 navigation workload, so the 12.01 ms full diagnostic median is not a speed comparison. No diagnostic speedup is claimed without an equivalent workload.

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
