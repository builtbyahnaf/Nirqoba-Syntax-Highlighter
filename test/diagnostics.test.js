'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  CATALOG,
  analyze,
  diagnoseDelimiters,
  diagnoseLiterals
} = require('../src/diagnostics');
const { buildSymbolIndex } = require('../src/symbolIndex');

function source(lines) {
  return lines.join('\n');
}

function codes(text) {
  return analyze(text).map((diagnostic) => diagnostic.code);
}

function only(text, code) {
  const diagnostics = analyze(text);
  assert.deepEqual(diagnostics.map((diagnostic) => diagnostic.code), [code]);
  return diagnostics[0];
}

function assertRange(diagnostic, startLine, startCharacter, endLine = startLine, endCharacter) {
  assert.deepEqual(diagnostic.range.start, { line: startLine, character: startCharacter });
  assert.deepEqual(diagnostic.range.end, { line: endLine, character: endCharacter });
}

test('diagnostic catalog is stable and fully documented', () => {
  assert.deepEqual(Object.keys(CATALOG).sort(), [
    'NRQ1001',
    'NRQ1002',
    'NRQ1003',
    'NRQ1004',
    'NRQ1005',
    'NRQ1006',
    'NRQ2001',
    'NRQ2002',
    'NRQ2003',
    'NRQ3001'
  ]);

  for (const [code, entry] of Object.entries(CATALOG)) {
    assert.match(code, /^NRQ(?:10|20|30)\d\d$/);
    assert.equal(typeof entry.title, 'string');
    assert.ok(entry.title.length > 0);
    assert.equal(typeof entry.description, 'string');
    assert.ok(entry.description.length > 0);
    assert.ok(['error', 'warning', 'information'].includes(entry.severity));
    assert.ok(['structural', 'declaration', 'reference'].includes(entry.category));
  }

  assert.equal(CATALOG.NRQ1001.severity, 'error');
  assert.equal(CATALOG.NRQ1004.severity, 'error');
  assert.equal(CATALOG.NRQ2001.severity, 'error');
  assert.equal(CATALOG.NRQ3001.category, 'reference');
});

test('unclosed delimiters report only the deepest opener and related information', () => {
  const text = source([
    'module app;',
    'int function main() {',
    '    let int values = [1, 2;'
  ]);
  const diagnostics = analyze(text);
  assert.deepEqual(diagnostics.map((diagnostic) => diagnostic.code), ['NRQ1001']);
  assert.equal(diagnostics[0].message, "Unclosed '['.");
  assertRange(diagnostics[0], 2, 21, 2, 22);
  assert.equal(diagnostics[0].relatedInformation.length, 1);
  assert.match(diagnostics[0].relatedInformation[0].message, /\{/);
});

test('a single unclosed delimiter has an exact range', () => {
  const diagnostic = only(source(['module app;', 'struct Record {']), 'NRQ1001');
  assertRange(diagnostic, 1, 14, 1, 15);
  assert.equal(diagnostic.message, "Unclosed '{'.");
});

test('unexpected, mismatched and recovered closing delimiters are distinguished', () => {
  const unexpected = only(source(['module app;', '}']), 'NRQ1002');
  assertRange(unexpected, 1, 0, 1, 1);
  assert.match(unexpected.message, /without a matching opener/);

  const mismatched = only(source(['module app;', 'let int x = (];']), 'NRQ1003');
  assertRange(mismatched, 1, 13, 1, 14);
  assert.match(mismatched.message, /innermost '\('/);
  assert.equal(mismatched.relatedInformation.length, 1);

  const recovered = only(source(['module app;', 'let int x = ([)];']), 'NRQ1003');
  assertRange(recovered, 1, 14, 1, 15);
  assert.equal(recovered.relatedInformation.length, 1);

  const nestedRecovery = only(source(['module app;', 'int function main() { let int x = ([);']), 'NRQ1003');
  assert.match(nestedRecovery.message, /innermost '\['/);
  assert.equal(nestedRecovery.range.start.line, 1);
});

test('balanced nested delimiters produce no diagnostics', () => {
  const text = source([
    'module app;',
    'int function main() {',
    '    let int values = [1, (2 + 3), { key: 4 }];',
    '    if (values[0] > 0) {',
    '        return 0;',
    '    }',
    '    return 1;',
    '}'
  ]);
  assert.deepEqual(analyze(text), []);
});

test('delimiters inside comments, strings and character literals are ignored', () => {
  const text = source([
    'module app;',
    '// } { ] [ "unterminated',
    '/* ( [ { nested comment',
    '   still a comment }',
    '*/',
    'int function main() {',
    '    let string opening = "{[(";',
    '    let string closing = ")]}";',
    '    let char brace = \'{\';',
    '    return 0;',
    '}'
  ]);
  assert.deepEqual(analyze(text), []);
});

test('unterminated string and character literals report exact token ranges', () => {
  const text = source([
    'module app;',
    'let string s = "open;',
    'let char c = \'x;',
    'let string escaped = "ok \\"";'
  ]);
  const diagnostics = analyze(text);
  assert.deepEqual(diagnostics.map((diagnostic) => diagnostic.code), ['NRQ1004', 'NRQ1004']);
  assertRange(diagnostics[0], 1, 15, 1, 21);
  assert.equal(diagnostics[0].message, 'Unterminated string literal.');
  assertRange(diagnostics[1], 2, 13, 2, 16);
  assert.equal(diagnostics[1].message, 'Unterminated character literal.');
});

test('literal termination respects escaped quotes and backslashes', () => {
  const { buildSymbolIndex: build } = require('../src/symbolIndex');
  const index = build(source(['let string a = "ok\\\\";', 'let string b = "bad\\";']));
  const diagnostics = diagnoseLiterals(index);
  assert.equal(diagnostics.length, 1);
  assert.equal(diagnostics[0].range.start.line, 1);
});

test('missing declaration names are reported at the declaration keyword', () => {
  const diagnostics = analyze(source([
    'module app;',
    'struct {',
    '    public int x;',
    '}',
    'function () {',
    '}'
  ]));
  assert.deepEqual(diagnostics.map((diagnostic) => diagnostic.code), ['NRQ1005', 'NRQ1005']);
  assert.equal(diagnostics[0].message, "Expected a declaration name after 'struct'.");
  assertRange(diagnostics[0], 1, 0, 1, 6);
  assertRange(diagnostics[1], 4, 0, 4, 8);
});

test('a malformed declaration suppresses its downstream unclosed body diagnostic', () => {
  const text = source(['module app;', 'struct {', '    public int count;']);
  const diagnostics = analyze(text);
  assert.deepEqual(diagnostics.map((diagnostic) => diagnostic.code), ['NRQ1005']);
});

test('unclosed generic lists are reported separately from unclosed bodies', () => {
  const text = source(['module app;', 'struct Box<T {', '    public int value;', '}']);
  const diagnostic = only(text, 'NRQ1006');
  assertRange(diagnostic, 1, 10, 1, 11);
  assert.equal(diagnostic.message, "Unclosed generic parameter list in 'Box'.");
});

test('balanced generic lists and impl generics are accepted', () => {
  const text = source([
    'module app;',
    'struct Box<T> {',
    '    public T value;',
    '}',
    'interface Sized<T> {',
    '    int function size();',
    '}',
    'impl<T> Sized<T> for Box<T> {',
    '    int function size() { return 0; }',
    '}'
  ]);
  assert.deepEqual(analyze(text), []);
});

test('malformed impl headers report missing interface, for and target', () => {
  const missingFor = only(source(['module app;', 'impl Sized {', '}']), 'NRQ2002');
  assert.match(missingFor.message, /requires 'for'/);
  assertRange(missingFor, 1, 0, 1, 4);

  const missingInterface = only(source(['module app;', 'impl for Point {', '}']), 'NRQ2002');
  assert.match(missingInterface.message, /interface before 'for'/);

  const missingTarget = only(source(['module app;', 'impl Sized for {', '}']), 'NRQ2002');
  assert.match(missingTarget.message, /target type after 'for'/);

  const genericMissingInterface = only(source(['module app;', 'impl<T> for Point {', '}']), 'NRQ2002');
  assert.match(genericMissingInterface.message, /interface before 'for'/);
});

test('valid impl declarations do not produce declaration diagnostics', () => {
  const text = source([
    'module app;',
    'struct Point { public int x; }',
    'interface Sized { int function size(); }',
    'impl Sized for Point {',
    '    int function size() { return 0; }',
    '}'
  ]);
  assert.deepEqual(analyze(text), []);
});

test('type aliases need an equals sign only when the declaration is terminated', () => {
  const diagnostic = only(source(['module app;', 'type Handle;']), 'NRQ2003');
  assertRange(diagnostic, 1, 5, 1, 11);
  assert.equal(diagnostic.message, "Type alias 'Handle' requires '='.");

  assert.deepEqual(analyze(source(['module app;', 'type Handle = ptr void;'])), []);
  assert.deepEqual(analyze(source(['module app;', 'type Handle'])), []);
  assert.deepEqual(analyze(source(['module app;', 'type Handle', 'struct Point {', '}'])), []);
});

test('duplicate declarations in the same scope report the later declaration', () => {
  const text = source([
    'module app;',
    'int function duplicate() { return 1; }',
    'int function duplicate() { return 2; }',
    'int function main() { return duplicate(); }'
  ]);
  const diagnostics = analyze(text);
  assert.deepEqual(diagnostics.map((diagnostic) => diagnostic.code), ['NRQ2001']);
  assertRange(diagnostics[0], 2, 13, 2, 22);
  assert.equal(diagnostics[0].relatedInformation.length, 1);
  assertRange(diagnostics[0].relatedInformation[0], 1, 13, 1, 22);
});

test('same names in separate scopes and shadowing are not duplicates', () => {
  const text = source([
    'module app;',
    'struct First {',
    '    public int value;',
    '    public int function read() { return self.value; }',
    '}',
    'struct Second {',
    '    public int value;',
    '    public int function read() { return self.value; }',
    '}',
    'int function read() {',
    '    let int value = 1;',
    '    return value;',
    '}'
  ]);
  assert.deepEqual(analyze(text), []);
});

test('duplicate fields and methods are reported in their parent scope', () => {
  const text = source([
    'module app;',
    'class Counter {',
    '    private int count;',
    '    private int count;',
    '    public int function next() { return 0; }',
    '    public int function next() { return 1; }',
    '}'
  ]);
  const diagnostics = analyze(text);
  assert.deepEqual(diagnostics.map((diagnostic) => diagnostic.code), ['NRQ2001', 'NRQ2001']);
  assert.equal(new Set(diagnostics.map((diagnostic) => diagnostic.message)).size, 2);
});

test('duplicate declaration diagnostics are deterministic and not cascading', () => {
  const text = source([
    'module app;',
    'int function duplicate() { return 1; }',
    'int function duplicate() { return 2; }',
    'int function duplicate() { return 3; }'
  ]);
  const diagnostics = analyze(text);
  assert.equal(diagnostics.length, 1);
  assert.match(diagnostics[0].message, /3 declarations/);
});

test('qualified names, imports, aliases and external receivers are not unresolved errors', () => {
  const text = source([
    'module app;',
    'import memory as mem;',
    'import list as external_list;',
    'int function main() {',
    '    let mem.Buffer buffer = mem.allocate(16);',
    '    external_list.push(buffer);',
    '    unknown_receiver.unknown_member();',
    '    return unknown_function();',
    '}'
  ]);
  assert.deepEqual(analyze(text), []);
});

test('self inside class, struct and impl methods is valid', () => {
  const text = source([
    'module app;',
    'struct Point {',
    '    public int x;',
    '    public int function get() { return self.x; }',
    '}',
    'class Counter {',
    '    private int value;',
    '    public int function read() { return self.value; }',
    '}',
    'interface Sized { int function size(); }',
    'impl Sized for Point {',
    '    int function size() { return self.x; }',
    '}'
  ]);
  assert.deepEqual(analyze(text), []);
});

test('self outside a method is reported once per scope', () => {
  const text = source([
    'module app;',
    'int function main() {',
    '    return self.value + self.other;',
    '}',
    'struct Record {',
    '    public int value = self.value;',
    '}'
  ]);
  const diagnostics = analyze(text);
  assert.deepEqual(diagnostics.map((diagnostic) => diagnostic.code), ['NRQ3001', 'NRQ3001']);
  assert.equal(diagnostics[0].range.start.line, 2);
  assert.equal(diagnostics[1].range.start.line, 5);
});

test('self in comments and strings is ignored', () => {
  const text = source([
    'module app;',
    '// self.value',
    'int function main() {',
    '    let string text = "self.value";',
    '    return 0;',
    '}'
  ]);
  assert.deepEqual(analyze(text), []);
});

test('valid incomplete editing states do not invent declaration errors', () => {
  assert.deepEqual(analyze(source(['module app;', 'type Handle'])), []);
  assert.deepEqual(analyze(source(['module app;', 'int function main()'])), []);
  assert.deepEqual(analyze(source(['module app;', 'struct Record'])), []);
  assert.deepEqual(analyze(source(['module app;', 'struct Box<T'])), []);
});

test('malformed and incomplete source is handled without throwing', () => {
  const inputs = [
    '',
    '}}}',
    '[[[[',
    '((((',
    '"',
    "'",
    'module',
    'impl',
    'struct Box<',
    'let int x = "unterminated',
    '/* unclosed comment',
    'module app;\nclass { '
  ];
  for (const input of inputs) {
    assert.doesNotThrow(() => analyze(input), input);
  }
});

test('multiple independent problems are all reported in source order', () => {
  const text = source([
    'module app;',
    'struct {',
    '}',
    'type Handle;',
    'int function duplicate() { return 1; }',
    'int function duplicate() { return 2; }',
    'int function main() { return self.x; }'
  ]);
  const diagnostics = analyze(text);
  assert.deepEqual(diagnostics.map((diagnostic) => diagnostic.code), [
    'NRQ1005',
    'NRQ2003',
    'NRQ2001',
    'NRQ3001'
  ]);
  for (let index = 1; index < diagnostics.length; index += 1) {
    const previous = diagnostics[index - 1].range.start;
    const current = diagnostics[index].range.start;
    assert.ok(current.line > previous.line || (current.line === previous.line && current.character >= previous.character));
  }
});

test('duplicate diagnostics for one underlying issue are suppressed', () => {
  const text = source(['module app;', 'struct Broken {', '    public int value;']);
  const diagnostics = analyze(text);
  assert.equal(diagnostics.length, 1);
  assert.equal(diagnostics[0].code, 'NRQ1001');
});

test('the existing valid fixtures produce no diagnostics', () => {
  const directory = path.join(__dirname, 'fixtures');
  for (const file of fs.readdirSync(directory).filter((name) => name.endsWith('.nrqba'))) {
    const text = fs.readFileSync(path.join(directory, file), 'utf8');
    assert.deepEqual(analyze(text), [], file);
  }
});

test('deeply nested and large documents stay reliable', () => {
  const depth = 600;
  const nested = `${'('.repeat(depth)}0${')'.repeat(depth)};`;
  assert.deepEqual(analyze(`module app;\nint function main() { return ${nested} }`), []);

  const functions = [];
  for (let index = 0; index < 300; index += 1) {
    functions.push(`int function f${index}() { return ${index}; }`);
  }
  const large = source(['module app;', ...functions]);
  assert.deepEqual(analyze(large), []);

  const broken = `${'('.repeat(40)}${'['.repeat(40)}${')'.repeat(40)}`;
  assert.doesNotThrow(() => analyze(`module app;\nint function main() { return ${broken}; }`));
});

test('the diagnostic engine reuses one symbol index per analysis pass', () => {
  const text = source(['module app;', 'int function main() { return 0; }']);
  const first = analyze(text, { documentId: 'file:///one.nrqba' });
  const second = analyze(text, { documentId: 'file:///two.nrqba' });
  assert.deepEqual(first, second);
  assert.ok(buildSymbolIndex(text).records.length > 0);
});

test('CRLF line endings keep diagnostic ranges exact', () => {
  const diagnostic = only('module app;\r\nstruct Broken {\r\n', 'NRQ1001');
  assertRange(diagnostic, 1, 14, 1, 15);
});

test('unclosed impl generics are named as impl declarations', () => {
  const diagnostic = only(source(['module app;', 'impl<T Drop for Point { }']), 'NRQ1006');
  assertRange(diagnostic, 1, 4, 1, 5);
  assert.equal(diagnostic.message, 'Unclosed generic parameter list in impl declaration.');
});

test('nested generic type aliases do not produce structural diagnostics', () => {
  const text = source([
    'module app;',
    'type Entries = list.List<Result<int, string>>;',
    'type Callback = ptr fn(int, string) -> void;'
  ]);
  assert.deepEqual(analyze(text), []);
});

test('delimiters in documentation comments are ignored', () => {
  const text = source([
    '/**',
    ' * { [ ( these belong to the comment',
    ' * } ] )',
    ' */',
    'module app;'
  ]);
  assert.deepEqual(analyze(text), []);
});

test('multiple unclosed openers keep the outer opener as related information', () => {
  const text = source(['module app;', 'int function main() {', '    let int values = [']);
  const diagnostics = analyze(text);
  assert.deepEqual(diagnostics.map((diagnostic) => diagnostic.code), ['NRQ1001']);
  assert.equal(diagnostics[0].range.start.line, 2);
  assert.equal(diagnostics[0].range.start.character, 21);
  assert.equal(diagnostics[0].relatedInformation.length, 1);
  assert.equal(diagnostics[0].relatedInformation[0].range.start.line, 1);
});

test('delimiter helper is usable independently from the full analysis', () => {
  const index = buildSymbolIndex(source(['module app;', 'let int x = [1;']));
  const diagnostics = diagnoseDelimiters(index);
  assert.equal(diagnostics.length, 1);
  assert.equal(diagnostics[0].code, 'NRQ1001');
});
