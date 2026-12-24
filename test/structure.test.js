'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSymbolIndex } = require('../src/symbolIndex');
const {
  structureOf,
  ensureStructure,
  parametersOf,
  genericsOf,
  modifiersOf,
  signatureOf,
  resolveLocalName,
  resolveLocalBinding,
  resolveGenericName,
  callAt,
  statementBoundsAt,
  tokenAtOffset,
  tokenIndexAtOffset,
  depthAtOffset
} = require('../src/structure');

const sample = [
  'module sample;',
  'T function identity<T>(T value) where T: Sized {',
  '    return value;',
  '}',
  'public struct Box<T> where T: Describable {',
  '    public int count;',
  '    public static int function zero() {',
  '        return 0;',
  '    }',
  '    public int function get(int index) {',
  '        return index;',
  '    }',
  '}',
  'impl<T> Into<T> for Box<T> {',
  '    public T function into(T value) {',
  '        return value;',
  '    }',
  '}',
  'int function main() {',
  '    let int total = identity<int>(41);',
  '    let Box<int> box = Box<int> { count: 1 };',
  '    return box.get(total);',
  '}'
].join('\n');

test('structure layer describes declarations from cached tokens only', () => {
  const index = buildSymbolIndex(sample);
  const firstTable = ensureStructure(index);
  assert.equal(ensureStructure(index), firstTable);
  assert.equal(structureOf(index, index.records[0]), firstTable.byId[index.records[0].id]);

  const byName = (kind, name) => index.records.find((record) => record.kind === kind && record.name === name);
  const identity = byName('function', 'identity');
  const identityStructure = structureOf(index, identity);
  assert.equal(identityStructure.signature, 'T function identity<T>(T value)');
  assert.deepEqual(identityStructure.parameters.map((parameter) => parameter.name), ['value']);
  assert.equal(identityStructure.generics[0].name, 'T');
  assert.equal(identityStructure.generics[0].kind, 'type');

  const box = byName('struct', 'Box');
  const boxStructure = structureOf(index, box);
  assert.match(boxStructure.signature, /^public struct Box<T> where T: Describable$/);
  assert.deepEqual(boxStructure.modifiers.map((modifier) => modifier.value), ['public']);

  const count = byName('field', 'count');
  assert.equal(structureOf(index, count).signature, 'public int count');
  assert.deepEqual(structureOf(index, count).parameters, []);

  const zero = byName('method', 'zero');
  assert.equal(structureOf(index, zero).signature, 'public static int function zero()');
  assert.deepEqual(structureOf(index, zero).modifiers.map((modifier) => modifier.value), ['public', 'static']);

  const get = byName('method', 'get');
  const getStructure = structureOf(index, get);
  assert.deepEqual(getStructure.parameters.map((parameter) => parameter.text), ['int index']);

  const impl = index.records.find((record) => record.kind === 'impl');
  assert.equal(structureOf(index, impl).signature, 'impl<T> Into<T> for Box<T>');
  assert.deepEqual(structureOf(index, impl).generics.map((generic) => generic.name), ['T']);

  const into = byName('method', 'into');
  assert.equal(structureOf(index, into).signature, 'public T function into(T value)');
  assert.equal(structureOf(index, into).parameters[0].typeText, 'T');
});

test('helper queries agree with the cached structure table', () => {
  const index = buildSymbolIndex(sample);
  const identity = index.records.find((record) => record.kind === 'function' && record.name === 'identity');
  assert.deepEqual(parametersOf(index, identity).parameters.map((parameter) => parameter.typeText), ['T']);
  assert.deepEqual(genericsOf(index, identity).map((generic) => generic.name), ['T']);
  assert.deepEqual(modifiersOf(index, identity), []);
  assert.equal(signatureOf(index, identity), 'T function identity<T>(T value)');
  assert.equal(structureOf(index, identity).header.openIndex > 0, true);
});

test('local name resolution respects binding order, depth and shadowing', () => {
  const text = [
    'module scope;',
    'int function helper(int shadowed) {',
    '    let int outer = 1;',
    '    {',
    '        let int inner = outer;',
    '        let int outer = 2;',
    '        let int check = outer;',
    '        let int shadowed = inner;',
    '        return shadowed;',
    '    }',
    '    return outer;',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text);

  const innerUse = text.indexOf('outer', text.indexOf('let int check')) + 2;
  const innerBinding = resolveLocalName(index, 'outer', innerUse);
  assert.equal(innerBinding.keyword, 'let');
  assert.equal(innerBinding.startOffset, text.indexOf('let int outer = 2') + 8);

  const afterBlock = text.lastIndexOf('return outer') + 7;
  assert.equal(resolveLocalName(index, 'outer', afterBlock).startOffset, text.indexOf('let int outer = 1') + 8);

  const paramDeclaration = text.indexOf('shadowed)') + 2;
  assert.equal(resolveLocalName(index, 'shadowed', paramDeclaration).kind, 'parameter');

  const shadowedUse = text.indexOf('return shadowed') + 7;
  const shadowedBinding = resolveLocalName(index, 'shadowed', shadowedUse);
  assert.equal(shadowedBinding.kind, 'variable');
  assert.equal(shadowedBinding.startOffset, text.indexOf('let int shadowed') + 8);

  const beforeBinding = text.indexOf('let int outer = 1');
  assert.equal(resolveLocalBinding(index, 'outer', beforeBinding), undefined);
  assert.equal(resolveLocalName(index, 'missing', text.length), undefined);
});

test('generic name resolution follows enclosing declaration scopes', () => {
  const index = buildSymbolIndex(sample);
  const valueUse = sample.indexOf('return value;', sample.indexOf('identity')) + 7;
  const generic = resolveGenericName(index, 'T', valueUse);
  assert.ok(generic);
  assert.equal(generic.name, 'T');
  assert.equal(generic.kind, 'type');
  assert.ok(generic.range, 'generic declaration carries a source range');
  assert.equal(generic.range.start.line, generic.range.end.line);
  assert.equal(generic.range.end.character - generic.range.start.character, 1);
  assert.equal(resolveGenericName(index, 'T', sample.indexOf('int function main')), undefined);
});

test('call detection handles nested calls, incomplete calls and closed inner calls', () => {
  const text = [
    'module calls;',
    'int function add(int a, int b) { return a + b; }',
    'int function main() {',
    '    let int total = add(add(1, 2), 3);',
    '    let int pending = add(1, add(2, 3), ',
    '    return total;',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text);
  const at = (needle, occurrence = 0) => {
    let position = -1;
    for (let count = 0; count <= occurrence; count += 1) {
      position = text.indexOf(needle, position + 1);
    }
    return position + needle.length;
  };

  const outer = callAt(index, at('add(', 1));
  assert.equal(outer.calleeToken.value, 'add');
  assert.equal(outer.activeParameter, 0);

  const inner = callAt(index, at('add(1, '));
  assert.equal(inner.calleeToken.value, 'add');
  assert.equal(inner.activeParameter, 1);

  const nestedSecond = callAt(index, at('add(2, '));
  assert.equal(nestedSecond.calleeToken.value, 'add');
  assert.equal(nestedSecond.activeParameter, 1);

  const afterInner = callAt(index, at('add(2, 3), '));
  assert.equal(afterInner.calleeToken.value, 'add');
  assert.equal(afterInner.activeParameter, 2);

  const pending = callAt(index, at('add(1, add(2, 3), '));
  assert.equal(pending.calleeToken.value, 'add');
  assert.equal(pending.activeParameter, 2);

  assert.equal(callAt(index, at('return total')), undefined);
  assert.equal(callAt(index, 0), undefined);
});

test('call detection reports receivers for member calls and skips generic argument lists', () => {
  const text = [
    'module members;',
    'struct Box {',
    '    public int function get(int index) { return index; }',
    '}',
    'T function identity<T>(T value) { return value; }',
    'int function main() {',
    '    let Box box = Box { value: 1 };',
    '    let int value = identity<int>(1);',
    '    return box.get(value);',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text);
  const genericCall = callAt(index, text.indexOf('identity<int>(') + 'identity<int>'.length + 1);
  assert.equal(genericCall.calleeToken.value, 'identity');
  assert.equal(genericCall.activeParameter, 0);

  const memberCall = callAt(index, text.indexOf('box.get(') + 'box.get('.length);
  assert.equal(memberCall.calleeToken.value, 'get');
  assert.equal(memberCall.receiver.value, 'box');
  assert.equal(memberCall.activeParameter, 0);
});

test('call detection handles argument, comma and empty-call boundaries', () => {
  const text = [
    'module edge;',
    'int function add(int a, int b) { return a + b; }',
    'int function main() {',
    '    let int x = add(1, 2);',
    '    let int y = add();',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text);
  const callStart = text.indexOf('add(1, ');

  assert.equal(callAt(index, callStart + 5).activeParameter, 0);
  assert.equal(callAt(index, callStart + 7).activeParameter, 1);
  assert.equal(callAt(index, text.indexOf('2);', callStart)).activeParameter, 1);

  const emptyCall = text.indexOf('add()');
  const betweenParens = callAt(index, emptyCall + 4);
  assert.equal(betweenParens.calleeToken.value, 'add');
  assert.equal(betweenParens.activeParameter, 0);
  assert.equal(callAt(index, emptyCall + 3), undefined);
});

test('statement bounds and token lookups stay inside the requested structure', () => {
  const text = [
    'module bounds;',
    'int function main() {',
    '    let int total = 1;',
    '    if (total > 0) {',
    '        return total;',
    '    }',
    '    return 0;',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text);
  const offset = text.indexOf('total > 0') + 2;
  const bounds = statementBoundsAt(index, offset);
  assert.equal(bounds.startOffset, text.indexOf('if ('));
  assert.equal(bounds.endOffset, text.indexOf('}', text.indexOf('return total')) + 1);

  const token = tokenAtOffset(index, offset);
  assert.equal(token.value, 'total');
  const tokenIndex = tokenIndexAtOffset(index, offset);
  assert.equal(index.codeTokens[tokenIndex], token);
  assert.equal(depthAtOffset(index, offset), 1);
  assert.equal(tokenAtOffset(index, text.indexOf('let int') - 1), undefined);
  assert.equal(statementBoundsAt(buildSymbolIndex(''), 0), undefined);
});

test('structure tolerates incomplete and malformed input without inventing declarations', () => {
  const text = 'module broken;\nint function main(int a, {\n    let int x = ;\n';
  const index = buildSymbolIndex(text);
  const table = ensureStructure(index);
  assert.ok(table);
  const main = index.records.find((record) => record.name === 'main');
  if (main) {
    const structure = structureOf(index, main);
    assert.ok(Array.isArray(structure.parameters));
    assert.equal(structure.header.openIndex >= -1, true);
  }
  assert.doesNotThrow(() => callAt(index, text.length));
  assert.doesNotThrow(() => statementBoundsAt(index, text.length - 1));
  assert.equal(resolveLocalName(index, 'x', text.length), undefined);
});
