'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildSymbolIndex,
  getDefinition,
  getReferences,
  resolveAtOffset
} = require('../src/symbolIndex');

function offsetOf(text, needle, occurrence = 0) {
  let offset = -1;
  for (let count = 0; count <= occurrence; count += 1) {
    offset = text.indexOf(needle, offset + 1);
  }
  assert.notEqual(offset, -1, `missing needle: ${needle}`);
  return offset;
}

function resolutionAt(index, text, needle, extra = 0, occurrence = 0) {
  const offset = offsetOf(text, needle, occurrence) + extra;
  return resolveAtOffset(index, offset);
}

test('explicit local receivers resolve fields, methods and chained field types', () => {
  const text = [
    'module locals;',
    'struct Point { public int x; public int y; }',
    'struct Holder { public Point point; }',
    'int function run(Holder holder) {',
    '    let Point origin = Point { x: 1, y: 2 };',
    '    let int a = origin.x;',
    '    let int b = holder.point.y;',
    '    let inferred = Point { x: 3, y: 4 };',
    '    return a + b + inferred.x;',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text);

  const originUse = resolutionAt(index, text, 'origin.x', 'origin.'.length);
  assert.equal(originUse.role, 'reference');
  assert.equal(originUse.record.name, 'x');
  assert.equal(originUse.record.parent.name, 'Point');

  const holderChain = resolutionAt(index, text, 'point.y', 'point.'.length);
  assert.equal(holderChain.record.name, 'y');
  assert.equal(holderChain.record.parent.name, 'Point');

  const pointField = resolutionAt(index, text, 'point.y');
  assert.equal(pointField.record.name, 'point');
  assert.equal(pointField.record.parent.name, 'Holder');

  const inferredX = resolutionAt(index, text, 'inferred.x', 'inferred.'.length);
  assert.equal(inferredX.record.name, 'x');
  assert.equal(inferredX.record.parent.name, 'Point');

  const fieldOffset = offsetOf(text, 'public int x') + 'public int '.length;
  const xReferences = getReferences(index, fieldOffset, true);
  assert.equal(xReferences.record.name, 'x');
  assert.equal(xReferences.ranges.length, 5);
});

test('inferred struct literals and local alias chains record verified references', () => {
  const text = [
    'module inferred_refs;',
    'struct Point { public int x; }',
    'int function run(Point source) {',
    '    let direct = source;',
    '    let chained = direct;',
    '    let literal = Point { x: 9 };',
    '    return chained.x + literal.x;',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text);

  assert.equal(resolutionAt(index, text, 'chained.x', 'chained.'.length).record.name, 'x');
  assert.equal(resolutionAt(index, text, 'literal.x', 'literal.'.length).record.name, 'x');
  const fieldOffset = offsetOf(text, 'public int x') + 'public int '.length;
  const references = getReferences(index, fieldOffset, true);
  assert.equal(references.ranges.length, 4);
  assert.equal(getDefinition(index, fieldOffset).record.name, 'x');
});

test('supported impl members resolve from typed receivers and self', () => {
  const text = [
    'module impl_refs;',
    'interface Sized { int function size(); }',
    'struct Box<T> { public T value; }',
    'impl<T> Sized for Box<T> {',
    '    public T function fetch(T seed) {',
    '        return self.value;',
    '    }',
    '    public int function size() { return 1; }',
    '}',
    'int function run(Box<int> explicit) {',
    '    let inferred = Box<int> { value: 2 };',
    '    let int a = explicit.size();',
    '    let int b = inferred.fetch(1);',
    '    return a + b;',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text);

  const size = resolutionAt(index, text, 'explicit.size', 'explicit.'.length);
  assert.equal(size.record.name, 'size');
  assert.equal(size.record.parent.kind, 'impl');

  const fetch = resolutionAt(index, text, 'inferred.fetch', 'inferred.'.length);
  assert.equal(fetch.record.name, 'fetch');
  assert.equal(fetch.record.parent.kind, 'impl');

  const selfValue = resolutionAt(index, text, 'self.value', 'self.'.length);
  assert.equal(selfValue.record.name, 'value');
  assert.equal(selfValue.record.parent.name, 'Box');
});

test('shadowing, generic parameters and unknown receivers never fall back to type or module members', () => {
  const text = [
    'module shadow_refs;',
    'import list;',
    'struct Point { public int x; }',
    'int function run(Point point) {',
    '    let int list = 1;',
    '    let int blocked = list.list_len;',
    '    {',
    '        let Point point = Point { x: 1 };',
    '        let int inner = point.x;',
    '    }',
    '    let int outer = point.x;',
    '    return blocked + inner + outer;',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text);

  const listMember = resolutionAt(index, text, 'list.list_len', 'list.'.length);
  assert.equal(listMember, undefined);

  const inner = resolutionAt(index, text, 'inner = point.x', 'inner = point.'.length);
  assert.equal(inner.record.name, 'x');
  assert.equal(inner.record.parent.name, 'Point');

  const outer = resolutionAt(index, text, 'outer = point.x', 'outer = point.'.length);
  assert.equal(outer.record.name, 'x');
  assert.equal(outer.record.parent.name, 'Point');

  const generic = [
    'module generic_refs;',
    'struct Box<T> { public T value; }',
    'int function broken(T value) {',
    '    return value.missing;',
    '}'
  ].join('\n');
  const genericIndex = buildSymbolIndex(generic);
  assert.equal(resolutionAt(genericIndex, generic, 'value.missing', 'value.'.length), undefined);

  const unknown = [
    'module unknown_refs;',
    'struct Point { public int x; }',
    'int function make() { return 1; }',
    'int function broken() {',
    '    let untyped = make();',
    '    return untyped.x;',
    '}'
  ].join('\n');
  const unknownIndex = buildSymbolIndex(unknown);
  assert.equal(resolutionAt(unknownIndex, unknown, 'untyped.x', 'untyped.'.length), undefined);
});

test('ambiguous impl members stay unresolved while unique matches resolve', () => {
  const text = [
    'module ambiguous_refs;',
    'interface Sized { int function size(); }',
    'struct Box<T> { public int value; }',
    'impl<T> Sized for Box<T> { public int function size() { return 1; } }',
    'impl Sized for Box<int> { public int function size() { return 2; } }',
    'int function run(Box<int> ints, Box<string> strings) {',
    '    return ints.size() + strings.size();',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text);

  const ints = resolutionAt(index, text, 'ints.size', 'ints.'.length);
  assert.equal(ints, undefined);
  const strings = resolutionAt(index, text, 'strings.size', 'strings.'.length);
  assert.equal(strings.record.name, 'size');
  assert.equal(strings.record.parent.kind, 'impl');
});

test('legacy option preserves pre-inference references for differential probing', () => {
  const text = [
    'module legacy_refs;',
    'struct Point { public int x; }',
    'int function run(Point point) {',
    '    return point.x;',
    '}'
  ].join('\n');
  const inferred = buildSymbolIndex(text);
  const legacy = buildSymbolIndex(text, { inferMemberReferences: false });
  const xUse = offsetOf(text, 'point.x') + 'point.'.length;

  assert.equal(resolveAtOffset(inferred, xUse).record.name, 'x');
  assert.equal(resolveAtOffset(legacy, xUse), undefined);
  assert.equal(legacy.inferMemberReferences, false);
});
