'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSymbolIndex } = require('../src/symbolIndex');
const {
  getCompletionContext,
  localSymbolEntries,
  localTypeEntries,
  importedModuleEntries,
  completionEntriesForContext,
  offsetAtPosition,
  wordAt,
  findWordAt
} = require('../src/languageService');

const scopedSource = [
  'module completion;',
  'struct Point {',
  '    public int x;',
  '    public int function current(int scale) {',
  '        let int local = scale;',
  '        return self.x;',
  '    }',
  '}',
  'int function helper(int value) {',
  '    let int result = value + 1;',
  '    return result;',
  '}',
  'int function main() {',
  '    let Point origin = Point { x: 0 };',
  '    let int total = helper(origin.x);',
  '    let int later = 1;',
  '    return total;',
  '}'
].join('\n');

const genericSource = [
  'module gen;',
  'import list;',
  'import "sub/util" as util;',
  'struct Box<T> {',
  '    public T value;',
  '    public T function get() {',
  '        let T copy = self.value;',
  '        return copy;',
  '    }',
  '}',
  'enum Color { Red, Blue }',
  'type Handle = ptr void;',
  'int function main() {',
  '    let Box<int> box = Box { value: 1 };',
  '    let int n = 0;',
  '    return n;',
  '}'
].join('\n');

const traitImplSource = [
  'module impls;',
  'interface Show {',
  '    string function show();',
  '}',
  'struct Box {',
  '    public int value;',
  '}',
  'impl Show for Box {',
  '    public string function show() {',
  '        let int v = self.',
  '        return "";',
  '    }',
  '}'
].join('\n');

function labelsWithCategory(entries) {
  return entries.map((entry) => `${entry.label}:${entry.kind}:${entry.category || ''}`);
}

test('word, span and offset helpers stay safe at boundaries', () => {
  assert.equal(wordAt('let count = 1;', 5), 'count');
  assert.deepEqual(findWordAt('let count = 1;', 5), { word: 'count', start: 4, end: 9 });
  assert.equal(wordAt('let count = 1;', 0), 'let');
  assert.equal(wordAt('   ', 2), '');
  assert.equal(findWordAt('   ', 2), undefined);

  assert.equal(offsetAtPosition('abc\ndef', 1, 2), 6);
  assert.equal(offsetAtPosition('abc', 0, 1), 1);
  assert.equal(offsetAtPosition('abc', 5, 1), 3);
  assert.equal(offsetAtPosition('abc\ndef', 0, 1), 1);
});

test('completion context classifies static syntactic positions with and without an index', () => {
  const importContext = getCompletionContext('import ', 'import ', 7, 7);
  assert.equal(importContext.kind, 'modules');

  const letContext = getCompletionContext('let ', 'let ', 4, 4);
  assert.equal(letContext.kind, 'types');

  const registerContext = getCompletionContext('register ', 'register ', 9, 9);
  assert.equal(registerContext.kind, 'types');

  const asContext = getCompletionContext('let int x = value as ', 'let int x = value as ', 21, 21);
  assert.equal(asContext.kind, 'types');

  const genericContext = getCompletionContext('list.List<', 'list.List<', 10, 10);
  assert.equal(genericContext.kind, 'types');

  const expressionContext = getCompletionContext('let int x = ', 'let int x = ', 12, 12);
  assert.equal(expressionContext.kind, 'all');

  const declarationContext = getCompletionContext('int function ', 'int function ', 13, 13);
  assert.equal(declarationContext.kind, 'none');

  const memberContext = getCompletionContext('memory.', 'memory.', 7, 7);
  assert.equal(memberContext.kind, 'members');
  assert.ok(memberContext.members.some((entry) => entry.label === 'allocate'));

  const unknownDotContext = getCompletionContext('value.', 'value.', 6, 6);
  assert.deepEqual(unknownDotContext, { kind: 'none' });
});

test('local symbol entries respect declaration order, scope and shadowing', () => {
  const index = buildSymbolIndex(scopedSource);
  const insideMethod = scopedSource.indexOf('return self.x') + 4;
  const methodEntries = labelsWithCategory(localSymbolEntries(index, insideMethod));

  assert.ok(methodEntries.includes('scale:variable:localBinding'));
  assert.ok(methodEntries.includes('local:variable:localBinding'));
  assert.ok(methodEntries.includes('x:builtin:member'));
  assert.ok(methodEntries.includes('current:builtin:member'));
  assert.ok(methodEntries.includes('helper:builtin:localFunction'));
  assert.ok(!methodEntries.some((entry) => entry.startsWith('origin:')));
  assert.ok(!methodEntries.some((entry) => entry.startsWith('later:')));

  const beforeLater = scopedSource.indexOf('let int later') + 4;
  const beforeEntries = localSymbolEntries(index, beforeLater);
  assert.ok(beforeEntries.some((entry) => entry.label === 'origin' && entry.bindingKind === 'let'));
  assert.ok(beforeEntries.some((entry) => entry.label === 'total'));
  assert.ok(!beforeEntries.some((entry) => entry.label === 'later'));

  const afterLater = scopedSource.indexOf('return total') + 2;
  const afterEntries = localSymbolEntries(index, afterLater);
  assert.ok(afterEntries.some((entry) => entry.label === 'later'));

  const genericIndex = buildSymbolIndex(genericSource);
  const genericBody = genericSource.indexOf('let T copy') + 4;
  const genericEntries = labelsWithCategory(localSymbolEntries(genericIndex, genericBody));
  assert.ok(genericEntries.includes('T:type:genericParameter'));
  assert.ok(genericEntries.includes('value:builtin:member'));
  assert.ok(genericEntries.includes('get:builtin:member'));

  assert.deepEqual(localSymbolEntries(undefined, 0), []);
  assert.deepEqual(localSymbolEntries(index), []);
});

test('completion entries filter by context, include local items and deduplicate labels', () => {
  const index = buildSymbolIndex(genericSource);
  const lineText = '        let T copy = self.value;';
  const lineOffset = genericSource.indexOf(lineText);
  const offset = lineOffset + '        let '.length;
  const typeContext = getCompletionContext(genericSource, lineText, '        let '.length, offset, index);
  assert.equal(typeContext.kind, 'types');

  const typeEntries = completionEntriesForContext(typeContext, genericSource, index, offset);
  assert.equal(new Set(typeEntries.map((entry) => entry.label)).size, typeEntries.length);
  const generic = typeEntries.find((entry) => entry.label === 'T');
  assert.equal(generic.kind, 'type');
  assert.equal(generic.category, 'genericParameter');
  assert.ok(typeEntries.some((entry) => entry.label === 'Box' && entry.category === 'localType'));
  assert.ok(typeEntries.some((entry) => entry.label === 'Color' && entry.category === 'localType'));
  assert.ok(typeEntries.some((entry) => entry.label === 'Handle' && entry.category === 'localType'));
  assert.equal(typeEntries.filter((entry) => entry.label === 'int').length, 1);

  const mainLine = '    let int n = ';
  const mainOffset = genericSource.indexOf(mainLine) + mainLine.length;
  const allContext = getCompletionContext(genericSource, '    let int n = 0;', mainLine.length, mainOffset, index);
  assert.equal(allContext.kind, 'all');
  const allEntries = completionEntriesForContext(allContext, genericSource, index, mainOffset);
  assert.equal(new Set(allEntries.map((entry) => entry.label)).size, allEntries.length);
  assert.ok(allEntries.some((entry) => entry.label === 'box' && entry.category === 'localBinding'));
  assert.ok(allEntries.some((entry) => entry.label === 'n' && entry.category === 'localBinding'));
  assert.ok(allEntries.some((entry) => entry.label === 'main' && entry.category === 'localFunction'));
  assert.ok(!allEntries.some((entry) => entry.label === 'T'));

  const importContext = getCompletionContext('import ', 'import ', 7, 7);
  const importEntries = completionEntriesForContext(
    importContext,
    'import list;\nimport "sub/util" as util;',
    index,
    0
  );
  assert.equal(new Set(importEntries.map((entry) => entry.label)).size, importEntries.length);
  assert.ok(importEntries.some((entry) => entry.label === 'memory' && entry.category === 'module'));
  assert.ok(importEntries.some((entry) => entry.label === 'list' && entry.category === 'module'));
  assert.ok(importEntries.some((entry) => entry.label === 'util' && entry.category === 'module'));

  const memberContext = {
    kind: 'members',
    members: [
      { label: 'x', kind: 'builtin', category: 'member', memberType: 'field' },
      { label: 'x', kind: 'builtin', category: 'member', memberType: 'field' },
      { label: 'run', kind: 'builtin', category: 'member', memberType: 'method' }
    ]
  };
  const memberEntries = completionEntriesForContext(memberContext);
  assert.deepEqual(memberEntries.map((entry) => entry.label), ['x', 'run']);
  assert.deepEqual(completionEntriesForContext({ kind: 'none' }, genericSource, index, 0), []);

  assert.equal(localTypeEntries(undefined, undefined).length, 0);
  assert.deepEqual(
    localTypeEntries(undefined, index).map((entry) => entry.label),
    ['Box', 'Color', 'Handle']
  );
  assert.deepEqual(
    localTypeEntries(genericSource).map((entry) => entry.label),
    ['Box', 'Color', 'Handle']
  );
  assert.deepEqual(
    importedModuleEntries(undefined, index).map((entry) => entry.label),
    ['list', 'util']
  );
  assert.deepEqual(importedModuleEntries('').length, 0);
});

test('member completion resolves self, impl targets, typed locals and type-qualified members conservatively', () => {
  const scopedIndex = buildSymbolIndex(scopedSource);
  const selfLine = '        return self.';
  const selfSource = scopedSource.replace('        return self.x;', `${selfLine}x;`);
  const selfIndex = buildSymbolIndex(selfSource);
  const selfOffset = selfSource.indexOf(selfLine) + selfLine.length;
  const selfContext = getCompletionContext(selfSource, `${selfLine}x;`, selfLine.length, selfOffset, selfIndex);
  assert.equal(selfContext.kind, 'members');
  assert.deepEqual(
    selfContext.members.map((entry) => `${entry.label}:${entry.memberType}:${entry.category}`),
    ['x:field:member', 'current:method:member']
  );

  const pointLine = '    let Point origin = Point.';
  const pointSource = scopedSource.replace(
    '    let Point origin = Point { x: 0 };',
    `${pointLine}{ x: 0 };`
  );
  const pointIndex = buildSymbolIndex(pointSource);
  const pointOffset = pointSource.indexOf(pointLine) + pointLine.length;
  const pointContext = getCompletionContext(pointSource, `${pointLine}{ x: 0 };`, pointLine.length, pointOffset, pointIndex);
  assert.equal(pointContext.kind, 'members');
  assert.deepEqual(
    pointContext.members.map((entry) => `${entry.label}:${entry.memberType}`),
    ['x:field', 'current:method']
  );

  const localLine = '    let int total = helper(origin.';
  const localOffset = scopedSource.indexOf(localLine) + localLine.length;
  const localContext = getCompletionContext(
    scopedSource,
    `${localLine}x);`,
    localLine.length,
    localOffset,
    scopedIndex
  );
  assert.equal(localContext.kind, 'members');
  assert.deepEqual(
    localContext.members.map((entry) => `${entry.label}:${entry.memberType}:${entry.category}`),
    ['x:field:member', 'current:method:member']
  );
  assert.equal(localContext.members[0].receiverType, 'Point');
  assert.equal(localContext.members[0].provenance, 'declared');

  const untypedSource = [
    'module untyped;',
    'struct Point { public int x; }',
    'int function helper(int value) { return value; }',
    'int function main() {',
    '    let unknown = helper(1);',
    '    let int y = unknown.',
    '    return y;',
    '}'
  ].join('\n');
  const untypedIndex = buildSymbolIndex(untypedSource);
  const untypedLine = '    let int y = unknown.';
  const untypedOffset = untypedSource.indexOf(untypedLine) + untypedLine.length;
  assert.deepEqual(
    getCompletionContext(untypedSource, untypedLine, untypedLine.length, untypedOffset, untypedIndex),
    { kind: 'none' }
  );

  const shadowSource = [
    'module shadow;',
    'struct Point { public int x; }',
    'int function main() {',
    '    let int Point = 1;',
    '    let int y = Point.',
    '    return y;',
    '}'
  ].join('\n');
  const shadowIndex = buildSymbolIndex(shadowSource);
  const shadowLine = '    let int y = Point.';
  const shadowOffset = shadowSource.indexOf(shadowLine) + shadowLine.length;
  assert.deepEqual(
    getCompletionContext(shadowSource, shadowLine, shadowLine.length, shadowOffset, shadowIndex),
    { kind: 'none' }
  );

  const implIndex = buildSymbolIndex(traitImplSource);
  const implLine = '        let int v = self.';
  const implOffset = traitImplSource.indexOf(implLine) + implLine.length;
  const implContext = getCompletionContext(
    traitImplSource,
    implLine,
    implLine.length,
    implOffset,
    implIndex
  );
  assert.equal(implContext.kind, 'members');
  assert.deepEqual(
    implContext.members.map((entry) => `${entry.label}:${entry.detail}`),
    ['show:Show for Box method', 'value:Box field']
  );
});
