# Local Intelligence Architecture

This document describes the offline language services added in version 0.3.0. Everything runs inside the VS Code extension host. There is no language server, compiler call, network request, background worker or runtime dependency.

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
src/languageService.js: symbols, completion contexts, hover lookup
   |
   v
src/extension.js: VS Code providers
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
- `start`, `end` and `selection` as `{line, character}` ranges
- legacy `startLine`, `endLine`, `selectionLine`, `selectionCharacter`
- `children`

Selection ranges cover only the declared name. Declaration ranges start at the first modifier or annotation and end at the closing brace or semicolon.

Supported kinds: `module`, `function`, `method`, `struct`, `class`, `interface`, `enum`, `type`, `impl`, `field` and `variant`.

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
| `modules` | `import `, `import li` | standard modules |
| `types` | `let `, `var `, `as `, `-> `, `ptr `, `borrow `, `where T: `, `Result<` | known types |
| `members` | `memory.`, `memory.al`, `list.`, `task.`, `self.` | verified APIs or enclosing type members |
| `none` | declaration names, unknown member access | no suggestions |
| `all` | ordinary expression positions | all 137 static entries |

`self.` is the only context that parses the document. It finds the innermost enclosing container and lists that container's fields and methods. Other member menus are receiver-filtered from the bundled API tables. Unknown receivers return no suggestions instead of keyword noise.

## Hover

`findDocumentationForLine(lineText, character)` first checks for a qualified receiver (`memory.allocate`) and resolves the member entry, then falls back to the bundled word table. Entries may contain a summary, signature, example and notes. The VS Code adapter renders them as Markdown with `nirqoba` code blocks.

## Testing and performance

The suite covers tokenizer offsets, masking, hierarchy, exact ranges, multiline declarations, generics, nested declarations, comments and strings, malformed input, deep nesting, large files, completion contexts, `self.` filtering, hover content, activation, offline boundaries and packaging resources.

Benchmark input: 3,002 lines, 55,774 bytes, 401 top-level symbols. `node scripts/benchmark.js` measured:

- v0.2.0 line scanner baseline: 3.25 ms average per parse.
- v0.3.0 tokenizer parser: 3.53 ms on the first run, with later runs between 3.62 ms and 4.97 ms and a median of 4.20 ms.

The new parser does more work per parse. The measured cost comes from tokenization, bracket matching, hierarchy and member extraction. Parsing is still a few milliseconds for a 3,000-line file and remains synchronous inside the extension host.

## Known limits

- Syntax only: no type checking, symbol resolution, import resolution or expression evaluation.
- Context detection is line-local; it does not know the declared type of a receiver.
- `self.` members come from the current document only.
- Standard-library member lists contain only APIs verified from the bundled language reference.
- Unusual whitespace or non-documented syntax may produce an incomplete outline.
