'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { tokenize, parseDocument } = require('../src/parser');
const {
  buildSymbolIndex,
  resolveAtOffset,
  getDefinition,
  getReferences,
  getRenameRanges,
  prepareRename
} = require('../src/symbolIndex');
const { analyze, diagnoseStructural, diagnoseSymbols } = require('../src/diagnostics');
const {
  getCompletionContext,
  completionEntriesForContext,
  findDocumentationForLine
} = require('../src/languageService');

const root = path.join(__dirname, '..');
const fixtureDir = path.join(root, 'test', 'fixtures');

function rangeTuple(range) {
  return [range.start.line, range.start.character, range.end.line, range.end.character];
}

function serializeSymbol(symbol) {
  return {
    name: symbol.name,
    kind: symbol.kind,
    detail: symbol.detail,
    startOffset: symbol.startOffset,
    endOffset: symbol.endOffset,
    selectionOffset: symbol.selectionOffset,
    selectionEndOffset: symbol.selectionEndOffset,
    start: [symbol.start.line, symbol.start.character],
    end: [symbol.end.line, symbol.end.character],
    selection: [
      symbol.selection.start.line,
      symbol.selection.start.character,
      symbol.selection.end.line,
      symbol.selection.end.character
    ],
    startLine: symbol.startLine,
    endLine: symbol.endLine,
    selectionLine: symbol.selectionLine,
    selectionCharacter: symbol.selectionCharacter,
    children: symbol.children.map(serializeSymbol)
  };
}

function serializeToken(token) {
  return [
    token.type,
    token.value,
    token.start,
    token.end,
    token.line,
    token.column,
    token.endLine,
    token.endColumn
  ];
}

function serializeDiagnostic(diagnostic) {
  return {
    code: diagnostic.code,
    severity: diagnostic.severity,
    category: diagnostic.category,
    message: diagnostic.message,
    range: rangeTuple(diagnostic.range),
    relatedInformation: diagnostic.relatedInformation.map((info) => ({
      message: info.message,
      range: rangeTuple(info.range)
    }))
  };
}

function serializeRanges(ranges) {
  return ranges.map(rangeTuple);
}

function serializeRename(index, offset, newName) {
  try {
    const result = getRenameRanges(index, offset, newName);
    return { ranges: serializeRanges(result.ranges) };
  } catch (error) {
    return { error: error.message };
  }
}

function serializeReferences(index, offset, includeDeclaration) {
  const result = getReferences(index, offset, includeDeclaration);
  return {
    record: result.record ? result.record.id : null,
    ranges: serializeRanges(result.ranges)
  };
}

function serializeRecord(index, record) {
  const sibling = (record.parent ? record.parent.children : index.roots).find(
    (candidate) => candidate !== record && candidate.name !== record.name
  );
  return {
    id: record.id,
    name: record.name,
    kind: record.kind,
    documentId: record.documentId,
    parent: record.parent ? record.parent.id : null,
    scope: record.scope ? record.scope.id : null,
    children: record.children.map((child) => child.id),
    qualifiedName: record.qualifiedName,
    visibility: record.visibility === undefined ? null : record.visibility,
    ambiguous: record.ambiguous,
    bindings: [...record.bindings].sort(),
    declaration: {
      startOffset: record.declaration.startOffset,
      endOffset: record.declaration.endOffset,
      range: rangeTuple(record.declaration.range)
    },
    selection: {
      startOffset: record.selection.startOffset,
      endOffset: record.selection.endOffset,
      range: rangeTuple(record.selection.range)
    },
    references: record.references.map((reference) => ({
      startOffset: reference.startOffset,
      endOffset: reference.endOffset,
      range: rangeTuple(reference.range)
    })),
    navigation: {
      definition: (() => {
        const result = getDefinition(index, record.selection.startOffset);
        return result ? { record: result.record.id, range: rangeTuple(result.range) } : null;
      })(),
      references: serializeReferences(index, record.selection.startOffset, false),
      referencesWithDeclaration: serializeReferences(index, record.selection.startOffset, true),
      prepare: (() => {
        const result = prepareRename(index, record.selection.startOffset);
        return result ? { record: result.record.id, range: rangeTuple(result.range) } : null;
      })(),
      rename: serializeRename(index, record.selection.startOffset, 'renamed_symbol'),
      renameReserved: serializeRename(index, record.selection.startOffset, 'int'),
      renameConflict: sibling
        ? serializeRename(index, record.selection.startOffset, sibling.name)
        : null
    }
  };
}

function serializeIndex(index) {
  const probes = [];
  for (const token of index.codeTokens) {
    if (token.type !== 'identifier') {
      continue;
    }
    const resolved = resolveAtOffset(index, token.start);
    const definition = getDefinition(index, token.start);
    const prepared = prepareRename(index, token.start);
    probes.push({
      offset: token.start,
      resolve: resolved
        ? {
            role: resolved.role,
            record: resolved.record.id,
            token: resolved.token ? resolved.token.start : null
          }
        : null,
      definition: definition ? definition.record.id : null,
      prepare: prepared ? prepared.record.id : null
    });
  }

  return {
    documentId: index.documentId,
    records: index.records.map((record) => serializeRecord(index, record)),
    roots: index.roots.map((record) => record.id),
    moduleRecord: index.moduleRecord ? index.moduleRecord.id : null,
    declarationByOffset: [...index.declarationByOffset.entries()]
      .sort((left, right) => left[0] - right[0])
      .map(([offset, record]) => [offset, record.id]),
    rootBindings: [...index.rootBindings].sort(),
    tokenIndexByStart: [...index.tokenIndexByStart.entries()].sort((left, right) => left[0] - right[0]),
    typeContexts: [...index.typeContexts].sort((left, right) => left - right),
    referenceTokens: index.referenceTokens.map((entry) => [
      entry.start,
      entry.end,
      entry.record.id
    ]),
    referenceByStart: [...index.referenceByStart.entries()]
      .sort((left, right) => left[0] - right[0])
      .map(([offset, entry]) => [offset, entry.record.id]),
    fieldLabelTargets: [...index.fieldLabelTargets.entries()]
      .sort((left, right) => left[0] - right[0])
      .map(([offset, record]) => [offset, record.id]),
    probes
  };
}

function serializeLanguageService(text) {
  const prefixes = ['', 'let ', 'import ', 'memory.', 'value as ', 'int function ', 'self.'];
  const contexts = prefixes.map((prefix) => {
    const context = getCompletionContext(text, prefix, prefix.length, 0);
    return {
      prefix,
      kind: context.kind,
      members: context.members ? context.members.map((entry) => entry.label) : null
    };
  });
  const entries = {};
  for (const prefix of ['let ', 'import ', 'memory.', '']) {
    const context = getCompletionContext(text, prefix, prefix.length, 0);
    entries[prefix] = completionEntriesForContext(context, text).map((entry) => entry.label);
  }
  const hoverLines = ['memory.allocate<Cell>(4);', 'int function area(Shape s) {', 'unknown.member'];
  return {
    contexts,
    entries,
    hover: hoverLines.map((line) => {
      const doc = findDocumentationForLine(line, Math.min(8, line.length));
      return doc ? doc.label : null;
    })
  };
}

function buildSource(units) {
  const parts = ['module differential;', ''];
  for (let index = 0; index < units; index += 1) {
    parts.push(`struct Item${index}<T> {`);
    parts.push(`    public int field_${index};`);
    parts.push('    public list.List<string_owned> values;');
    parts.push('}');
    parts.push('');
    parts.push(`int function compute_${index}(int value) {`);
    parts.push('    var int total = 0;');
    parts.push('    let string label = "item { [ (";');
    parts.push('    if (value > 0) {');
    parts.push('        total += value;');
    parts.push('    }');
    if (index > 0) {
      parts.push('    total += compute_0(value);');
    }
    parts.push('    return total;');
    parts.push('}');
    parts.push('');
  }
  return parts.join('\n');
}

const SYNTHETIC = {
  navigation: [
    'module app;',
    '',
    'type Handle = ptr void;',
    '',
    'struct Point {',
    '    public int x;',
    '}',
    '',
    'class Counter {',
    '    private int count;',
    '    public int function next() {',
    '        self.count = self.count + 1;',
    '        return self.count;',
    '    }',
    '    public int function run() {',
    '        return self.next();',
    '    }',
    '}',
    '',
    'enum Shape {',
    '    Circle(int radius),',
    '    Point',
    '}',
    '',
    'interface Sized {',
    '    int function size();',
    '}',
    '',
    'impl Sized for Point {',
    '    int function size() {',
    '        return size();',
    '    }',
    '}',
    '',
    'int function make(Point p) {',
    '    let Handle h = 0 as Handle;',
    '    let Counter c = Counter { count: 1 };',
    '    return c.run();',
    '}',
    '',
    'int function main() {',
    '    let Shape s = Shape.Circle(1);',
    '    let app.Point p = Point { x: 1 };',
    '    return make(Point { x: 2 });',
    '}'
  ].join('\n'),
  scopes: [
    'module scopes;',
    'int function target() { return 1; }',
    'int function outer(int arg) {',
    '    int function target() { return arg; }',
    '    struct Inner { public int value; }',
    '    let int local = target();',
    '    return local;',
    '}',
    'int function main() {',
    '    let int target = 0;',
    '    return target + outer(1);',
    '}'
  ].join('\n'),
  duplicates: [
    'module duplicates;',
    'int function dup() { return 1; }',
    'int function dup() { return 2; }',
    'class First { public int function next() { return 1; } }',
    'class Second { public int function next() { return 2; } }',
    'int function main() { return dup(); }'
  ].join('\n'),
  malformed: [
    'module malformed;',
    'struct Broken {',
    '    public int value;',
    'int function broken() {',
    '    let string text = "unterminated;',
    '    let int x = ([)];',
    '    impl Missing {',
    'type Handle;',
    'struct Box<T {',
    '    public int item;',
    '}',
    'int function self_user() { return self.value; }'
  ].join('\n'),
  generics: [
    'module generics;',
    'struct Box<T> { public int value; }',
    'struct Pair { public Box<Box<int>> nested; }',
    'type Entries = list.List<Result<int, string>>;',
    'int function use(Box<Box<int>> value) { return 0; }'
  ].join('\n'),
  crlf: [
    'module crlf;',
    'struct Record {',
    '    public int value;',
    '}',
    'int function main() {',
    '    let Record r = Record { value: 1 };',
    '    return r.value;',
    '}'
  ].join('\r\n'),
  large: buildSource(20)
};

const SYNTHETIC_V080 = {
  structural_rules: [
    'module diagnostics_v080;',
    'trait Drawable { string function draw(); }',
    'public private int function conflicting() { return 1; }',
    'public public int function duplicate_vis() { return 1; }',
    'struct Box<, T> { public T value; }',
    'struct Pair<T, T> { public T first; }',
    'int function missing_params { return 0; }',
    'int function empty_segment(, int value) { return value; }',
    'int function dup_param(int value, int value) { return value; }',
    'int function bad_register() { register int x = 1; return x; }',
    'void function bad_mut() { mut ptr int p = nullptr; }',
    'void function bad_borrow(borrow Game g) { }',
    'owned shared ptr int p = nullptr;'
  ].join('\n'),
  declaration_rules: [
    'module declarations_v080;',
    'enum Shape { public Circle(int) }',
    'interface Drawable { void function draw() { } }',
    'struct Box { int function size(); }',
    'int function nested() { module inside; import list; return 0; }',
    'int function helper() { return 0; }',
    'import list;',
    'string function main(int argc) { return ""; }',
    'module declarations_v080;'
  ].join('\n')
};

const SYNTHETIC_V090 = {
  precision_brackets: [
    'module precision_v090;',
    'type Callback = fn(int, int) -> int;',
    'struct Handlers {',
    '    public list.List<fn(int) -> int> callbacks;',
    '    public fn(string) -> bool predicate;',
    '}',
    'int function invoke(fn(int) -> int callback, int value) {',
    '    return callback(value);',
    '}'
  ].join('\n'),
  precision_declarations: [
    'module precision_declarations;',
    'public impl<T> Named for Boxed<T> { }',
    'struct Boxed<T> { public T value; }',
    'struct S { public public int x; }',
    'public private int function conflict() { return 0; }'
  ].join('\n'),
  precision_member_access: [
    'module precision_members;',
    'int function use_members(Context ctx, other.register, other.mut, other.borrow, other.owned) {',
    '    let int a = ctx.register;',
    '    let int b = ctx.mut;',
    '    let int c = ctx.borrow;',
    '    let int d = ctx.owned;',
    '    return a + b + c + d;',
    '}'
  ].join('\n'),
  comments_precision: [
    'module precision_comments;',
    '/**/',
    '/* outer /* inner */',
    'const int AFTER_NESTED_MARKER = 1;',
    'const string TEXT = "/* not a comment";',
    '// /* line comment marker'
  ].join('\n'),
  unterminated_block_comment: [
    'module precision_unterminated;',
    '/* unclosed block comment',
    'const int NOT_CODE = 1;'
  ].join('\n'),
  quick_fix_visibility: [
    'module quick_fix_visibility;',
    'public public int function duplicate() { return 1; }',
    'private public int function conflicting() { return 2; }',
    'public',
    'public int function multiline() { return 3; }',
    'enum Choice {',
    '    public First,',
    '    Second',
    '}',
    'interface Named {',
    '    public string function name();',
    '}',
    'struct Value { public int field; }',
    'public impl Named for Value {',
    '    string function name() { return "value"; }',
    '}',
    'void function local() {',
    '    protected int hidden = 1;',
    '}'
  ].join('\n'),
  quick_fix_parameters: [
    'module quick_fix_parameters;',
    'int function trailing(int a,) { return a; }',
    'int function leading(, int a) { return a; }',
    'int function middle(int a, , int b) { return a + b; }',
    'int function missing { return 0; }',
    'int function generic<T> { return 0; }'
  ].join('\n'),
  quick_fix_register_ownership: [
    'module quick_fix_register_ownership;',
    'void function placements() {',
    '    var register int counter = 0;',
    '    let register int base = 1;',
    '    var /* keep */ register int guarded = 2;',
    '    var',
    '    register int wrapped = 3;',
    '}',
    'owned shared ptr int p = nullptr;',
    'owned ptr shared Node q = nullptr;'
  ].join('\n'),
  quick_fix_traits: [
    'module quick_fix_traits;',
    'trait SignatureOnly<T> {',
    '    string function name();',
    '    T function value(T input);',
    '}',
    'trait WithBody {',
    '    string function name() { return "x"; }',
    '}',
    'trait WithField {',
    '    int value;',
    '}'
  ].join('\n'),
  nested_scopes_comments: [
    'module nested_scopes_comments;',
    'int function outer(int value) {',
    '    // public public inside a comment',
    '    let string text = "register let int fake = 1;";',
    '    /* struct Fake { */',
    '    int function inner(int value) {',
    '        let int local = value;',
    '        return local;',
    '    }',
    '    return inner(value);',
    '}'
  ].join('\n')
};

function serializeInput(name, text) {
  const documentId = `file:///differential/${name.replace(/[^A-Za-z0-9_.-]/g, '_')}.nrqba`;
  const tokens = tokenize(text);
  const parsed = parseDocument(text);
  const index = buildSymbolIndex(text, { documentId, inferMemberReferences: false });
  return {
    bytes: text.length,
    lines: text.split('\n').length,
    tokens: tokens.map(serializeToken),
    parsed: {
      codeTokens: parsed.codeTokens.map(serializeToken),
      symbols: parsed.symbols.map(serializeSymbol)
    },
    index: serializeIndex(index),
    diagnostics: analyze(text, { documentId }).map(serializeDiagnostic),
    structural: diagnoseStructural(index).map(serializeDiagnostic),
    symbols: diagnoseSymbols(index).map(serializeDiagnostic),
    languageService: serializeLanguageService(text)
  };
}

function buildSnapshot() {
  const inputs = {};
  for (const file of fs.readdirSync(fixtureDir).filter((name) => name.endsWith('.nrqba')).sort()) {
    inputs[`fixture:${file}`] = fs.readFileSync(path.join(fixtureDir, file), 'utf8');
  }
  for (const [name, text] of Object.entries(SYNTHETIC)) {
    inputs[`synthetic:${name}`] = text;
  }

  const snapshot = {};
  for (const [name, text] of Object.entries(inputs)) {
    snapshot[name] = serializeInput(name, text);
  }
  return snapshot;
}

function buildV080Snapshot() {
  const snapshot = {};
  for (const [name, text] of Object.entries(SYNTHETIC_V080)) {
    snapshot[`synthetic:${name}`] = serializeInput(`synthetic:${name}`, text);
  }
  return snapshot;
}

function buildV090Snapshot() {
  const snapshot = {};
  for (const [name, text] of Object.entries(SYNTHETIC_V090)) {
    snapshot[`synthetic:${name}`] = serializeInput(`synthetic:${name}`, text);
  }
  return snapshot;
}

function main() {
  const mode = process.argv[2];
  const target = process.argv[3] || path.join(root, 'test', 'snapshots', 'v0.7.0-differential.json');
  let snapshot;
  if (mode === '--write-v080' || mode === '--check-v080') {
    snapshot = buildV080Snapshot();
  } else if (mode === '--write-v090' || mode === '--check-v090') {
    snapshot = buildV090Snapshot();
  } else {
    snapshot = buildSnapshot();
  }

  if (mode === '--write' || mode === '--write-v080' || mode === '--write-v090') {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, `${JSON.stringify(snapshot)}\n`);
    console.log(`wrote ${target}`);
    return;
  }

  if (mode === '--check' || mode === '--check-v080' || mode === '--check-v090') {
    const expected = JSON.parse(fs.readFileSync(target, 'utf8'));
    const assert = require('node:assert/strict');
    assert.deepStrictEqual(snapshot, expected);
    console.log(`differential snapshot matches ${target}`);
    return;
  }

  console.log(JSON.stringify(snapshot));
}

if (require.main === module) {
  main();
}

module.exports = { buildSnapshot, buildV080Snapshot, buildV090Snapshot };
