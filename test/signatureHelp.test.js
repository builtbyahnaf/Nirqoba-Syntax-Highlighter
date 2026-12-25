'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSymbolIndex } = require('../src/symbolIndex');
const { getSignatureHelp, parseSignatureText } = require('../src/signatureHelp');
const { findDocumentation, memberEntries } = require('../src/languageData');

function positionAfter(text, needle, occurrence = 0) {
  let position = -1;
  for (let count = 0; count <= occurrence; count += 1) {
    position = text.indexOf(needle, position + 1);
  }
  assert.notEqual(position, -1, `missing needle: ${needle}`);
  return position + needle.length;
}

function helpAt(text, needle, occurrence = 0) {
  const index = buildSymbolIndex(text);
  return getSignatureHelp(index, positionAfter(text, needle, occurrence));
}

const userSource = [
  'module sig;',
  'import list;',
  'struct Envelope<T> {',
  '    public T value;',
  '    public int function current(int scale) { return scale; }',
  '    public static int function zero() { return 0; }',
  '    public int function pair(int left, int right) { return left + right; }',
  '}',
  'int function add(int a, int b) { return a + b; }',
  'int function nothing() { return 0; }',
  'T function identity<T>(T value) { return value; }',
  'int function main() {',
  '    let Envelope<int> item = Envelope<int> { value: 1 };',
  '    let int direct = add(1, ',
  '    let int nested = add(1, add(2, 3), ',
  '    let int inner = add(1, add(2, ',
  '    let int zero = nothing(',
  '    let int gen = identity<int>(',
  '    let int stat = Envelope.zero(',
  '    let int pair = Envelope.pair(1, ',
  '    let int builtin = list.list_new<int>(',
  '    let int printed = print(',
  '    let int absent = missing(1, ',
  '    let int local = item.current(',
  '    return direct;',
  '}'
].join('\n');

test('parseSignatureText keeps nested generics, function types and unclosed signatures', () => {
  assert.equal(parseSignatureText(''), undefined);
  assert.equal(parseSignatureText(undefined), undefined);
  assert.deepEqual(parseSignatureText('weird'), { label: 'weird', parameters: [] });
  assert.deepEqual(parseSignatureText('int foo(int a, int b'), {
    label: 'int foo(int a, int b',
    parameters: [{ label: 'int a' }, { label: 'int b' }]
  });
  const parsed = parseSignatureText(
    'int function foo(List<Pair<int, string>> items, fn(int, int) -> int cb, int last)'
  );
  assert.equal(parsed.label, 'int function foo(List<Pair<int, string>> items, fn(int, int) -> int cb, int last)');
  assert.deepEqual(parsed.parameters, [
    { label: 'List<Pair<int, string>> items' },
    { label: 'fn(int, int) -> int cb' },
    { label: 'int last' }
  ]);
  assert.deepEqual(parseSignatureText('fn foo(int a,)'), {
    label: 'fn foo(int a,)',
    parameters: [{ label: 'int a' }]
  });
  assert.deepEqual(parseSignatureText('fn empty()'), {
    label: 'fn empty()',
    parameters: []
  });
});

test('signature help resolves document functions and tracks the active parameter', () => {
  const direct = helpAt(userSource, 'let int direct = add(1, ');
  assert.equal(direct.activeSignature, 0);
  assert.equal(direct.activeParameter, 1);
  assert.equal(direct.signatures.length, 1);
  assert.equal(direct.signatures[0].label, 'int function add(int a, int b)');
  assert.deepEqual(direct.signatures[0].parameters, [
    { label: 'int a', documentation: undefined },
    { label: 'int b', documentation: undefined }
  ]);
  assert.equal(direct.signatures[0].documentation, undefined);

  const nestedOuter = helpAt(userSource, 'let int nested = add(1, add(2, 3), ');
  assert.equal(nestedOuter.signatures[0].label, 'int function add(int a, int b)');
  assert.equal(nestedOuter.activeParameter, 1);

  const nestedInner = helpAt(userSource, 'add(1, add(2, ');
  assert.equal(nestedInner.signatures[0].label, 'int function add(int a, int b)');
  assert.equal(nestedInner.activeParameter, 1);

  const generic = helpAt(userSource, 'let int gen = identity<int>(');
  assert.equal(generic.signatures[0].label, 'T function identity<T>(T value)');
  assert.deepEqual(generic.signatures[0].parameters, [{ label: 'T value', documentation: undefined }]);
  assert.equal(generic.activeParameter, 0);

  const zeroParam = helpAt(userSource, 'let int zero = nothing(');
  assert.equal(zeroParam.signatures[0].label, 'int function nothing()');
  assert.deepEqual(zeroParam.signatures[0].parameters, []);
  assert.equal(zeroParam.activeParameter, 0);

  const betweenParens = helpAt(
    'module s;\nint function nothing() { return 0; }\nint function main() {\n    let int x = nothing();\n}\n',
    'nothing(',
    1
  );
  assert.equal(betweenParens.signatures[0].label, 'int function nothing()');

  const completeCall = [
    'module complete;',
    'int function add(int a, int b) { return a + b; }',
    'int function main() {',
    '    let int x = add(1, 2);',
    '}'
  ].join('\n');
  assert.equal(helpAt(completeCall, 'add(1, ').activeParameter, 1);
  assert.equal(helpAt(completeCall, 'add(1, 2);'), undefined);

  const atDeclaration = helpAt(userSource, 'int function add(');
  assert.equal(atDeclaration.signatures[0].label, 'int function add(int a, int b)');
});

test('signature help resolves self and type-qualified methods only when unique', () => {
  const direct = helpAt(userSource, 'let int stat = Envelope.zero(');
  assert.equal(direct.signatures[0].label, 'public static int function zero()');
  assert.deepEqual(direct.signatures[0].parameters, []);

  const instance = helpAt(userSource, 'let int pair = Envelope.pair(1, ');
  assert.equal(instance.signatures[0].label, 'public int function pair(int left, int right)');
  assert.deepEqual(instance.signatures[0].parameters.map((parameter) => parameter.label), [
    'int left',
    'int right'
  ]);
  assert.equal(instance.activeParameter, 1);

  const localReceiver = helpAt(userSource, 'let int local = item.current(');
  assert.equal(localReceiver.signatures[0].label, 'public int function current(int scale)');
  assert.deepEqual(localReceiver.signatures[0].parameters, [
    { label: 'int scale', documentation: undefined }
  ]);
  assert.equal(localReceiver.signatures[0].documentation, undefined);
  assert.equal(localReceiver.activeParameter, 0);

  const implSource = [
    'module implsig;',
    'struct Box { public int value; }',
    'impl Show for Box {',
    '    public int function one() { return 1; }',
    '    public int function scale(int factor, int offset) { return factor + offset; }',
    '    public int function run() {',
    '        let int a = self.one(',
    '        let int b = self.scale(2, ',
    '        let int c = self.missing(',
    '        return a + b;',
    '    }',
    '}'
  ].join('\n');

  const selfZero = helpAt(implSource, 'let int a = self.one(');
  assert.equal(selfZero.signatures[0].label, 'public int function one()');
  assert.deepEqual(selfZero.signatures[0].parameters, []);

  const selfScale = helpAt(implSource, 'let int b = self.scale(2, ');
  assert.equal(selfScale.signatures[0].label, 'public int function scale(int factor, int offset)');
  assert.equal(selfScale.activeParameter, 1);

  const selfMissing = helpAt(implSource, 'let int c = self.missing(');
  assert.equal(selfMissing, undefined);
});

test('signature help resolves typed, inferred and chained local receivers conservatively', () => {
  const source = [
    'module localsig;',
    'import list;',
    'struct Point {',
    '    public int x;',
    '    public int function move(int dx, int dy) { return dx + dy; }',
    '}',
    'struct Holder { public Point point; }',
    'struct Box<T> {',
    '    public T value;',
    '    public T function mix(T seed, int count) { return seed; }',
    '}',
    'interface Sized { int function size(); }',
    'impl Sized for Box<int> {',
    '    public int function size() { return 1; }',
    '    public int function run() {',
    '        let int inside = self.mix(',
    '        return inside;',
    '    }',
    '}',
    'impl<T> Sized for Box<T> { public int function size() { return 2; } }',
    'int function make() { return 1; }',
    'int function main(Holder holder) {',
    '    let Box<int> boxed = Box<int> { value: 1 };',
    '    let literal = Box<int> { value: 2 };',
    '    let alias = boxed;',
    '    let int inferred = literal.mix(',
    '    let int aliased = alias.mix(',
    '    let int typed = boxed.mix(1, ',
    '    let int chained = holder.point.move(4, ',
    '    let int nested = boxed.mix(',
    '        make(),',
    '        ',
    '    let int described = boxed.mix(',
    '    return inferred + aliased + typed + chained + nested + described;',
    '}'
  ].join('\n');

  const typed = helpAt(source, 'let int typed = boxed.mix(1, ');
  assert.equal(typed.signatures[0].label, 'public int function mix(int seed, int count)');
  assert.deepEqual(typed.signatures[0].parameters, [
    { label: 'int seed', documentation: undefined },
    { label: 'int count', documentation: undefined }
  ]);
  assert.equal(typed.activeParameter, 1);
  assert.equal(typed.signatures[0].documentation, undefined);

  const inferred = helpAt(source, 'let int inferred = literal.mix(');
  assert.equal(inferred.signatures[0].label, 'public int function mix(int seed, int count)');
  assert.equal(inferred.activeParameter, 0);

  const aliased = helpAt(source, 'let int aliased = alias.mix(');
  assert.equal(aliased.signatures[0].label, 'public int function mix(int seed, int count)');
  assert.equal(aliased.signatures[0].documentation, undefined);

  const chained = helpAt(source, 'let int chained = holder.point.move(4, ');
  assert.equal(chained.signatures[0].label, 'public int function move(int dx, int dy)');
  assert.equal(chained.activeParameter, 1);

  const nested = helpAt(source, 'let int nested = boxed.mix(\n        make(),\n        ');
  assert.equal(nested.signatures[0].label, 'public int function mix(int seed, int count)');
  assert.equal(nested.activeParameter, 1);
  assert.equal(helpAt(source, 'let int nested = boxed.mix(').activeParameter, 0);
  assert.equal(helpAt(source, 'boxed.mix(\n        make(),').activeParameter, 1);

  const described = helpAt(source, 'let int described = boxed.mix(');
  assert.equal(described.signatures[0].documentation, undefined);
  assert.ok(described.signatures[0].parameters.every((parameter) => parameter.documentation === undefined));
});

test('signature help resolves impl self members and refuses ambiguous or shadowed receivers', () => {
  const source = [
    'module implsig2;',
    'import list;',
    'interface Sized { int function size(); }',
    'struct Box<T> {',
    '    public T value;',
    '    public T function fetch(T seed) { return seed; }',
    '}',
    'struct Plain { public int value; }',
    'impl Sized for Box<int> {',
    '    public int function size() { return 1; }',
    '    public int function run() {',
    '        let int a = self.fetch(',
    '        let int b = self.size(',
    '        let int c = self.missing(',
    '        return a + b + c;',
    '    }',
    '}',
    'int function helper(int value) { return value; }',
    'int function main(Box<int> boxed, Plain plain) {',
    '    let int shadowed = helper(1);',
    '    let int hidden = shadowed.fetch(',
    '    let unknown = helper(2);',
    '    let int guessed = unknown.fetch(',
    '    let int fieldCall = plain.value(',
    '    let int absent = boxed.absent(',
    '    let int list = 1;',
    '    let int moduleShadow = list.list_new<int>(',
    '    let int good = boxed.size(',
    '    let int implSelf = self.fetch(',
    '    return shadowed + hidden + guessed + fieldCall + absent + moduleShadow + good + implSelf;',
    '}',
    'int function broken<T>(T boxed) {',
    '    let int genericShadow = boxed.fetch(',
    '    return genericShadow;',
    '}'
  ].join('\n');

  const selfFetch = helpAt(source, 'let int a = self.fetch(');
  assert.equal(selfFetch.signatures[0].label, 'public int function fetch(int seed)');
  assert.deepEqual(selfFetch.signatures[0].parameters, [{ label: 'int seed', documentation: undefined }]);
  assert.equal(selfFetch.signatures[0].documentation, undefined);

  const selfSize = helpAt(source, 'let int b = self.size(');
  assert.equal(selfSize.signatures[0].label, 'public int function size()');
  assert.deepEqual(selfSize.signatures[0].parameters, []);

  assert.equal(helpAt(source, 'let int c = self.missing('), undefined);
  assert.equal(helpAt(source, 'let int implSelf = self.fetch('), undefined);

  const good = helpAt(source, 'let int good = boxed.size(');
  assert.equal(good.signatures[0].label, 'public int function size()');

  assert.equal(helpAt(source, 'let int hidden = shadowed.fetch('), undefined);
  assert.equal(helpAt(source, 'let int guessed = unknown.fetch('), undefined);
  assert.equal(helpAt(source, 'let int fieldCall = plain.value('), undefined);
  assert.equal(helpAt(source, 'let int absent = boxed.absent('), undefined);
  assert.equal(helpAt(source, 'let int moduleShadow = list.list_new<int>('), undefined);
  assert.equal(helpAt(source, 'let int genericShadow = boxed.fetch('), undefined);

  const ambiguous = [
    'module ambig;',
    'interface Sized { int function size(); }',
    'struct Box<T> { public int value; }',
    'impl<T> Sized for Box<T> { public int function size() { return 1; } }',
    'impl Sized for Box<int> { public int function size() { return 2; } }',
    'int function main(Box<int> ints, Box<string> strings) {',
    '    let int a = ints.size(',
    '    let int b = strings.size(',
    '    return a + b;',
    '}'
  ].join('\n');
  assert.equal(helpAt(ambiguous, 'let int a = ints.size('), undefined);
  const unique = helpAt(ambiguous, 'let int b = strings.size(');
  assert.equal(unique.signatures[0].label, 'public int function size()');
});

test('signature help uses documented builtins without inventing documentation', () => {
  const printed = helpAt(userSource, 'let int printed = print(');
  const printDoc = findDocumentation('print');
  assert.equal(printDoc.kind, 'builtin');
  assert.equal(printed.signatures[0].label, 'print(value);');
  assert.deepEqual(printed.signatures[0].parameters, [{ label: 'value', documentation: undefined }]);
  assert.equal(printed.signatures[0].documentation, printDoc.summary);

  const listNew = helpAt(userSource, 'let int builtin = list.list_new<int>(');
  const member = memberEntries('list').find((entry) => entry.label === 'list_new');
  assert.ok(member);
  assert.equal(listNew.signatures[0].label, 'list.list_new<T>(capacity)');
  assert.deepEqual(listNew.signatures[0].parameters, [{ label: 'capacity', documentation: undefined }]);
  assert.equal(listNew.signatures[0].documentation, member.documentation);

  const sizeofHelp = helpAt('module s;\nint function main() {\n    let int x = sizeof(\n}\n', 'let int x = sizeof(');
  assert.equal(sizeofHelp.signatures[0].label, 'sizeof(Type)');
  assert.deepEqual(sizeofHelp.signatures[0].parameters, [{ label: 'Type', documentation: undefined }]);
  const sizeofDoc = findDocumentation('sizeof');
  assert.equal(sizeofHelp.signatures[0].documentation, sizeofDoc.summary);

  assert.equal(helpAt('module s;\nint function main() {\n    let string s = input(\n}\n', 'input('), undefined);
  assert.equal(
    helpAt(
      'module s;\nimport list;\nint function main() {\n    let int x = list.list_missing(\n}\n',
      'list_missing('
    ),
    undefined
  );
});

test('signature help refuses shadowed, ambiguous, unknown and non-call positions', () => {
  const shadowed = [
    'module shadow;',
    'int function add(int a, int b) { return a + b; }',
    'int function main() {',
    '    let int add = 1;',
    '    let int x = add(1, ',
    '}'
  ].join('\n');
  assert.equal(helpAt(shadowed, 'let int x = add(1, '), undefined);

  const beforeLaterBinding = [
    'module shadow;',
    'int function add(int a, int b) { return a + b; }',
    'int function main() {',
    '    let int x = add(1, ',
    '    let int add = 1;',
    '}'
  ].join('\n');
  const resolvedBefore = helpAt(beforeLaterBinding, 'let int x = add(1, ');
  assert.ok(resolvedBefore);
  assert.equal(resolvedBefore.signatures[0].label, 'int function add(int a, int b)');
  assert.equal(helpAt(beforeLaterBinding, 'let int add = 1'), undefined);

  const parameterShadow = [
    'module shadow;',
    'int function add(int a, int b) { return a + b; }',
    'int function main(int add) {',
    '    let int x = add(1, ',
    '}'
  ].join('\n');
  assert.equal(helpAt(parameterShadow, 'let int x = add(1, '), undefined);

  const moduleShadow = [
    'module shadow;',
    'import list;',
    'int function main() {',
    '    let int list = 1;',
    '    let int x = list.list_new<int>(',
    '}'
  ].join('\n');
  assert.equal(helpAt(moduleShadow, 'let int x = list.list_new<int>('), undefined);

  const typeShadow = [
    'module shadow;',
    'struct Box { public static int function zero() { return 0; } }',
    'int function main() {',
    '    let int Box = 1;',
    '    let int x = Box.zero(',
    '}'
  ].join('\n');
  assert.equal(helpAt(typeShadow, 'let int x = Box.zero('), undefined);

  const duplicate = [
    'module dup;',
    'int function twice(int a) { return a; }',
    'int function twice(int b, int c) { return b; }',
    'int function main() {',
    '    let int x = twice(',
    '}'
  ].join('\n');
  assert.equal(helpAt(duplicate, 'let int x = twice('), undefined);

  assert.equal(helpAt(userSource, 'let int absent = missing(1, '), undefined);
  assert.equal(getSignatureHelp(buildSymbolIndex(''), 0), undefined);
  assert.equal(getSignatureHelp(buildSymbolIndex(userSource), 0), undefined);
  assert.equal(helpAt('module s;\nint function main() {\n    let int x = add(1, 2);\n}\n', 'add(1, 2);'), undefined);
  assert.equal(helpAt('module s;\nint function broken(int a, {\n    let int x = \n', 'broken(int a, {'), undefined);
});

