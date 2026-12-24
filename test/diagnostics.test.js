'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  CATALOG,
  DEFAULT_DIAGNOSTIC_OPTIONS,
  normalizeDiagnosticOptions,
  diagnosticOptionsKey,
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
    'NRQ1007',
    'NRQ1008',
    'NRQ1009',
    'NRQ1010',
    'NRQ1011',
    'NRQ1012',
    'NRQ1013',
    'NRQ1014',
    'NRQ1015',
    'NRQ1016',
    'NRQ1017',
    'NRQ1018',
    'NRQ2001',
    'NRQ2002',
    'NRQ2003',
    'NRQ2014',
    'NRQ2015',
    'NRQ2016',
    'NRQ2017',
    'NRQ2018',
    'NRQ2019',
    'NRQ2020',
    'NRQ2021',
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
  assert.equal(CATALOG.NRQ1007.category, 'structural');
  assert.equal(CATALOG.NRQ1009.severity, 'information');
  assert.equal(CATALOG.NRQ2001.severity, 'error');
  assert.equal(CATALOG.NRQ2014.category, 'declaration');
  assert.equal(CATALOG.NRQ2020.severity, 'warning');
  assert.equal(CATALOG.NRQ2021.severity, 'error');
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

test('unterminated block comments report the comment token range', () => {
  const text = source(['module app;', '/* open', 'still comment']);
  const diagnostic = only(text, 'NRQ1018');
  assertRange(diagnostic, 1, 0, 2, 13);
  assert.equal(diagnostic.message, 'Unterminated block comment.');
  assert.equal(diagnostic.severity, 'error');

  const lone = only(source(['module app;', '/*/']), 'NRQ1018');
  assertRange(lone, 1, 0, 1, 3);

  assert.deepEqual(
    analyze(source([
      'module app;',
      '/**/',
      '/* balanced */',
      '/* outer /* inner */',
      'int function main() { return 0; }'
    ])),
    []
  );
});

test('block comment boundaries ignore strings and keep CRLF ranges exact', () => {
  assert.deepEqual(
    analyze(
      source([
        'module app;',
        'const string OPEN = "/* not a comment";',
        'const string CLOSE = "*/";',
        '/* inline */ int function main() { return 0; }'
      ])
    ),
    []
  );

  const unclosed = only(
    source([
      'module app;',
      '/* comment opens before code',
      'let string text = "unterminated;',
      'int function main() { return ( [ { ; }'
    ]),
    'NRQ1018'
  );
  assertRange(unclosed, 1, 0, 3, 38);

  const crlf = only(
    ['module app;', '/* first line', 'second line'].join('\r\n'),
    'NRQ1018'
  );
  assertRange(crlf, 1, 0, 2, 11);

  const closedCrlf = analyze(
    ['module app;', '/* first', 'second */', 'int function main() { return 0; }'].join('\r\n')
  );
  assert.deepEqual(closedCrlf, []);

  const nestedOpen = '/* open /* nested';
  const unterminatedWithNestedMarker = only(
    source(['module app;', nestedOpen]),
    'NRQ1018'
  );
  assertRange(unterminatedWithNestedMarker, 1, 0, 1, nestedOpen.length);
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

test('function type parameters inside generic lists are not treated as unclosed generics', () => {
  const text = source([
    'module app;',
    'int function apply<const F: fn(int, int) -> int>(int a, int b) {',
    '    return F(a, b);',
    '}',
    'interface Mapper {',
    '    int function map<T>(fn(int) -> int transform);',
    '}',
    'struct Holder<const F: fn(int) -> int> {',
    '    public int value;',
    '}'
  ]);
  assert.deepEqual(analyze(text), []);
});

test('unclosed generic lists before malformed parentheses still report NRQ1006', () => {
  const diagnostic = only(source(['module app;', 'int function f<T(int x) { return 0; }']), 'NRQ1006');
  assertRange(diagnostic, 1, 14, 1, 15);
  assert.equal(diagnostic.message, "Unclosed generic parameter list in 'f'.");
});

test('unclosed impl generics are reported even when visibility precedes impl', () => {
  const text = source(['module app;', 'public impl<T Drop for List<T> {', '}']);
  const diagnostics = analyze(text);
  assert.deepEqual(diagnostics.map((diagnostic) => diagnostic.code), ['NRQ2014', 'NRQ1006']);
  assertRange(diagnostics[0], 1, 0, 1, 6);
  assertRange(diagnostics[1], 1, 11, 1, 12);
  assert.equal(diagnostics[1].message, 'Unclosed generic parameter list in impl declaration.');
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

test('type aliases with nested generic arguments still require an equals sign', () => {
  const diagnostic = only(source(['module app;', 'type Alias Foo<Bar<Baz>>;']), 'NRQ2003');
  assertRange(diagnostic, 1, 5, 1, 10);
  assert.equal(diagnostic.message, "Type alias 'Alias' requires '='.");

  assert.deepEqual(analyze(source(['module app;', 'type Alias = Foo<Bar<Baz>>;'])), []);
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

test('reserved trait declarations report the trait keyword', () => {
  const diagnostic = only(source(['module app;', 'trait Drawable {', '}']), 'NRQ1007');
  assertRange(diagnostic, 1, 0, 1, 5);
  assert.equal(diagnostic.severity, 'error');
  assert.match(diagnostic.message, /reserved/);

  assert.deepEqual(
    analyze(source(['module app;', 'interface Drawable {', '    string function draw();', '}'])),
    []
  );
});

test('conflicting visibility modifiers report the conflicting token with related information', () => {
  const diagnostic = only(
    source(['module app;', 'public private int function value() { return 1; }']),
    'NRQ1008'
  );
  assertRange(diagnostic, 1, 7, 1, 14);
  assert.equal(diagnostic.message, "Conflicting visibility modifiers 'public' and 'private'.");
  assert.equal(diagnostic.relatedInformation.length, 1);
  assertRange(diagnostic.relatedInformation[0], 1, 0, 1, 6);
});

test('duplicate visibility modifiers are informational with related information', () => {
  const diagnostic = only(
    source(['module app;', 'public public int function value() { return 1; }']),
    'NRQ1009'
  );
  assertRange(diagnostic, 1, 7, 1, 13);
  assert.equal(diagnostic.severity, 'information');
  assert.equal(diagnostic.message, "Duplicate visibility modifier 'public'.");
  assert.equal(diagnostic.relatedInformation.length, 1);

  const annotated = source([
    'module app;',
    '@repr(C) public struct Point {',
    '    public int x;',
    '}',
    'public @repr(C) struct Other {',
    '    private int y;',
    '}'
  ]);
  assert.deepEqual(analyze(annotated), []);
});

test('malformed generic parameter lists report the whole generic list', () => {
  const diagnostic = only(
    source(['module app;', 'struct Box<, T> {', '    public T value;', '}']),
    'NRQ1010'
  );
  assertRange(diagnostic, 1, 10, 1, 15);
  assert.match(diagnostic.message, /Malformed generic parameter list in 'Box'/);

  const badConst = only(
    source(['module app;', 'struct Box<const N> {', '    public int value;', '}']),
    'NRQ1010'
  );
  assertRange(badConst, 1, 10, 1, 19);

  assert.deepEqual(
    analyze(source([
      'module app;',
      'struct Box<T, const N: int> {',
      '    public T value;',
      '}',
      'impl<T> Sized<T> for Box<T> {',
      '    int function size() { return 0; }',
      '}'
    ])),
    []
  );
});

test('duplicate generic parameters report the later name and first declaration', () => {
  const diagnostic = only(
    source(['module app;', 'struct Box<T, T> {', '    public T value;', '}']),
    'NRQ1011'
  );
  assertRange(diagnostic, 1, 14, 1, 15);
  assert.equal(diagnostic.message, "Duplicate generic parameter 'T' in 'Box'.");
  assert.equal(diagnostic.relatedInformation.length, 1);
  assertRange(diagnostic.relatedInformation[0], 1, 11, 1, 12);
});

test('missing parameter lists report the function name', () => {
  const diagnostic = only(
    source(['module app;', 'int function broken { return 0; }']),
    'NRQ1012'
  );
  assertRange(diagnostic, 1, 13, 1, 19);
  assert.equal(diagnostic.message, "Function 'broken' is missing a parameter list.");
});

test('empty parameter list segments report the unexpected comma', () => {
  const line = 'int function bad(, int x) { return x; }';
  const diagnostic = only(source(['module app;', line]), 'NRQ1012');
  const comma = line.indexOf(',');
  assertRange(diagnostic, 1, comma, 1, comma + 1);
  assert.equal(diagnostic.message, "Malformed parameter list in 'bad': unexpected ','.");

  const trailingLine = 'int function bad2(int x, ) { return x; }';
  const trailing = analyze(source(['module app;', trailingLine]));
  assert.deepEqual(trailing.map((entry) => entry.code), ['NRQ1012']);
  const comma2 = trailingLine.indexOf(',');
  assertRange(trailing[0], 1, comma2, 1, comma2 + 1);
});

test('duplicate parameter names report the later parameter and first declaration', () => {
  const line = 'int function sum(int value, int value) { return value; }';
  const diagnostic = only(source(['module app;', line]), 'NRQ1013');
  const first = line.indexOf('value');
  const second = line.indexOf('value', first + 1);
  assertRange(diagnostic, 1, second, 1, second + 5);
  assert.equal(diagnostic.message, "Duplicate parameter 'value' in 'sum'.");
  assert.equal(diagnostic.relatedInformation.length, 1);
  assertRange(diagnostic.relatedInformation[0], 1, first, 1, first + 5);

  assert.deepEqual(
    analyze(source([
      'module app;',
      'int function mixed(int a, fn(int, int) -> int cb, int[3] values, ...) { return a; }'
    ])),
    []
  );
});

test('register must precede let or var', () => {
  const diagnostic = only(
    source([
      'module app;',
      'int function main() {',
      '    register int x = 1;',
      '    return x;',
      '}'
    ]),
    'NRQ1014'
  );
  assertRange(diagnostic, 2, 4, 2, 12);
  assert.equal(diagnostic.message, '`register` must be followed by `let` or `var`.');

  assert.deepEqual(
    analyze(source([
      'module app;',
      'int function main() {',
      '    register let int base = 1;',
      '    register var int index = 0;',
      '    return base + index;',
      '}'
    ])),
    []
  );
});

test('mut must immediately follow borrow', () => {
  const diagnostic = only(
    source([
      'module app;',
      'int function main() {',
      '    mut ptr int p = nullptr;',
      '    return 0;',
      '}'
    ]),
    'NRQ1015'
  );
  assertRange(diagnostic, 2, 4, 2, 7);
  assert.equal(diagnostic.message, '`mut` is only valid immediately after `borrow`.');

  assert.deepEqual(
    analyze(source([
      'module app;',
      'void function update(borrow mut ptr int target) { }',
      'void function read(borrow ptr int target) { }'
    ])),
    []
  );
});

test('borrow must qualify ptr or array_view', () => {
  const line = 'void function read(borrow Game g) { }';
  const diagnostic = only(source(['module app;', line]), 'NRQ1016');
  const borrow = line.indexOf('borrow');
  assertRange(diagnostic, 1, borrow, 1, borrow + 6);
  assert.equal(diagnostic.message, '`borrow` must qualify `ptr` or `array_view<T>`.');

  assert.deepEqual(
    analyze(source([
      'module app;',
      'void function view(borrow array_view<int> slice) { }',
      'void function edit(borrow mut source array_view<int> slice) { }',
      'void function read(borrow ptr int value) { }'
    ])),
    []
  );
});

test('conflicting ownership qualifiers report the later qualifier', () => {
  const diagnostic = only(
    source(['module app;', 'owned shared ptr int p = nullptr;']),
    'NRQ1017'
  );
  assertRange(diagnostic, 1, 6, 1, 12);
  assert.equal(diagnostic.message, "Conflicting ownership qualifiers 'owned' and 'shared'.");
  assert.equal(diagnostic.relatedInformation.length, 1);
  assertRange(diagnostic.relatedInformation[0], 1, 0, 1, 5);

  const pointerConflict = only(
    source(['module app;', 'owned ptr owned Node p = nullptr;']),
    'NRQ1017'
  );
  assertRange(pointerConflict, 1, 10, 1, 15);

  assert.deepEqual(
    analyze(source([
      'module app;',
      'struct Node { public int value; }',
      'int function main() {',
      '    var owned ptr Node owned = make_node(3);',
      '    return owned.value;',
      '}'
    ])),
    []
  );
});

test('member names matching qualifier keywords do not trigger qualifier diagnostics', () => {
  const text = source([
    'module app;',
    'int function main() {',
    '    foo.register;',
    '    foo.mut;',
    '    foo.borrow;',
    '    foo.owned;',
    '    foo.borrow owned;',
    '    foo.trait = 1;',
    '    return 0;',
    '}'
  ]);
  assert.deepEqual(analyze(text), []);
});

test('visibility modifiers report misuse at bindings, enum variants, interface methods and impl headers', () => {
  const binding = only(
    source(['module app;', 'void function f() {', '    public let int x = 0;', '}']),
    'NRQ2014'
  );
  assertRange(binding, 2, 4, 2, 10);
  assert.equal(binding.severity, 'error');
  assert.equal(binding.message, 'Visibility modifiers are not allowed on let, var or const declarations.');

  const enumVariant = only(
    source(['module app;', 'enum Shape {', '    public Circle(int)', '}']),
    'NRQ2014'
  );
  assertRange(enumVariant, 2, 4, 2, 10);
  assert.equal(enumVariant.message, 'Visibility modifiers are not allowed on enum variants.');

  const interfaceMethod = only(
    source(['module app;', 'interface Drawable {', '    public string function draw();', '}']),
    'NRQ2014'
  );
  assertRange(interfaceMethod, 2, 4, 2, 10);
  assert.equal(interfaceMethod.message, 'Visibility modifiers are not allowed on interface methods.');

  const implHeader = only(
    source(['module app;', 'struct Point { public int x; }', 'public impl Sized for Point { }']),
    'NRQ2014'
  );
  assertRange(implHeader, 2, 0, 2, 6);
  assert.equal(implHeader.message, 'Visibility modifiers are not allowed on impl declarations.');

  const localDeclaration = only(
    source(['module app;', 'void function f() {', '    public int x = 1;', '}']),
    'NRQ2014'
  );
  assertRange(localDeclaration, 2, 4, 2, 10);
  assert.equal(localDeclaration.message, "Visibility modifier 'public' is not allowed here.");

  const twice = only(
    source(['module app;', 'interface Drawable {', '    public public string function draw();', '}']),
    'NRQ2014'
  );
  assertRange(twice, 2, 4, 2, 10);

  assert.deepEqual(
    analyze(source([
      'module app;',
      'struct Point { public int x = 0; private int y = 1; }',
      'class Counter { public int function next() { return self.value; } private int value = 0; }',
      'struct Box { public int value; }'
    ])),
    []
  );
});

test('interface methods must not have bodies', () => {
  const diagnostic = only(
    source(['module app;', 'interface Drawable {', '    void function draw() { }', '}']),
    'NRQ2015'
  );
  assertRange(diagnostic, 2, 25, 2, 26);
  assert.equal(diagnostic.severity, 'error');
  assert.equal(diagnostic.message, "Interface method 'draw' must not have a body; end it with ';'.");

  assert.deepEqual(
    analyze(source([
      'module app;',
      'interface Drawable {',
      '    string function draw();',
      '    int function size();',
      '}'
    ])),
    []
  );
});

test('non-extern methods in structs, classes and impls require bodies', () => {
  const structMethod = only(
    source(['module app;', 'struct Box {', '    int function size();', '}']),
    'NRQ2016'
  );
  assertRange(structMethod, 2, 23, 2, 24);
  assert.equal(structMethod.severity, 'error');
  assert.equal(structMethod.message, "Method 'size' in struct requires a body.");

  const implMethod = only(
    source(['module app;', 'struct Point { public int x; }', 'impl Sized for Point {', '    int function size();', '}']),
    'NRQ2016'
  );
  assert.equal(implMethod.message, "Method 'size' in impl requires a body.");

  assert.deepEqual(
    analyze(source([
      'module app;',
      'struct Box {',
      '    extern "C" int function size();',
      '    int function count() { return 0; }',
      '}',
      'class Counter {',
      '    int function next() { return 1; }',
      '}'
    ])),
    []
  );
});

test('module and import declarations are restricted to top level', () => {
  const nestedModule = only(
    source(['module app;', 'int function main() {', '    module inside;', '}']),
    'NRQ2017'
  );
  assertRange(nestedModule, 2, 4, 2, 10);
  assert.equal(nestedModule.message, '`module` declarations are only allowed at top level.');

  const nestedImport = only(
    source(['module app;', 'int function main() {', '    import list;', '}']),
    'NRQ2018'
  );
  assertRange(nestedImport, 2, 4, 2, 10);
  assert.equal(nestedImport.message, '`import` declarations are only allowed at top level.');

  const duplicateModule = only(source(['module app;', 'module app;']), 'NRQ2019');
  assertRange(duplicateModule, 1, 0, 1, 6);
  assert.equal(duplicateModule.severity, 'error');
  assert.equal(duplicateModule.message, 'Duplicate module declaration; only one top-level module declaration is allowed.');
  assert.equal(duplicateModule.relatedInformation.length, 1);
  assertRange(duplicateModule.relatedInformation[0], 0, 0, 0, 6);

  const differentlyNamed = only(source(['module app;', 'module other;']), 'NRQ2019');
  assertRange(differentlyNamed, 1, 0, 1, 6);

  const lateImport = only(
    source(['module app;', 'int function helper() { return 0; }', 'import list;']),
    'NRQ2020'
  );
  assertRange(lateImport, 2, 0, 2, 6);
  assert.equal(lateImport.severity, 'warning');
  assert.equal(lateImport.message, 'Imports must appear before top-level declarations.');
  assert.equal(lateImport.relatedInformation.length, 1);
  assertRange(lateImport.relatedInformation[0], 1, 4, 1, 12);

  assert.deepEqual(
    analyze(source([
      'module app;',
      'import list;',
      'int function helper() { return 0; }'
    ])),
    []
  );
});

test('main entry point signature is validated for parameters and return type', () => {
  const parameter = only(
    source(['module app;', 'int function main(int argc) { return 0; }']),
    'NRQ2021'
  );
  assertRange(parameter, 1, 13, 1, 17);
  assert.equal(parameter.severity, 'error');
  assert.equal(parameter.message, "Entry point 'main' must not declare parameters.");

  const returnType = only(
    source(['module app;', 'string function main() { return ""; }']),
    'NRQ2021'
  );
  assertRange(returnType, 1, 0, 1, 6);
  assert.equal(returnType.message, "Entry point 'main' must return 'int' or 'void'.");

  const both = analyze(source(['module app;', 'string function main(int argc) { return ""; }']));
  assert.deepEqual(both.map((diagnostic) => diagnostic.code), ['NRQ2021', 'NRQ2021']);

  assert.deepEqual(
    analyze(source([
      'module app;',
      'int function main() { return 0; }',
      'void function main_two() { }',
      'void function run() { }'
    ])),
    []
  );
  assert.deepEqual(
    analyze(source(['module app;', 'extern "C" void function main(int argc);'])),
    []
  );
  assert.deepEqual(
    analyze(source(['module app;', 'void function main() { }'])),
    []
  );
});

test('diagnostic options normalize defaults, categories and information filtering', () => {
  assert.ok(Object.isFrozen(DEFAULT_DIAGNOSTIC_OPTIONS));
  assert.deepEqual(normalizeDiagnosticOptions(undefined), DEFAULT_DIAGNOSTIC_OPTIONS);
  assert.deepEqual(normalizeDiagnosticOptions(null), DEFAULT_DIAGNOSTIC_OPTIONS);
  assert.deepEqual(
    normalizeDiagnosticOptions({ enabled: false, structural: false, declaration: false, reference: false, showInformation: false }),
    { enabled: false, structural: false, declaration: false, reference: false, showInformation: false }
  );
  assert.deepEqual(
    normalizeDiagnosticOptions({ enabled: 'no', structural: 0, bogus: true }),
    DEFAULT_DIAGNOSTIC_OPTIONS
  );
  assert.equal(diagnosticOptionsKey(undefined), '11111');
  assert.equal(diagnosticOptionsKey({ structural: false }), '10111');
  assert.equal(diagnosticOptionsKey({ structural: false, bogus: true }), '10111');

  const text = source([
    'module app;',
    'public public int function value() { return 1; }',
    'int function dup() { return 1; }',
    'int function dup() { return 2; }',
    'int function main(int argc) { return self.value; }',
    'struct Broken {'
  ]);
  const codesFor = (options) => analyze(text, options).map((diagnostic) => diagnostic.code);

  assert.deepEqual(codesFor(), ['NRQ1009', 'NRQ2001', 'NRQ2021', 'NRQ3001', 'NRQ1001']);
  assert.deepEqual(codesFor({ structural: false }), ['NRQ2001', 'NRQ2021', 'NRQ3001']);
  assert.deepEqual(codesFor({ declaration: false }), ['NRQ1009', 'NRQ3001', 'NRQ1001']);
  assert.deepEqual(codesFor({ reference: false }), ['NRQ1009', 'NRQ2001', 'NRQ2021', 'NRQ1001']);
  assert.deepEqual(codesFor({ showInformation: false }), ['NRQ2001', 'NRQ2021', 'NRQ3001', 'NRQ1001']);
  assert.deepEqual(codesFor({ enabled: false }), []);
  assert.deepEqual(codesFor({ structural: false, declaration: false }), ['NRQ3001']);
  assert.deepEqual(codesFor({ structural: false, declaration: false, reference: false }), []);
  assert.deepEqual(codesFor({ enabled: false, structural: true, declaration: true, reference: true }), []);

  const options = { structural: false };
  analyze(text, options);
  assert.deepEqual(options, { structural: false });
});

test('declaration rules tolerate incomplete editing input without inventing errors', () => {
  const incomplete = source([
    'module app;',
    'int function main(',
    'struct Box {',
    '    int function size(',
    'interface Drawable {',
    '    void function draw(',
    'import list;'
  ]);
  const diagnostics = analyze(incomplete);
  assert.ok(diagnostics.every((diagnostic) => diagnostic.code !== 'NRQ2015'));
  assert.ok(diagnostics.every((diagnostic) => diagnostic.code !== 'NRQ2016'));
  assert.ok(diagnostics.every((diagnostic) => diagnostic.code !== 'NRQ2021'));
});
