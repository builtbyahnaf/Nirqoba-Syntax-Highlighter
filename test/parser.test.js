'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { tokenize, parseDocument, parseSymbols, maskSource } = require('../src/parser');

function names(symbols) {
  return symbols.map((symbol) => symbol.name);
}

function find(symbols, name) {
  for (const symbol of symbols) {
    if (symbol.name === name) {
      return symbol;
    }
    const nested = find(symbol.children, name);
    if (nested) {
      return nested;
    }
  }
  return undefined;
}

test('tokenizer records types, offsets, lines and columns', () => {
  const text = [
    'module demo;',
    '// struct Ghost { int x; }',
    'let string s = "struct Ghost { }";',
    "let char c = '}';",
    'struct Real {'
  ].join('\n');

  const tokens = tokenize(text);
  const moduleToken = tokens.find((token) => token.value === 'module');
  const stringToken = tokens.find((token) => token.value === '"struct Ghost { }"');
  const charToken = tokens.find((token) => token.value === "'}'");
  const realToken = tokens.find((token) => token.value === 'Real');

  assert.equal(moduleToken.type, 'keyword');
  assert.equal(moduleToken.line, 0);
  assert.equal(moduleToken.column, 0);
  assert.equal(text.slice(moduleToken.start, moduleToken.end), 'module');

  assert.equal(stringToken.type, 'string');
  assert.equal(charToken.type, 'char');
  assert.equal(realToken.line, 4);
  assert.equal(realToken.column, 7);

  const comment = tokens.find((token) => token.value.startsWith('// struct Ghost'));
  assert.equal(comment.type, 'comment');
  assert.equal(comment.endLine, 1);
});

test('comments, strings and characters cannot create declarations', () => {
  const text = [
    'module masked;',
    '// struct Fake { public int ghost; }',
    '/* class Phantom { } */',
    'let string s = "enum Ghost { A, B }";',
    "let char brace = '}';",
    'struct Real { public int value; }'
  ].join('\n');

  const symbols = parseSymbols(text);
  assert.deepEqual(names(symbols), ['masked', 'Real']);
  assert.equal(find(symbols, 'Real').children[0].name, 'value');

  const masked = maskSource(text);
  assert.equal(masked.length, text.length);
  assert.equal(masked.split('\n').length, text.split('\n').length);
  assert.ok(!masked.includes('Ghost'));
  assert.ok(masked.includes('struct Real'));
});

test('hierarchy covers multiline declarations, methods, fields and variants', () => {
  const text = [
    'module shapes;',
    '',
    'struct Box<T> {',
    '    public list.List<Result<int, string>> items;',
    '    public T value;',
    '}',
    '',
    'enum Shape {',
    '    Circle(int radius),',
    '    Rect(int width, int height),',
    '    Point',
    '}',
    '',
    'interface Sized {',
    '    int function size();',
    '}',
    '',
    'impl std.Sized for Box<int> {',
    '    int function size() {',
    '        return 1;',
    '    }',
    '}',
    '',
    'int function area(',
    '    Shape shape,',
    '    int scale',
    ') {',
    '    return 0;',
    '}'
  ].join('\n');

  const symbols = parseSymbols(text);
  const box = find(symbols, 'Box');
  const shape = find(symbols, 'Shape');
  const impl = find(symbols, 'std.Sized for Box<int>');
  const area = find(symbols, 'area');

  assert.ok(box);
  assert.deepEqual(box.children.filter((child) => child.kind === 'field').map((child) => child.name), [
    'items',
    'value'
  ]);
  assert.deepEqual(shape.children.map((child) => child.name), ['Circle', 'Rect', 'Point']);
  assert.ok(shape.children.every((child) => child.kind === 'variant'));
  assert.ok(impl);
  assert.ok(impl.children.some((child) => child.name === 'size' && child.kind === 'method'));
  assert.ok(area);
  assert.equal(area.kind, 'function');
  assert.equal(area.start.line, 23);

  for (const symbol of [box, shape, impl, area]) {
    assert.ok(symbol.endOffset > symbol.startOffset);
    assert.ok(symbol.selection.start.line >= symbol.start.line);
    assert.ok(symbol.selection.start.character >= 0);
  }

  const boxLine = text.split('\n')[2];
  assert.equal(boxLine.slice(box.selection.start.character, box.selection.end.character), 'Box');
  const areaLine = text.split('\n')[area.selection.start.line];
  assert.equal(areaLine.slice(area.selection.start.character, area.selection.end.character), 'area');
});

test('unusual whitespace and comments between tokens keep declarations intact', () => {
  const text = [
    'module',
    '\tspaced',
    ';',
    '',
    'struct /* layout */',
    '\tPoint',
    '{',
    '\tpublic\tint\n\tx\n\t;',
    '}',
    '',
    'int',
    'function\narea',
    '(',
    '\tShape\ts',
    ')',
    '{',
    '\treturn\t0;',
    '}'
  ].join('\n');

  const symbols = parseSymbols(text);
  const point = find(symbols, 'Point');
  const area = find(symbols, 'area');

  assert.ok(point);
  assert.equal(point.kind, 'struct');
  assert.ok(point.children.some((child) => child.name === 'x' && child.kind === 'field'));
  assert.ok(area);
  assert.equal(area.kind, 'function');
});

test('nested declarations keep their syntactic parents', () => {
  const text = [
    'module nested;',
    'int function outer() {',
    '    struct Inner { public int value; }',
    '    int function inner() {',
    '        return 1;',
    '    }',
    '    return inner();',
    '}'
  ].join('\n');

  const symbols = parseSymbols(text);
  const outer = find(symbols, 'outer');
  const inner = find(symbols, 'Inner');
  const innerFunction = find(symbols, 'inner');

  assert.ok(outer);
  assert.ok(inner);
  assert.equal(inner.kind, 'struct');
  assert.ok(outer.children.some((child) => child.name === 'Inner'));
  assert.ok(outer.children.some((child) => child.name === 'inner'));
  assert.equal(innerFunction.kind, 'function');
  assert.ok(inner.children.some((child) => child.name === 'value' && child.kind === 'field'));
});

test('malformed input is parsed without throwing or inventing symbols', () => {
  const cases = [
    '',
    '   \n\t\n',
    '}',
    'int function broken(',
    'int function broken() {',
    'struct Box<T {',
    'struct Box { public int value',
    'let string s = "unterminated',
    'let char c = \'',
    '/* unclosed comment',
    'int function f() {\n    if (true) {\n',
    'struct A { int x; }\nint function f()',
    'function no_return_type() {}',
    'impl Broken for',
    '[({<'
  ];

  for (const text of cases) {
    assert.doesNotThrow(() => parseSymbols(text), JSON.stringify(text));
  }

  const recovered = parseSymbols('struct Box {\n    public int value;\nint function f() {\n    return 0;\n}');
  assert.ok(find(recovered, 'Box'));
  assert.ok(find(recovered, 'f'));

  assert.equal(find(parseSymbols('let string s = "unterminated'), undefined), undefined);
  assert.deepEqual(parseSymbols('// struct Ghost {\n'), []);
});

test('unclosed and unexpected delimiters do not duplicate symbols', () => {
  const text = [
    'module malformed;',
    'struct A {',
    '    int x;',
    '    int function method(',
    '}',
    'int function after() {',
    '    return 0;',
    '}'
  ].join('\n');

  const symbols = parseSymbols(text);
  const all = [];

  const visit = (list) => {
    for (const symbol of list) {
      all.push(symbol.name);
      visit(symbol.children);
    }
  };
  visit(symbols);

  assert.equal(all.filter((name) => name === 'A').length, 1);
  assert.equal(all.filter((name) => name === 'after').length, 1);
  assert.ok(all.includes('method'));
  assert.doesNotThrow(() => JSON.stringify(symbols));
});

test('nested braces inside methods do not create phantom fields', () => {
  const text = [
    'module nested;',
    'class Counter {',
    '    private int count;',
    '    public int function next() {',
    '        if (self.count > 0) {',
    '            self.count = 0;',
    '        }',
    '        return self.count;',
    '    }',
    '}'
  ].join('\n');
  const symbols = parseSymbols(text);
  const counter = find(symbols, 'Counter');

  assert.ok(counter);
  assert.deepEqual(names(counter.children), ['count', 'next']);
});

test('deeply nested and large files stay responsive', () => {
  const depth = 600;
  const deep = `int function deep() {\n${'{'.repeat(depth)}\n${'}'.repeat(depth)}\n}`;
  let started = process.hrtime.bigint();
  const deepSymbols = parseSymbols(deep);
  let elapsed = Number(process.hrtime.bigint() - started) / 1e6;

  assert.ok(find(deepSymbols, 'deep'));
  assert.ok(elapsed < 2000, `deep input took ${elapsed.toFixed(0)} ms`);

  const parts = ['module large;'];
  for (let index = 0; index < 400; index += 1) {
    parts.push(`struct Item${index} { public int value; }`);
    parts.push(`int function compute_${index}(int input) {`);
    parts.push(`    return input + ${index};`);
    parts.push('}');
  }
  const large = parts.join('\n');

  started = process.hrtime.bigint();
  const largeSymbols = parseSymbols(large);
  elapsed = Number(process.hrtime.bigint() - started) / 1e6;

  assert.equal(largeSymbols.length, 1 + 400 * 2);
  assert.ok(find(largeSymbols, 'compute_399'));
  assert.ok(elapsed < 5000, `large input took ${elapsed.toFixed(0)} ms`);
  assert.ok(large.split('\n').length > 1000);
});

test('bracket matching recovers without pairing across a mismatched closer', () => {
  const text = [
    'module mismatch;',
    'int function f() { let int x = ([)]; }',
    'int function g() { return 1; }'
  ].join('\n');
  const parsed = parseDocument(text);
  const values = (index) => parsed.codeTokens[index].value;
  const pairs = [...parsed.bracketMatches.entries()]
    .filter(([open, close]) => open < close)
    .map(([open, close]) => `${values(open)}${values(close)}`)
    .sort();

  assert.ok(pairs.includes('()'));
  assert.ok(pairs.includes('{}'));
  const functions = parsed.symbols.map((symbol) => symbol.name);
  assert.deepEqual(functions, ['mismatch', 'f', 'g']);

  // The inner '(' before '[' pairs with the ')' and the outer function braces stay paired.
  const openParen = parsed.codeTokens.findIndex((token, index) => index > 7 && token.value === '(');
  const closeParen = parsed.codeTokens.findIndex((token, index) => index > openParen && token.value === ')');
  assert.equal(parsed.bracketMatches.get(openParen), closeParen);

  const openBrace = parsed.codeTokens.findIndex((token) => token.value === '{');
  const closeBrace = parsed.codeTokens.findIndex((token, index) => index > openBrace && token.value === '}'
    && parsed.bracketMatches.get(openBrace) === index);
  assert.ok(closeBrace > openBrace);
});

test('deeply nested struct declarations parse without stack overflow', () => {
  const depth = 4000;
  const parts = ['module deep;'];
  for (let level = 0; level < depth; level += 1) {
    parts.push(`struct S${level} {`);
  }
  parts.push('public int value;');
  for (let level = 0; level < depth; level += 1) {
    parts.push('}');
  }
  const text = parts.join('\n');

  let symbols;
  assert.doesNotThrow(() => {
    symbols = parseSymbols(text);
  });
  assert.equal(symbols.length, 2);
  const top = find(symbols, 'S0');
  assert.ok(top);
  let current = top;
  for (let level = 1; level < depth; level += 1) {
    assert.equal(current.children.length, 1);
    current = current.children[0];
    assert.equal(current.name, `S${level}`);
  }
  assert.ok(current.children.some((child) => child.name === 'value'));
});
