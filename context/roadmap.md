# Nirqoba Syntax Highlighter — Complete Implementation Roadmap

**VS Code Extension** | Language: JavaScript | Target: `.nrqba` files

---

## Overview

This roadmap takes you from an empty repository to a published VS Code extension that provides syntax highlighting (and progressively richer language support) for Nirqoba. It's built entirely in JavaScript, using VS Code's TextMate grammar (`tmLanguage.json`) as the core, with optional Node.js tooling for validation, testing, and packaging.

The plan is structured into **18 phases**, grouped by concern: foundation, grammar work, language-server bridge, testing, and release.

---

## Phase Map

| Phase | Focus | Deliverable |
|-------|-------|-------------|
| 1 | Repo & scaffolding | Extension skeleton loads in VS Code |
| 2 | Language survey | Keyword/operator inventory doc |
| 3 | Package manifest | `package.json` with `contributes.languages` |
| 4 | Language configuration | Brackets, comments, auto-close |
| 5 | TextMate grammar v1 | Keywords, control flow, primitives |
| 6 | TextMate grammar v2 | Types, functions, storage, modifiers |
| 7 | TextMate grammar v3 | Literals (numbers, strings, escapes) |
| 8 | TextMate grammar v4 | Operators, punctuation, delimiters |
| 9 | TextMate grammar v5 | Memory model keywords & built-ins |
| 10 | TextMate grammar v6 | Modules, imports, namespaces |
| 11 | TextMate grammar v7 | Concurrency & async constructs |
| 12 | TextMate grammar v8 | Comments, doc comments, annotations |
| 13 | Grammar testing | Automated snapshot + visual tests |
| 14 | Snippets | Common Nirqoba patterns |
| 15 | Bracket & validator tools | Optional lint hook |
| 16 | Icon, README, changelog | Marketplace-ready assets |
| 17 | Packaging & local test | `.vsix` installable locally |
| 18 | Publish & maintain | Live on Marketplace + CI |

---

## Phase 1 — Repository & Extension Scaffolding

**Goal:** Have a working VS Code extension skeleton that activates in JS.

**Tasks**
1. Create repo `nirqoba-syntax-highlighter` (or a folder inside your existing Project-Nirqoba).
2. Initialize with `yo code` → "New Extension (JavaScript)" OR hand-create the structure below.
3. Set `engines.vscode` to `^1.85.0` (or current stable).
4. Ensure `main` points to `./extension.js`.

**Target structure**
```
nirqoba-syntax-highlighter/
├── package.json
├── extension.js
├── syntaxes/
│   └── nirqoba.tmLanguage.json
├── language-configuration.json
├── snippets/
│   └── nirqoba.json
├── test/
│   ├── grammar.test.js
│   └── fixtures/
├── .vscodeignore
├── .gitignore
├── CHANGELOG.md
└── README.md
```

**Exit criteria:** `F5` launches Extension Development Host, extension shows in Extensions view.

---

## Phase 2 — Language Survey & Token Inventory

**Goal:** Extract every keyword, operator, literal form, and construct from the Nirqoba repo/docs so the grammar is grounded, not guessed.

**Tasks**
1. Read `docs/` — especially language spec and `Error_Handling_in_Nirqoba.md`.
2. Scan `compiler/lib/Lexer/` (and any token files) for keyword enums/lists.
3. Scan `tests/integration/positive/` for real code samples — these become test fixtures.
4. Build a spreadsheet / markdown inventory (see example below).

**Sample inventory rows**

| Category | Tokens |
|----------|--------|
| Types | `int`, `float`, `bool`, `char`, `string`, `void` |
| Declarations | `let`, `var`, `function`, `record`, `struct`, `import` |
| Control | `if`, `else`, `while`, `for`, `return`, `break`, `continue` |
| Memory/ownership | `owned`, `borrow`, `mut`, `memory`, `arena`, `pool`, `slab`, `region`, `shared`, `managed` |
| Concurrency | `async`, `await`, `launch`, `Task`, `channel`, `stream`, `for await`, `with_timeout` |
| Modifiers | `public`, `private`, `static`, `const` |
| Literals | integers, floats, `true/false`, `char` literals, `string` with escapes |

**Exit criteria:** `docs/token-inventory.md` committed; every grammar scope in later phases maps back to a row here.

---

## Phase 3 — Package Manifest (`package.json`)

**Goal:** Register the language contribution correctly.

**Key block**
```json
{
  "name": "nirqoba-syntax-highlighter",
  "displayName": "Nirqoba Syntax Highlighter",
  "description": "Syntax highlighting for the Nirqoba programming language (.nrqba)",
  "version": "0.1.0",
  "engines": { "vscode": "^1.85.0" },
  "categories": ["Programming Languages", "Snippets"],
  "contributes": {
    "languages": [{
      "id": "nirqoba",
      "aliases": ["Nirqoba", "nrqba"],
      "extensions": [".nrqba"],
      "configuration": "./language-configuration.json"
    }],
    "grammars": [{
      "language": "nirqoba",
      "scopeName": "source.nirqoba",
      "path": "./syntaxes/nirqoba.tmLanguage.json"
    }],
    "snippets": [{
      "language": "nirqoba",
      "path": "./snippets/nirqoba.json"
    }]
  },
  "scripts": {
    "test": "node test/grammar.test.js",
    "package": "vsce package"
  },
  "devDependencies": {
    "vscode-tmgrammar-test": "^0.1.3",
    "@vscode/vsce": "^2.24.0"
  }
}
```

**Exit criteria:** `npm install` succeeds; VS Code recognizes `.nrqba`.

---

## Phase 4 — Language Configuration

**Goal:** Bracket matching, comment toggling, and auto-close behavior.

**File:** `language-configuration.json`

```json
{
  "comments": {
    "lineComment": "//",
    "blockComment": ["/*", "*/"]
  },
  "brackets": [["{","}"], ["[","]"], ["(",")"]],
  "autoClosingPairs": [
    { "open": "{", "close": "}" },
    { "open": "[", "close": "]" },
    { "open": "(", "close": ")" },
    { "open": "\"", "close": "\"", "notIn": ["string"] },
    { "open": "'", "close": "'", "notIn": ["string", "comment"] }
  ],
  "surroundingPairs": [["{","}"], ["[","]"], ["(",")"], ["\"","\""]],
  "wordPattern": "(-?\\d*\\.\\d\\w*)|([^\\`\\~\\!\\@\\#\\%\\^\\&\\*\\(\\)\\-\\=\\+\\[\\{\\]\\}\\\\\\|\\;\\:\\'\\\"\\,\\.\\<\\>\\/\\?\\s]+)"
}
```

**Exit criteria:** Typing `{` auto-closes; `Ctrl+/` toggles `//` comments.

---

## Phase 5 — Grammar v1: Keywords & Control Flow

**Goal:** First shipping `.tmLanguage.json` with the safest, highest-value scopes.

**Scopes to implement**
- `comment.line.double-slash.nirqoba`
- `comment.block.nirqoba`
- `keyword.control.nirqoba` → `if`, `else`, `while`, `for`, `return`, `break`, `continue`, `match`
- `keyword.other.nirqoba` → `import`, `function`, `record`, `struct`
- `storage.type.nirqoba` → `let`, `var`, `const`

**Approach:** Use a `patterns` array of `{ match, name }` objects with word-boundary regex (`\b`).

**Exit criteria:** Opening a sample file colors keywords; no false positives inside strings/comments (because those patterns come first).

---

## Phase 6 — Grammar v2: Types & Functions

**Goal:** Type annotations and function signatures stand out.

**Scopes**
- `storage.type.primitive.nirqoba` → `int`, `float`, `bool`, `char`, `string`, `void`, `byte`
- `support.type.nirqoba` → `array_view`, `owned_array`, `Task`, `channel`, `stream`
- `entity.name.function.nirqoba` — capture function name in `TYPE function NAME(` via captures
- `entity.name.type.nirqoba` — names following `struct`/`record`/`Task<`

**Key regex technique**
```json
{
  "match": "\\b(int|float|bool|char|string|void|byte)\\b",
  "name": "storage.type.primitive.nirqoba"
},
{
  "match": "\\b(int|float|bool|void|Task|channel|stream)\\s+(function)\\s+([A-Za-z_][A-Za-z0-9_]*)",
  "captures": {
    "1": { "name": "storage.type.primitive.nirqoba" },
    "2": { "name": "keyword.other.nirqoba" },
    "3": { "name": "entity.name.function.nirqoba" }
  }
}
```

**Exit criteria:** Function names highlight; types highlight; identifiers do not.

---

## Phase 7 — Grammar v3: Literals

**Goal:** Numbers, strings, chars, and boolean literals get their own scopes.

**Scopes**
- `constant.numeric.integer.nirqoba`, `.float.nirqoba`, `.hex.nirqoba`, `.binary.nirqoba`
- `constant.language.boolean.nirqoba` → `true`, `false`
- `constant.character.nirqoba` → `'a'`, `'\n'`
- `string.quoted.double.nirqoba` with nested `constant.character.escape.nirqoba`

**Escape handling pattern**
```json
{
  "name": "string.quoted.double.nirqoba",
  "begin": "\"",
  "end": "\"",
  "patterns": [
    { "name": "constant.character.escape.nirqoba", "match": "\\\\[ntr\"\\\\0]" }
  ]
}
```

**Exit criteria:** `0x1F`, `3.14`, `true`, `"hi\n"` all highlight correctly; escapes highlighted separately.

---

## Phase 8 — Grammar v4: Operators & Punctuation

**Goal:** All operators visible without hijacking identifiers.

**Scopes**
- `keyword.operator.arithmetic.nirqoba` → `+ - * / %`
- `keyword.operator.comparison.nirqoba` → `== != < > <= >=`
- `keyword.operator.logical.nirqoba` → `&& || !`
- `keyword.operator.assignment.nirqoba` → `=`, `+=`, `-=`, `*=`, `/=`
- `keyword.operator.bitwise.nirqoba` → `& | ^ ~ << >>`
- `punctuation.terminator.nirqoba` → `;`
- `punctuation.separator.nirqoba` → `,`
- `punctuation.section.block.begin/end.nirqoba` → `{ }`

**Ordering caution:** Put compound operators (`<<`, `<=`) *before* their prefixes, or use a single alternation sorted by length.

**Exit criteria:** `a <<= 2` colors correctly; `<=` never splits into `<` + `=`.

---

## Phase 9 — Grammar v5: Memory Model Keywords

**Goal:** Highlight the language's signature feature set — ownership, borrowing, allocators, GC.

**Scopes**
- `storage.modifier.ownership.nirqoba` → `owned`, `borrow`, `mut`, `shared`, `managed`, `manual`
- `support.function.builtin.nirqoba` → `memory`, `allocator`, `gc`
- `keyword.other.allocator.nirqoba` → `arena`, `pool`, `slab`, `stack`, `region`, `buddy`, `tlsf`, `general`
- `entity.name.type.allocator.nirqoba` for `<type>` after `owned_array`

**Extra care:** `memory.owned_array<T>(n)` should color as `support.function` + `entity.name.type`.

**Exit criteria:** Sample from README (`memory.owned_array<int>(64)`) colors correctly in all three segments.

---

## Phase 10 — Grammar v6: Modules & Namespacing

**Goal:** Import statements and module paths.

**Scopes**
- `keyword.control.import.nirqoba`
- `entity.name.namespace.nirqoba` for path segments after `import`
- `punctuation.separator.namespace.nirqoba` for `.` and `::` if applicable

**Regex sketch**
```json
{
  "match": "\\b(import)\\s+([A-Za-z_][\\w.]*)",
  "captures": {
    "1": { "name": "keyword.control.import.nirqoba" },
    "2": { "name": "entity.name.namespace.nirqoba" }
  }
}
```

**Exit criteria:** `import std.io` (or actual syntax) colors correctly.

---

## Phase 11 — Grammar v7: Concurrency & Async

**Goal:** Highlight the async/await/Task/stream surface from Phases 10–13 of the language.

**Scopes**
- `keyword.control.async.nirqoba` → `async`, `await`, `launch`
- `keyword.control.flow.await.nirqoba` → `for await`, `with_timeout`
- `support.class.coroutine.nirqoba` → `Task`, `Channel`, `Stream`, `Mutex`, `Semaphore`

**Exit criteria:** `await task;` and `for await (x in stream)` both color correctly.

---

## Phase 12 — Grammar v8: Comments & Annotations

**Goal:** Doc comments and attributes.

**Scopes**
- `comment.line.double-slash.nirqoba` (already done)
- `comment.block.documentation.nirqoba` → `/** ... */`
- `storage.type.annotation.nirqoba` → `@...` if used

Also confirm block comments nest or not per lexer — nesting requires `"begin/end"` with a `while`-stack pattern (TextMate has no true nesting; simulate with begin/end/patterns).

**Exit criteria:** `/** @param x ... */` colors distinctly from regular block comments.

---

## Phase 13 — Grammar Testing Suite

**Goal:** Automated regression tests so grammar changes don't break scopes.

**Approach — `vscode-tmgrammar-test`**
```
test/
├── grammar.test.js
└── fixtures/
    ├── keywords.nrqba.txt     ← uses ^^ comment scope assertions
    ├── literals.nrqba.txt
    ├── memory.nrqba.txt
    └── concurrency.nrqba.txt
```

`grammar.test.js` (JS):
```js
const { runGrammarTests } = require('vscode-tmgrammar-test/dist/runner');
const path = require('path');

describe('Nirqoba grammar', () => {
  const root = path.join(__dirname, '..');
  const tests = require('glob').sync('test/fixtures/*.nrqba.txt');
  tests.forEach(t => runGrammarTests(root + '/syntaxes/nirqoba.tmLanguage.json', t));
});
```

**Fixture example**
```
let x = 42;   // ^^^ storage.type.nirqoba
              //     ^^^^ source.nirqoba
```

**Exit criteria:** `npm test` runs in CI on every push; green.

---

## Phase 14 — Snippets

**Goal:** Productivity boost for common Nirqoba idioms.

**File:** `snippets/nirqoba.json`

```json
{
  "Owned Array Allocation": {
    "prefix": "ownedarr",
    "body": ["var ${1:name} = memory.owned_array<${2:int}>(${3:64});"],
    "description": "Allocate an owned array"
  },
  "Function Declaration": {
    "prefix": "fn",
    "body": ["${1:int} function ${2:name}(${3}) {", "    ${4:return 0;}", "}"],
    "description": "Nirqoba function"
  },
  "Async Task": {
    "prefix": "atask",
    "body": ["async ${1:int} function ${2:name}() {", "    ${3}", "}"],
    "description": "Async function"
  }
}
```

**Exit criteria:** Typing `fn` expands a valid function template.

---

## Phase 15 — Optional Lint / Diagnostics Hook

**Goal:** Lightweight JS-based lint (not a full language server) for common mistakes the grammar can't catch.

**Ideas**
- Detects obvious missing semicolons (opt-in only).
- Warns on mixed ownership modifiers in one declaration.
- Warns when `.nrqba` file imports a missing local path.

**Implementation:** `extension.js` with `vscode.workspace.onDidSaveTextDocument`, using regex heuristics — no parser required for v0.1.

**Exit criteria:** A sample file with a deliberate error shows a `Diagnostic` in the Problems panel. This phase is **optional for v0.1**; ship without it and add in v0.2.

---

## Phase 16 — Marketplace Assets

**Goal:** Docs and branding for first release.

**Tasks**
1. `README.md` — install, screenshots, supported features, roadmap link.
2. `CHANGELOG.md` — v0.1.0 entry describing scope set.
3. `icon.png` (128×128).
4. `.vscodeignore` — exclude `test/`, `docs/`, `.github/`, sourcemaps.
5. LICENSE (align with Project-Nirqoba's LICENSE.md).

**`.vscodeignore` example**
```
.vscode/**
test/**
**/*.test.js
**/*.map
node_modules/**
docs/**
```

**Exit criteria:** `vsce ls` shows only shippable files.

---

## Phase 17 — Packaging & Local Validation

**Goal:** Produce a `.vsix` you can install anywhere.

**Tasks**
1. `npx @vscode/vsce package --no-dependencies`.
2. Install with `code --install-extension nirqoba-syntax-highlighter-0.1.0.vsix`.
3. **Sanity checklist:**
   - Open a real Nirqoba file from `Project-Nirqoba/tests/integration/`.
   - Verify keywords, types, memory constructs, comments.
   - Confirm no unexpected scopes on identifiers.
   - Check bracket matching, comment toggling, auto-close.

**Exit criteria:** Extension installs cleanly and looks correct against real repo samples.

---

## Phase 18 — Publish & Maintain

**Goal:** Ship publicly and set up ongoing health.

**Tasks**
1. Create Azure DevOps publisher (`vsce create-publisher`).
2. `vsce publish` with version bump.
3. Add GitHub Actions workflow:
   - `npm ci && npm test` on PR.
   - `vsce package` artifact on release tags.
4. Add issue template: "Wrong scope for X" with a code snippet and expected scope.
5. Track Nirqoba upstream changes — new keywords from each new language phase require a grammar patch release.

**Exit criteria:** Extension live; CI passes on `main`; versioning scheme documented (`0.1.x` = grammar fixes, `0.x.0` = new construct coverage).

---

## Cross-Phase Engineering Notes

**Scope naming convention:** Follow [VS Code's scope reference](https://code.visualstudio.com/api/language-extensions/syntax-highlight-guide#scope-naming). Always suffix with `.nirqoba` so theme authors can target you.

**Pattern ordering rule (TextMate):** First match wins within a `patterns` array. Order strictly:
1. Comments
2. Strings / char literals
3. Numbers
4. Keywords
5. Types
6. Operators / punctuation
7. Identifiers (fallback)

**Performance guard:** TextMate grammars run per-line at edit time. Avoid nested `begin/end` more than one level deep. Block comments and strings are the only justified two-level constructs.

**Testing philosophy:** Don't test scope *colors* — test scope *names*. Themes own colors; you own names.

**Versioning:** Keep the extension version decoupled from Nirqoba language version, but pin a "targeted language release" in `README.md` (e.g., "Targets Nirqoba 0.939-beta+"). When upstream adds a phase (per its own 25-phase roadmap), file a tracking issue here.

---

## Suggested First-Week Split

| Day | Phases |
|-----|--------|
| 1 | 1, 2, 3, 4 |
| 2 | 5, 6 |
| 3 | 7, 8 |
| 4 | 9, 10 |
| 5 | 11, 12 |
| 6 | 13, 14 |
| 7 | 16, 17, 18 (ship v0.1.0) |

Phase 15 can ride into v0.2 once you've validated the grammar against real `.nrqba` files.