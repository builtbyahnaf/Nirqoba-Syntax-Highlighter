# Local Intelligence Architecture

This document describes the offline language services in version 0.4.0. Everything runs inside the VS Code extension host. There is no language server, compiler call, network request, background worker or runtime dependency.

## Pipeline

```
document text
   |
   v
src/parser.js: tokenize
   |
   v
comment removal + bracket matching
   |
   v
declaration scan -> hierarchy -> members
   |
   v
src/symbolIndex.js: identity, scopes, qualified names, verified references
   |
   +--> src/languageService.js: symbols, completion contexts, hover lookup
   |
   v
src/extension.js: document, completion, hover, definition, reference and rename providers
```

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

The index does not infer local variable types. `value.field` therefore has no definition or reference unless `value` is a resolved type name or `self`. Impl block names are compound ranges, not renameable identifiers; the interface and target type names inside an impl header resolve normally.

## Navigation operations

- `getDefinition(index, offset)` returns the declaration range of the record at a declaration or verified reference, or nothing when it is unresolved or ambiguous.
- `getReferences(index, offset, includeDeclaration)` returns the declaration when requested and all verified reference ranges in the current document.
- `prepareRename(index, offset)` returns a rename target only for a unique, supported local declaration. Module names return nothing.
- `getRenameRanges(index, offset, newName)` validates the identifier against Nirqoba lexical rules and bundled reserved names, rejects conflicts in the same scope, rejects unresolved occurrences that could refer to the symbol, and rejects names shadowed by a local binding at a verified call site. It returns exact ranges for the declaration and references.

Each extension provider builds one index for its operation. There is no document cache: a 3,000-line file is fast enough to index on demand, and caching would add invalidation rules without a measured need.

## Malformed input

All parsing is iterative except hierarchy sorting and cleanup. Incomplete input is normal:

- Unclosed blocks end at the last token.
- Unmatched brackets are ignored.
- Unterminated strings and comments are consumed without throwing.
- A missing declaration body stops at the next declaration keyword.
- Empty and trivia-only documents return an empty symbol list.
- Deeply nested blocks do not cause recursive parsing.

No diagnostics are produced. The parser tries only to keep the outline useful while the user types.

## Completion contexts

`getCompletionContext(text, lineText, character, offset)` inspects the text before the cursor and returns one of:

| Context | Trigger examples | Entries |
| --- | --- | --- |
| `modules` | `import `, `import li` | standard modules and imports already in the document |
| `types` | `let `, `var `, `as `, `-> `, `ptr `, `borrow `, `where T: `, `Result<` | known types and local type declarations |
| `members` | `memory.`, `memory.al`, `list.`, `task.`, `self.` | verified APIs or enclosing type members |
| `none` | declaration names, unknown member access | no suggestions |
| `all` | ordinary expression positions | all 137 static entries |

`self.` and type positions parse declarations from the current document. `self.` finds the innermost enclosing container and lists that container's fields and methods. Type positions add local struct, class, interface, enum and type-alias names after the bundled types, with duplicate labels removed. Import positions add aliases or module names already imported by the document. Other member menus are receiver-filtered from the bundled API tables. Unknown receivers return no suggestions instead of keyword noise.

## Hover

`findDocumentationForLine(lineText, character)` first checks for a qualified receiver (`memory.allocate`) and resolves the member entry, then falls back to the bundled word table. Entries may contain a summary, signature, example and notes. The VS Code adapter renders them as Markdown with `nirqoba` code blocks.

## Testing and performance

The suite covers tokenizer offsets, masking, hierarchy, exact ranges, multiline declarations, generics, nested declarations, comments and strings, malformed input, deep nesting, large files, completion contexts, `self.` and local-type completion, hover content, definition for every declaration family, references before and after declarations, shadowing, duplicates, qualified names, rename safety and offline boundaries.

The final suite has 96 passing tests. The v0.3.0 suite had 75; all 75 remain in the suite and none were weakened.

Benchmark input for parsing is the existing 3,002-line, 55,774-byte, 401-top-level-symbol source. Five local runs produced parse averages of 5.33, 5.19, 4.11, 4.20 and 3.59 ms, with a median of 4.20 ms. Version 0.3.0 recorded 3.25 ms in its earlier run. No parser speedup is claimed: the added index work is separate from parsing.

The navigation benchmark adds real call sites: 3,201 lines, 61,943 bytes, 801 records and 199 verified references. Five local runs gave medians of 4.50 ms for parsing, 10.46 ms for index construction, 0.002 ms for a definition lookup on a built index, 0.008 ms for a references lookup, 0.240 ms for rename validation and 10.10 ms for a full definition operation that builds one index. The first measured index implementation took 90.64 ms; reusing token offsets and scanning modifiers backwards reduced it to about 10 ms on the same input. There is no implicit cache: each extension operation builds one index.

## Known limits

- Document-scoped only: no cross-file or workspace index, import resolution or compiler symbol table.
- Syntax only: no type checking, overload resolution or expression evaluation.
- Arbitrary receiver types are not inferred. Fields resolve through `self.` or a resolved struct-literal type.
- Modules and impl blocks are not renameable. Interface and target type names inside an impl header do resolve.
- Duplicate declarations in one scope are ambiguous and produce no navigation or rename result.
- `self.` members and local type suggestions come from the current document only.
- Standard-library member lists contain only APIs verified from the bundled language reference.
- Unusual whitespace or non-documented syntax may produce an incomplete outline or an unresolved reference.
- Type checking, diagnostics and formatting remain outside this extension by design.
