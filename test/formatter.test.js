'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  DEFAULT_OPTIONS,
  normalizeFormatOptions,
  formatDocument,
  formatRange,
  formatOnType,
  indentText
} = require('../src/formatter');

const fixtureDir = path.join(__dirname, 'fixtures', 'editor');

test('format options normalize defaults and clamp user values', () => {
  assert.deepEqual(DEFAULT_OPTIONS, { indentWidth: 4, useTabs: false });
  assert.equal(Object.isFrozen(DEFAULT_OPTIONS), true);
  assert.deepEqual(normalizeFormatOptions(), { indentWidth: 4, useTabs: false });
  assert.deepEqual(normalizeFormatOptions(null), { indentWidth: 4, useTabs: false });
  assert.deepEqual(normalizeFormatOptions({ indentWidth: 2, useTabs: true }), {
    indentWidth: 2,
    useTabs: true
  });
  assert.deepEqual(normalizeFormatOptions({ indentWidth: 0 }), { indentWidth: 1, useTabs: false });
  assert.deepEqual(normalizeFormatOptions({ indentWidth: -5 }), { indentWidth: 1, useTabs: false });
  assert.deepEqual(normalizeFormatOptions({ indentWidth: 99 }), { indentWidth: 8, useTabs: false });
  assert.deepEqual(normalizeFormatOptions({ indentWidth: 2.5 }), { indentWidth: 4, useTabs: false });
  assert.deepEqual(normalizeFormatOptions({ indentWidth: '4', useTabs: 'yes' }), {
    indentWidth: 4,
    useTabs: false
  });
  assert.equal(indentText(0, { indentWidth: 4, useTabs: false }), '');
  assert.equal(indentText(2, { indentWidth: 4, useTabs: false }), '        ');
  assert.equal(indentText(2, { indentWidth: 4, useTabs: true }), '\t\t');
  assert.equal(indentText(1, { indentWidth: 2, useTabs: false }), '  ');
});

test('fixture document formats to its expected snapshot and is idempotent', () => {
  const source = fs.readFileSync(path.join(fixtureDir, 'editor_formatting.nrqba'), 'utf8');
  const expected = fs.readFileSync(path.join(fixtureDir, 'editor_formatting.expected.nrqba'), 'utf8');
  const formatted = formatDocument(source);
  assert.equal(formatted, expected);
  assert.equal(formatDocument(formatted), formatted);
  assert.equal(formatDocument(formatted, { indentWidth: 2 }), formatDocument(formatted, { indentWidth: 2 }));
  assert.match(formatted, /struct Pair<A, B> \{/);
  assert.match(formatted, /list\.List<Pair<int, string>> pairs = list\.list_new<Pair<int, string>>\(2\);/);
  assert.match(formatted, /let int shifted = 1 << 2;/);
  assert.match(formatted, /let int negated = -shifted;/);
  assert.match(formatted, /let ptr int address = &shifted;/);
  assert.match(formatted, /\/\/ keep   this   comment/);
  assert.match(formatted, /let string label = "a  ,  b";/);
  assert.match(formatted, /T function identity<T>\(T value\) where T: Sized \{/);
  assert.ok(formatted.endsWith('\n'));
});

test('formatter preserves literals, comments, generics, shifts and unary operators', () => {
  const text = [
    'module m;',
    '// top   comment',
    '/* block',
    '   keep   spaces',
    '*/',
    'int function f() { // trailing   note',
    '  let string s = "a  b , { } => == ;";',
    "  let char c = '}';",
    '  /* inline */  return 1;',
    '}',
    'struct Pair<A, B> {',
    '  public A first;',
    '  public B second;',
    '}',
    'int function g() {',
    '  let list.List<Pair<int, string>> items = list.list_new<Pair<int, string>>(4);',
    '  if (items != nullptr) { return 0; }',
    '  let int shifted = 1 << 2;',
    '  let int negated = -shifted;',
    '  let ptr int address = &shifted;',
    '  return shifted;',
    '}'
  ].join('\n');
  const formatted = formatDocument(text);
  assert.match(formatted, /\/\/ top   comment/);
  assert.match(formatted, /   keep   spaces/);
  assert.match(formatted, /int function f\(\) \{ \/\/ trailing   note/);
  assert.match(formatted, /let string s = "a  b , \{ \} => == ;";/);
  assert.match(formatted, /let char c = '\}';/);
  assert.match(formatted, /\/\* inline \*\/ return 1;/);
  assert.match(formatted, /public A first;/);
  assert.match(formatted, /list\.List<Pair<int, string>> items = list\.list_new<Pair<int, string>>\(4\);/);
  assert.match(formatted, /if \(items != nullptr\) \{ return 0; \}/);
  assert.match(formatted, /1 << 2/);
  assert.match(formatted, /-shifted/);
  assert.match(formatted, /&shifted/);
  assert.equal(formatDocument(formatted), formatted);
});

test('ternary spacing is left conservative instead of guessed', () => {
  const compact = 'module m;\nint function f(int a, int b) { return a > b?a:b; }\n';
  const spaced = 'module m;\nint function f(int a, int b) { return a > b ? a : b; }\n';
  const compactFormatted = formatDocument(compact);
  const spacedFormatted = formatDocument(spaced);
  assert.match(compactFormatted, /return a > b\?a:b;/);
  assert.equal(formatDocument(compactFormatted), compactFormatted);
  assert.match(spacedFormatted, /return a > b \? a : b;/);
  assert.equal(formatDocument(spacedFormatted), spacedFormatted);
});

test('formatter preserves CRLF line endings and applies indentation options', () => {
  const source = 'module m;\r\nint function f(){\r\nreturn 1;\r\n}\r\n';
  const formatted = formatDocument(source);
  assert.equal(formatted, 'module m;\r\nint function f() {\r\n    return 1;\r\n}\r\n');
  assert.equal(formatDocument(formatted), formatted);
  assert.equal(formatted.replace(/\r\n/g, '').includes('\n'), false);

  assert.equal(
    formatDocument('int function f(){\nreturn 1;\n}', { indentWidth: 2 }),
    'int function f() {\n  return 1;\n}'
  );
  assert.equal(
    formatDocument('int function f(){\nreturn 1;\n}', { useTabs: true }),
    'int function f() {\n\treturn 1;\n}'
  );
  assert.equal(
    formatDocument('int function f(){\nreturn 1;\n}', { indentWidth: 0 }),
    'int function f() {\n return 1;\n}'
  );
  assert.equal(
    formatDocument('int function f(){\nreturn 1;\n}', { indentWidth: 99 }),
    'int function f() {\n        return 1;\n}'
  );
});

test('blank lines and trailing whitespace are normalized without adding statements', () => {
  const text = 'module m;   \n   \nint x = 1;  \n';
  assert.equal(formatDocument(text), 'module m;\n\nint x = 1;\n');

  const missingSemicolon = 'module m;\nint function f() {\n    return 1\n}\n';
  const formatted = formatDocument(missingSemicolon);
  assert.equal(formatted, missingSemicolon);
  assert.equal(formatted.includes(';'), missingSemicolon.includes(';'));
});

test('continuation lines inside parentheses indent relative to the open line', () => {
  const text = [
    'module m;',
    'int function f(){',
    'let int x = add(1,',
    '2);',
    'return x;',
    '}'
  ].join('\n');
  const formatted = formatDocument(text);
  assert.equal(
    formatted,
    [
      'module m;',
      'int function f() {',
      '    let int x = add(1,',
      '        2);',
      '    return x;',
      '}'
    ].join('\n')
  );
  assert.equal(formatDocument(formatted), formatted);
});

test('range formatting edits only the requested lines', () => {
  const text = [
    'module m;', // 0
    'int function a(){', // 1
    'return 1;', // 2
    '}', // 3
    'int function b(){', // 4
    'if(true){', // 5
    'return 2;', // 6
    '  }', // 7
    'return 3;', // 8
    '}', // 9
    'int function c(){', // 10
    'return 4;', // 11
    '}' // 12
  ].join('\n');
  const sourceLines = text.split('\n');

  const partial = formatRange(text, { start: { line: 4, character: 0 }, end: { line: 7, character: 0 } });
  const partialLines = partial.split('\n');
  assert.equal(partialLines.length, sourceLines.length);
  for (const line of [0, 1, 2, 3, 7, 8, 9, 10, 11, 12]) {
    assert.equal(partialLines[line], sourceLines[line], `line ${line} must stay untouched`);
  }
  assert.equal(partialLines[4], 'int function b() {');
  assert.equal(partialLines[5], '    if (true) {');
  assert.equal(partialLines[6], '        return 2;');

  const exclusiveEnd = formatRange(text, { start: { line: 4, character: 0 }, end: { line: 6, character: 0 } });
  const exclusiveLines = exclusiveEnd.split('\n');
  assert.equal(exclusiveLines[4], 'int function b() {');
  assert.equal(exclusiveLines[5], '    if (true) {');
  assert.equal(exclusiveLines[6], sourceLines[6]);
  assert.equal(exclusiveLines[7], sourceLines[7]);

  const whole = formatRange(text, { start: { line: 0, character: 0 }, end: { line: 12, character: 1 } });
  assert.equal(whole, formatDocument(text));

  const crlf = 'module m;\r\nint function f(){\r\nreturn 1;\r\n}\r\n';
  const crlfRange = formatRange(crlf, { start: { line: 1, character: 0 }, end: { line: 2, character: 9 } });
  assert.equal(crlfRange, 'module m;\r\nint function f() {\r\n    return 1;\r\n}\r\n');

  const noRange = formatRange(text);
  assert.equal(noRange, formatDocument(text));
});

test('on-type formatting handles closing braces and newlines only', () => {
  const text = 'int function f() {\n    if (true) {\nreturn 1;\n}\n}';
  const braceEdit = formatOnType(text, { line: 3, character: 0 }, '}');
  assert.deepEqual(braceEdit, [
    {
      range: { start: { line: 3, character: 0 }, end: { line: 3, character: 1 } },
      newText: '    }'
    }
  ]);

  const newlineEdit = formatOnType(text, { line: 3, character: 0 }, '\n');
  assert.deepEqual(newlineEdit, braceEdit);

  assert.deepEqual(formatOnType(text, { line: 3, character: 0 }, ';'), []);
  assert.deepEqual(formatOnType(text, { line: 3, character: 0 }, 'x'), []);
  assert.deepEqual(formatOnType(text, { line: 2, character: 0 }, '}'), [
    {
      range: { start: { line: 2, character: 0 }, end: { line: 2, character: 9 } },
      newText: '        return 1;'
    }
  ]);
  assert.deepEqual(formatOnType(text, { line: 1, character: 4 }, '}'), []);
  assert.deepEqual(formatOnType(text, { line: 3, character: 0 }, '}', { useTabs: true }), [
    {
      range: { start: { line: 3, character: 0 }, end: { line: 3, character: 1 } },
      newText: '\t}'
    }
  ]);

  const crlf = 'int function f() {\r\nreturn 1;\r\n}\r\n';
  assert.deepEqual(formatOnType(crlf, { line: 1, character: 0 }, '\n'), [
    {
      range: { start: { line: 1, character: 0 }, end: { line: 1, character: 10 } },
      newText: '    return 1;'
    }
  ]);
});

test('structurally unsafe documents are returned untouched by every entry point', () => {
  const cases = [
    'module m;\nint function f( {\nreturn 1;\n',
    'module m;\nint function f() {\n    return 1;\n',
    'module m;\nlet int x = "unterminated\nreturn 1;\n',
    "module m;\nlet char c = 'a;\n",
    'module m;\n/* unclosed\nint x = 1;\n',
    'module m;\n}\nint function f() {\nreturn 1;\n}\n',
    'module m;\nlet int x = [1, 2;\n'
  ];
  for (const text of cases) {
    assert.equal(formatDocument(text), text);
    assert.equal(formatRange(text, { start: { line: 0, character: 0 }, end: { line: 99, character: 0 } }), text);
    assert.deepEqual(formatOnType(text, { line: 0, character: 0 }, '\n'), []);
  }
});

test('empty and trivial documents format safely', () => {
  assert.equal(formatDocument(''), '');
  assert.equal(formatDocument('\n'), '\n');
  assert.equal(formatDocument('module m;'), 'module m;');
  assert.equal(formatDocument('module m;'), formatDocument(formatDocument('module m;')));
  assert.equal(formatRange('', { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }), '');
  assert.deepEqual(formatOnType('', { line: 0, character: 0 }, '}'), []);
});
