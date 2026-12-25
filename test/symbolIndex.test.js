'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildSymbolIndex,
  getDefinition,
  getReferences,
  getRenameRanges,
  prepareRename,
  resolveAtOffset,
  scopeAt
} = require('../src/symbolIndex');

function offsetOf(text, word, occurrence = 0) {
  const pattern = new RegExp(`\\b${word}\\b`, 'g');
  let match;
  let count = 0;
  while ((match = pattern.exec(text))) {
    if (count === occurrence) {
      return match.index;
    }
    count += 1;
  }
  throw new Error(`word not found: ${word} #${occurrence}`);
}

function indexOf(text, documentId = 'file:///test.nrqba') {
  return buildSymbolIndex(text, { documentId });
}

function definition(text, word, occurrence = 0, index = indexOf(text)) {
  return getDefinition(index, offsetOf(text, word, occurrence) + 1);
}

function references(text, word, occurrence = 0, includeDeclaration = false, index = indexOf(text)) {
  return getReferences(index, offsetOf(text, word, occurrence) + 1, includeDeclaration);
}

function rename(text, word, newName, occurrence = 0, index = indexOf(text)) {
  return getRenameRanges(index, offsetOf(text, word, occurrence) + 1, newName);
}

const NAVIGATION = [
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
].join('\n');

test('symbol identity stores document, scope, parent, qualified name and exact ranges', () => {
  const text = [
    'module demo;',
    'struct Outer {',
    '    public int value;',
    '    struct Inner { public int id; }',
    '}',
    'int function outer(int arg) {',
    '    int function inner() { return arg; }',
    '    return inner();',
    '}'
  ].join('\n');
  const index = indexOf(text, 'file:///identity.nrqba');

  const outer = index.records.find((record) => record.name === 'Outer');
  const value = index.records.find((record) => record.name === 'value');
  const innerType = index.records.find((record) => record.name === 'Inner');
  const innerFunction = index.records.find((record) => record.name === 'inner');

  assert.equal(outer.documentId, 'file:///identity.nrqba');
  assert.equal(outer.qualifiedName, 'demo.Outer');
  assert.equal(value.parent, outer);
  assert.equal(value.scope, outer);
  assert.equal(value.visibility, 'public');
  assert.equal(value.kind, 'field');
  assert.equal(text.slice(value.selection.startOffset, value.selection.endOffset), 'value');
  assert.equal(innerType.parent, outer);
  assert.equal(innerType.qualifiedName, 'demo.Outer.Inner');
  assert.equal(innerFunction.parent.kind, 'function');
  assert.equal(scopeAt(index, offsetOf(text, 'return', 0) + 2), innerFunction);

  const atInnerCall = resolveAtOffset(index, offsetOf(text, 'inner', 1) + 1);
  assert.equal(atInnerCall.record, innerFunction);
  assert.equal(atInnerCall.role, 'reference');
});

test('definition resolves functions, types, aliases, modules and impl names', () => {
  const index = indexOf(NAVIGATION);

  assert.equal(definition(NAVIGATION, 'make', 1, index).record.kind, 'function');
  assert.equal(definition(NAVIGATION, 'Handle', 1, index).record.kind, 'type');
  assert.equal(definition(NAVIGATION, 'Point', 2, index).record.kind, 'struct');
  assert.equal(definition(NAVIGATION, 'Counter', 1, index).record.kind, 'class');
  assert.equal(definition(NAVIGATION, 'Shape', 0, index).record.kind, 'enum');
  assert.equal(definition(NAVIGATION, 'Sized', 0, index).record.kind, 'interface');
  assert.equal(definition(NAVIGATION, 'Sized', 1, index).record.kind, 'interface');
  assert.equal(definition(NAVIGATION, 'app', 1, index).record.kind, 'module');
  assert.equal(definition(NAVIGATION, 'app', 1, index).record.name, 'app');
});

test('definition resolves fields, methods and enum variants by structure', () => {
  const index = indexOf(NAVIGATION);

  const field = definition(NAVIGATION, 'x', 0, index);
  assert.equal(field.record.kind, 'field');
  assert.equal(field.record.name, 'x');

  const count = definition(NAVIGATION, 'count', 1, index);
  assert.equal(count.record.kind, 'field');
  assert.equal(count.record.name, 'count');

  const method = definition(NAVIGATION, 'next', 1, index);
  assert.equal(method.record.kind, 'method');
  assert.equal(method.record.name, 'next');

  const receiver = definition(NAVIGATION, 'Shape', 1, index);
  assert.equal(receiver.record.kind, 'enum');

  const variant = definition(NAVIGATION, 'Circle', 1, index);
  assert.equal(variant.record.kind, 'variant');
  assert.equal(variant.record.name, 'Circle');
});

test('references include verified uses before and after declarations', () => {
  const text = [
    'module refs;',
    'int function use(Point p) { return helper(); }',
    'struct Point { public int x; }',
    'int function helper() { return 1; }',
    'int function main() {',
    '    let string note = "helper Point";',
    '    // helper and Point in comments must not count',
    '    return use(Point { x: 1 }) + helper();',
    '}'
  ].join('\n');
  const index = indexOf(text);

  const helper = references(text, 'helper', 0, true, index);
  assert.equal(helper.ranges.length, 3);
  assert.equal(helper.ranges[0].start.line, 3);

  const point = references(text, 'Point', 0, true, index);
  assert.equal(point.ranges.length, 3);
  assert.ok(point.ranges.some((range) => range.start.line === 1));
  assert.ok(point.ranges.some((range) => range.start.line === 7));

  const field = references(text, 'x', 0, true, index);
  assert.equal(field.ranges.length, 2);

  assert.equal(references(text, 'helper', 0, false, index).ranges.length, 2);
});

test('references respect nested scopes and shadowed names', () => {
  const text = [
    'module shadow;',
    'int function target() { return 1; }',
    'int function outer() {',
    '    int function target() { return 2; }',
    '    return target();',
    '}',
    'int function main() { return target(); }'
  ].join('\n');
  const index = indexOf(text);

  const inner = references(text, 'target', 1, true, index);
  assert.equal(inner.record.qualifiedName, 'shadow.outer.target');
  assert.equal(inner.ranges.length, 2);
  assert.ok(inner.ranges.every((range) => range.start.line === 3 || range.start.line === 4));

  const outer = references(text, 'target', 0, true, index);
  assert.equal(outer.record.qualifiedName, 'shadow.target');
  assert.equal(outer.ranges.length, 2);
  assert.ok(outer.ranges.every((range) => range.start.line === 1 || range.start.line === 6));

  assert.equal(definition(text, 'target', 2, index).record.qualifiedName, 'shadow.outer.target');
  assert.equal(definition(text, 'target', 3, index).record.qualifiedName, 'shadow.target');
});

test('duplicate declarations are ambiguous and return no navigation', () => {
  const text = [
    'module duplicate;',
    'int function dup() { return 1; }',
    'int function dup() { return 2; }',
    'int function main() { return dup(); }'
  ].join('\n');
  const index = indexOf(text);

  const first = definition(text, 'dup', 0, index);
  assert.equal(first, undefined);
  assert.equal(definition(text, 'dup', 2, index), undefined);
  assert.deepEqual(references(text, 'dup', 0, true, index).ranges, []);
  assert.equal(prepareRename(index, offsetOf(text, 'dup', 0) + 1), undefined);
  assert.throws(() => rename(text, 'dup', 'other', 0, index), /ambiguous/i);
});

test('explicit local receivers resolve while unknown and untyped receivers are not guessed', () => {
  const explicit = [
    'module explicit_local;',
    'struct Point { public int x; }',
    'int function main() {',
    '    let Point p = Point { x: 1 };',
    '    return p.x;',
    '}'
  ].join('\n');
  const explicitIndex = indexOf(explicit);
  assert.equal(definition(explicit, 'x', 2, explicitIndex).record.kind, 'field');
  assert.equal(definition(explicit, 'p', 0, explicitIndex), undefined);
  assert.equal(rename(explicit, 'x', 'horizontal', 0, explicitIndex).ranges.length, 3);

  const conservative = [
    'module conservative;',
    'struct Point { public int x; }',
    'int function make() { return 1; }',
    'int function main() {',
    '    let fromCall = make();',
    '    let int count = 1;',
    '    let Point typed = Point { x: 1 };',
    '    return fromCall.x + count.x + typed.missing;',
    '}'
  ].join('\n');
  const index = indexOf(conservative);
  assert.equal(definition(conservative, 'x', 1, index).record.kind, 'field');
  assert.equal(definition(conservative, 'x', 2, index), undefined);
  assert.equal(definition(conservative, 'x', 3, index), undefined);
  assert.equal(definition(conservative, 'missing', 0, index), undefined);
  assert.throws(() => rename(conservative, 'x', 'horizontal', 0, index), /unsafe/i);
});

test('rename covers declarations and verified references without touching trivia', () => {
  const text = [
    'module rename;',
    'int function target() { return 1; }',
    'int function main() {',
    '    // target stays in this comment',
    '    let string note = "target";',
    '    let int target_value = 2;',
    '    return target() + target_value;',
    '}'
  ].join('\n');
  const index = indexOf(text);
  const edit = rename(text, 'target', 'compute', 0, index);

  assert.equal(edit.ranges.length, 2);
  assert.equal(edit.ranges[0].start.line, 1);
  assert.equal(edit.ranges[1].start.line, 6);
  assert.equal(text.slice(offsetOf(text, 'target_value'), offsetOf(text, 'target_value') + 12), 'target_value');

  const unchanged = rename(text, 'target', 'target', 0, index);
  assert.deepEqual(unchanged.ranges, []);
});

test('rename supports types, fields and methods and rejects collisions', () => {
  const index = indexOf(NAVIGATION);

  const typeEdit = rename(NAVIGATION, 'Point', 'Node', 2, index);
  assert.ok(typeEdit.ranges.length >= 3);

  const fieldEdit = rename(NAVIGATION, 'x', 'horizontal', 0, index);
  assert.equal(fieldEdit.ranges.length, 3);

  const methodEdit = rename(NAVIGATION, 'next', 'advance', 0, index);
  assert.equal(methodEdit.ranges.length, 2);

  assert.throws(() => rename(NAVIGATION, 'Point', 'Shape', 2, index), /already exists/i);
  assert.throws(() => rename(NAVIGATION, 'Point', 'int', 2, index), /reserved/i);
  assert.throws(() => rename(NAVIGATION, 'Point', '1Node', 2, index), /must start/i);
  assert.throws(() => rename(NAVIGATION, 'Point', 'Node-Name', 2, index), /must start/i);
  assert.throws(() => rename(NAVIGATION, 'app', 'program', 0, index), /module/i);
});

test('rename rejects unresolved calls and members', () => {
  const calls = [
    'module unsafe;',
    'int function target() { return 1; }',
    'int function main() {',
    '    let int target = 0;',
    '    return target();',
    '}'
  ].join('\n');
  const callIndex = indexOf(calls);
  assert.throws(() => rename(calls, 'target', 'compute', 0, callIndex), /unsafe/i);

  const members = [
    'module unsafe_members;',
    'class Counter {',
    '    public static function make() { return Counter { }; }',
    '    public int function next() { return 1; }',
    '}',
    'int function main() {',
    '    let c = Counter.make();',
    '    return c.next();',
    '}'
  ].join('\n');
  const memberIndex = indexOf(members);
  assert.throws(() => rename(members, 'next', 'advance', 0, memberIndex), /unsafe/i);
});

test('impl methods resolve self fields, self methods and static members', () => {
  const text = [
    'module impls;',
    'struct Point { public int x; }',
    'interface Sized { int function size(); }',
    'impl Sized for Point {',
    '    int function size() {',
    '        self.size();',
    '        return self.x;',
    '    }',
    '}',
    'class Counter {',
    '    public static function make() { return Counter { }; }',
    '    public int function next() { return 1; }',
    '}',
    'int function main() {',
    '    let Counter c = Counter.make();',
    '    return c.next();',
    '}'
  ].join('\n');
  const index = indexOf(text);

  assert.equal(definition(text, 'size', 1, index).record.parent.kind, 'impl');
  assert.equal(definition(text, 'x', 1, index).record.kind, 'field');
  assert.equal(definition(text, 'make', 1, index).record.kind, 'method');
  assert.equal(definition(text, 'Counter', 3, index).record.kind, 'class');
  assert.equal(definition(text, 'next', 1, index).record.kind, 'method');
  assert.equal(rename(text, 'next', 'advance', 0, index).ranges.length, 2);
});

test('nested generic type uses resolve to one local declaration', () => {
  const text = [
    'module generics;',
    'struct Box<T> { public int value; }',
    'struct Pair { public Box<Box<int>> nested; }',
    'int function use(Box<Box<int>> value) { return 0; }'
  ].join('\n');
  const index = indexOf(text);

  const box = references(text, 'Box', 0, true, index);
  assert.equal(box.record.kind, 'struct');
  assert.equal(box.ranges.length, 5);
  assert.equal(definition(text, 'Box', 3, index).record, box.record);
});

test('top-level bindings also shadow functions and types', () => {
  const text = [
    'module root;',
    'int function target() { return 1; }',
    'let int target = 0;',
    'int function main() { return target(); }'
  ].join('\n');
  const index = indexOf(text);

  assert.equal(definition(text, 'target', 1, index), undefined);
  assert.equal(references(text, 'target', 0, false, index).ranges.length, 0);
});

test('import aliases are not treated as type references', () => {
  const text = [
    'module imports;',
    'struct Point { }',
    'import list as Point;',
    'int function main() { return 0; }'
  ].join('\n');
  const index = indexOf(text);

  assert.equal(references(text, 'Point', 0, true, index).ranges.length, 1);
});

test('type aliases with nested generic arguments resolve all local type names', () => {
  const text = [
    'module aliases;',
    'struct Point { }',
    'struct Failure { }',
    'type Pair = Result<Point, Failure>;',
    'int function use(Pair value) { return 0; }'
  ].join('\n');
  const index = indexOf(text);

  assert.equal(definition(text, 'Point', 0, index).record, index.records.find((record) => record.name === 'Point'));
  assert.equal(definition(text, 'Failure', 1, index).record, index.records.find((record) => record.name === 'Failure'));
  assert.equal(references(text, 'Point', 0, true, index).ranges.length, 2);
});

test('rename rejects a new name that a local binding shadows at a call site', () => {
  const text = [
    'module binding;',
    'int function target() { return 1; }',
    'int function main() {',
    '    let int other = 0;',
    '    return target();',
    '}'
  ].join('\n');
  assert.throws(() => rename(text, 'target', 'other'), /shadowed/i);
});

test('same-spelled members in separate types keep separate identities', () => {
  const text = [
    'module separate;',
    'class First { public int function next() { return 1; } }',
    'class Second { public int function next() { return 2; } }',
    'int function main() {',
    '    let First first = First { };',
    '    return self.next();',
    '}'
  ].join('\n');
  const index = indexOf(text);
  const first = index.records.find(
    (record) => record.kind === 'method' && record.name === 'next' && record.parent.name === 'First'
  );
  const second = index.records.find(
    (record) => record.kind === 'method' && record.name === 'next' && record.parent.name === 'Second'
  );

  assert.notEqual(first, second);
  assert.equal(definition(text, 'next', 0, index).record, first);
  assert.equal(definition(text, 'next', 1, index).record, second);
});

test('multiline declarations, nested generics and malformed input stay conservative', () => {
  const text = [
    'module broken;',
    'struct Box<T> {',
    '    public list.List<Result<int, string>> items;',
    '}',
    'int function area(',
    '    Box<Result<int, string>> box,',
    '    int scale',
    ') {',
    '    let string text = "struct Fake { int x; }";',
    '    let char brace = \'}\';',
    '    // class Ghost { }',
    '    return scale;'
  ].join('\n');
  const index = indexOf(text);

  assert.doesNotThrow(() => buildSymbolIndex(text));
  assert.equal(index.records.some((record) => record.name === 'Fake'), false);
  assert.equal(index.records.some((record) => record.name === 'Ghost'), false);
  assert.equal(definition(text, 'Box', 0, index).record.kind, 'struct');
  assert.equal(references(text, 'Box', 0, true, index).ranges.length, 2);
});

test('sizeof type arguments resolve without crashing', () => {
  const text = [
    'module sizing;',
    'struct Point { public int x; public int y; }',
    'int function main() {',
    '    return sizeof(Point) + sizeof(list.List<Point>);',
    '}'
  ].join('\n');

  assert.doesNotThrow(() => buildSymbolIndex(text));
  const index = indexOf(text);
  assert.equal(definition(text, 'Point', 0, index).record.name, 'Point');
  assert.ok(index.typeContexts.has(offsetOf(text, 'Point', 1)));
  assert.ok(index.typeContexts.has(offsetOf(text, 'List', 0)));
});

test('large and deeply nested documents produce an index without duplicates', () => {
  const lines = ['module large;'];
  for (let index = 0; index < 120; index += 1) {
    lines.push(`struct Type${index} { public int value${index}; }`);
    lines.push(`int function function${index}() { return ${index}; }`);
  }
  lines.push('int function main() { return function119(); }');
  const text = lines.join('\n');
  const index = indexOf(text);

  assert.equal(index.records.filter((record) => record.kind === 'struct').length, 120);
  assert.equal(index.records.filter((record) => record.kind === 'function').length, 121);
  assert.equal(definition(text, 'function119', 1, index).record.name, 'function119');
  assert.equal(references(text, 'function119', 0, true, index).ranges.length, 2);
});

test('thousands of nested declarations index without stack overflow', () => {
  const depth = 4000;
  const parts = [];
  for (let level = 0; level < depth; level += 1) {
    parts.push(`struct S${level} {`);
  }
  parts.push('public int value;');
  for (let level = 0; level < depth; level += 1) {
    parts.push('}');
  }
  const text = `module deep;\n${parts.join('\n')}`;

  let index;
  assert.doesNotThrow(() => {
    index = buildSymbolIndex(text);
  });
  assert.equal(index.records.filter((record) => record.kind === 'struct').length, depth);
  assert.equal(index.records.filter((record) => record.kind === 'field').length, 1);
  const deepest = index.records.find((record) => record.name === `S${depth - 1}`);
  assert.ok(deepest);
  assert.equal(deepest.parent.name, `S${depth - 2}`);
  assert.equal(scopeAt(index, text.indexOf('value')).name, `S${depth - 1}`);
});
