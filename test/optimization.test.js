'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { tokenize, parseSymbols } = require('../src/parser');
const {
  SCOPE_KINDS,
  buildSymbolIndex,
  scopeAt,
  recordAtOffset,
  getDefinition,
  getReferences,
  getRenameRanges
} = require('../src/symbolIndex');
const { analyze, diagnoseIndex, diagnoseDuplicates } = require('../src/diagnostics');
const {
  getCompletionContext,
  completionEntriesForContext,
  localTypeEntries,
  importedModuleEntries
} = require('../src/languageService');

const fixtureDir = path.join(__dirname, 'fixtures');

function naiveScopeAt(index, offset) {
  let best;
  const visit = (record) => {
    if (
      offset < record.declaration.startOffset ||
      offset > record.declaration.endOffset
    ) {
      return;
    }
    if (SCOPE_KINDS.has(record.kind)) {
      if (!best || record.declaration.startOffset >= best.declaration.startOffset) {
        best = record;
      }
    }
    for (const child of record.children) {
      visit(child);
    }
  };
  for (const root of index.roots) {
    visit(root);
  }
  return best;
}

function naiveRecordAtOffset(index, offset) {
  for (const record of index.records) {
    if (record.kind === 'impl') {
      continue;
    }
    if (offset >= record.selection.startOffset && offset <= record.selection.endOffset) {
      return record;
    }
  }
  return undefined;
}

function representativeOffsets(index, text) {
  const offsets = new Set([0, text.length]);
  for (const token of index.codeTokens) {
    offsets.add(token.start);
    offsets.add(token.end);
    offsets.add(Math.max(0, token.start - 1));
    offsets.add(Math.min(text.length, token.end + 1));
  }
  for (const record of index.records) {
    offsets.add(record.declaration.startOffset);
    offsets.add(record.declaration.endOffset);
    offsets.add(Math.max(0, record.declaration.startOffset - 1));
    offsets.add(Math.min(text.length, record.declaration.endOffset + 1));
  }
  for (let offset = 0; offset <= text.length; offset += 17) {
    offsets.add(offset);
  }
  return offsets;
}

test('scope interval lookup matches full-tree traversal for fixtures and malformed input', () => {
  const inputs = fs
    .readdirSync(fixtureDir)
    .filter((name) => name.endsWith('.nrqba'))
    .sort()
    .map((name) => fs.readFileSync(path.join(fixtureDir, name), 'utf8'));
  inputs.push([
    'module overlap;',
    'struct Outer {',
    '    public int value;',
    '    int function read() {',
    '        let int local = self.value;',
    '        return local;',
    '    }',
    '}',
    'struct Broken {',
    'int function after() { return 0; }',
    'impl Missing {',
    'type Handle;'
  ].join('\n'));
  inputs.push([
    'module shadow;',
    'int function outer(int arg) {',
    '    int function inner() { return arg; }',
    '    struct Local { public int field; }',
    '    return inner();',
    '}'
  ].join('\n'));

  for (const text of inputs) {
    const index = buildSymbolIndex(text, { documentId: 'file:///scope-check.nrqba' });
    for (const offset of representativeOffsets(index, text)) {
      assert.equal(
        scopeAt(index, offset),
        naiveScopeAt(index, offset),
        `scope mismatch at offset ${offset}`
      );
    }
  }
});

test('all offsets in a compact nested document match the naive scope traversal', () => {
  const text = [
    'module all_offsets;',
    'struct Outer {',
    '    public int value;',
    '    int function read(int arg) {',
    '        let int local = self.value + arg;',
    '        return local;',
    '    }',
    '}',
    'int function use(Outer o) { return o.value; }'
  ].join('\n');
  const index = buildSymbolIndex(text);

  for (let offset = 0; offset <= text.length; offset += 1) {
    assert.equal(scopeAt(index, offset), naiveScopeAt(index, offset), `offset ${offset}`);
  }
});

test('binary-search declaration lookup matches the sequential scan', () => {
  for (const file of fs.readdirSync(fixtureDir).filter((name) => name.endsWith('.nrqba'))) {
    const text = fs.readFileSync(path.join(fixtureDir, file), 'utf8');
    const index = buildSymbolIndex(text);
    const offsets = representativeOffsets(index, text);

    for (const offset of offsets) {
      assert.equal(
        recordAtOffset(index, offset),
        naiveRecordAtOffset(index, offset),
        `${file}: declaration mismatch at offset ${offset}`
      );
    }
  }
});

test('tokenizer keeps exact positions for multiline comments, escapes and CRLF', () => {
  const text = [
    'module tokens;',
    '/* first line',
    '   second { line',
    '*/',
    'let string plain = "open',
    '// trailing comment }',
    'int value = 0;'
  ].join('\r\n');
  const tokens = tokenize(text);
  const comment = tokens.find((token) => token.type === 'comment' && token.value.startsWith('/*'));
  const lineComment = tokens.find((token) => token.type === 'comment' && token.value.startsWith('//'));
  const unterminated = tokens.find((token) => token.type === 'string' && token.value.startsWith('"open'));
  const intToken = tokens.find((token) => token.value === 'int');

  assert.ok(comment);
  assert.equal(comment.line, 1);
  assert.equal(comment.endLine, 3);
  assert.equal(comment.endColumn, 2);
  assert.equal(text.slice(comment.start, comment.end), comment.value);

  assert.ok(lineComment);
  assert.equal(lineComment.line, 5);
  assert.equal(lineComment.endLine, 5);
  assert.equal(lineComment.end, text.indexOf('\n', lineComment.start));

  assert.ok(unterminated);
  assert.equal(unterminated.line, 4);
  assert.equal(unterminated.endLine, 4);

  assert.ok(intToken);
  assert.equal(intToken.line, 6);
  assert.equal(intToken.column, 0);

  for (const token of tokens) {
    assert.equal(text.slice(token.start, token.end), token.value);
  }

  const backslash = String.fromCharCode(92);
  const lfText = [
    'module tokens;',
    `let string escaped = "a${backslash}`,
    'b";',
    'int value = 0;'
  ].join('\n');
  const lfTokens = tokenize(lfText);
  const escaped = lfTokens.find((token) => token.type === 'string' && token.value.startsWith('"a'));
  const intAfterEscape = lfTokens.find((token) => token.value === 'int');

  assert.ok(escaped);
  assert.equal(escaped.line, 1);
  assert.equal(escaped.endLine, 2);
  assert.equal(escaped.value, `"a${backslash}\nb"`);
  assert.ok(intAfterEscape);
  assert.equal(intAfterEscape.line, 3);
  assert.equal(intAfterEscape.column, 0);
});

test('tokenizer selects the longest multi-character operators', () => {
  const text = 'a <<= b >>= c ... -> => :: == != <= >= && || += -= *= /= %= |= &= ^= << >> ++ -- **';
  const punctuation = tokenize(text)
    .filter((token) => token.type === 'punctuation')
    .map((token) => token.value);

  assert.deepEqual(punctuation, [
    '<<=', '>>=', '...', '->', '=>', '::', '==', '!=', '<=', '>=', '&&', '||',
    '+=', '-=', '*=', '/=', '%=', '|=', '&=', '^=', '<<', '>>', '++', '--', '**'
  ]);
});

test('parsed symbols never expose temporary parser fields', () => {
  const symbols = parseSymbols([
    'module fields;',
    'struct Point { public int x; }',
    'enum Shape { Point }',
    'impl Sized for Point { int function size() { return 0; } }',
    'int function area(Point p) { return 0; }'
  ].join('\n'));
  const visit = (list) => {
    for (const symbol of list) {
      assert.equal(Object.prototype.hasOwnProperty.call(symbol, '_open'), false);
      assert.equal(Object.prototype.hasOwnProperty.call(symbol, '_close'), false);
      visit(symbol.children);
    }
  };
  visit(symbols);
  assert.ok(!JSON.stringify(symbols).includes('_open'));
  assert.ok(!JSON.stringify(symbols).includes('_close'));
});

test('cached-index completion paths match the text-based paths', () => {
  const text = [
    'module completion;',
    'import "lib/std/math" as math_lib;',
    'import list;',
    '// struct Ghost { }',
    'struct Point { public int x; }',
    'class Counter { private int count; public int function next() { return self.count; } }',
    'interface Sized { }',
    'enum Shape { Point }',
    'type Handle = ptr void;',
    'int function main() {',
    '    let ',
    '    return self.',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text, { documentId: 'file:///completion.nrqba' });

  assert.deepEqual(localTypeEntries(text), localTypeEntries('', index));
  assert.deepEqual(importedModuleEntries(text), importedModuleEntries('', index));

  const prefixes = ['let ', 'import ', 'memory.', ''];
  for (const prefix of prefixes) {
    const context = getCompletionContext(text, prefix, prefix.length, 0);
    assert.deepEqual(
      completionEntriesForContext(context, text),
      completionEntriesForContext(context, '', index),
      `completion entries differ for ${JSON.stringify(prefix)}`
    );
  }

  const selfPrefix = '    return self.';
  const offset = text.indexOf('self.') + 'self.'.length;
  const contextWithoutIndex = getCompletionContext(text, selfPrefix, selfPrefix.length, offset);
  const contextWithIndex = getCompletionContext('', selfPrefix, selfPrefix.length, offset, index);
  assert.equal(contextWithIndex.kind, 'members');
  assert.deepEqual(contextWithIndex, contextWithoutIndex);
});

test('diagnostics share the prebuilt index and duplicate groups', () => {
  const text = [
    'module shared;',
    'int function duplicate() { return 1; }',
    'int function duplicate() { return 2; }',
    'struct Broken {'
  ].join('\n');
  const index = buildSymbolIndex(text, { documentId: 'file:///shared.nrqba' });

  assert.deepEqual(diagnoseIndex(index), analyze(text, { documentId: 'file:///shared.nrqba' }));
  assert.ok(index.duplicateGroups instanceof Map);
  assert.deepEqual(diagnoseDuplicates(index), diagnoseDuplicates({ records: index.records, duplicateGroups: undefined }));
});

test('reference ranges stay ordered and rename covers references before and after declarations', () => {
  const text = [
    'module ordering;',
    'int function main() {',
    '    let Point p = Point { x: 1 };',
    '    return use(p) + helper();',
    '}',
    'struct Point { public int x; }',
    'int function use(Point p) { return p.x; }',
    'int function helper() { return 1; }'
  ].join('\n');
  const index = buildSymbolIndex(text);
  const helperOffset = text.indexOf('helper()') + 1;
  const pointOffset = text.indexOf('Point {') + 1;

  const helperReferences = getReferences(index, helperOffset, true);
  assert.equal(helperReferences.ranges.length, 2);
  assert.equal(helperReferences.ranges[0].start.line, 7);
  assert.equal(helperReferences.ranges[1].start.line, 3);

  const pointReferences = getReferences(index, pointOffset, false);
  assert.deepEqual(pointReferences.ranges.map((range) => range.start.line), [2, 2, 6]);
  const pointWithDeclaration = getReferences(index, pointOffset, true);
  assert.equal(pointWithDeclaration.ranges.length, 4);
  assert.equal(pointWithDeclaration.ranges[0].start.line, 5);
  assert.deepEqual(
    pointWithDeclaration.ranges.slice(1).map((range) => range.start.line),
    [2, 2, 6]
  );

  const rename = getRenameRanges(index, pointOffset, 'Node');
  assert.equal(rename.ranges.length, 4);
  assert.equal(rename.ranges[0].start.line, 5);
  assert.deepEqual(rename.ranges.slice(1).map((range) => range.start.line), [2, 2, 6]);
});

test('large documents keep exact lookup, scope and rename results', () => {
  const units = 250;
  const parts = ['module large;', ''];
  for (let index = 0; index < units; index += 1) {
    parts.push(`struct Item${index}<T> {`);
    parts.push(`    public int field_${index};`);
    parts.push('}');
    parts.push(`int function compute_${index}(int value) {`);
    parts.push('    var int total = value;');
    if (index > 0) {
      parts.push('    total += compute_0(value);');
    }
    parts.push('    return total;');
    parts.push('}');
    parts.push('');
  }
  const text = parts.join('\n');
  const index = buildSymbolIndex(text, { documentId: 'file:///large-check.nrqba' });

  assert.equal(analyze(text).length, 0);
  assert.equal(index.records.filter((record) => record.kind === 'struct').length, units);
  assert.equal(index.records.filter((record) => record.kind === 'field').length, units);
  assert.equal(index.records.filter((record) => record.kind === 'function').length, units);

  const callOffset = text.indexOf('compute_0(value)') + 1;
  const definition = getDefinition(index, callOffset);
  assert.equal(definition.record.name, 'compute_0');
  assert.equal(definition.range.start.line, 5);
  assert.equal(getReferences(index, callOffset, true).ranges.length, units);
  assert.equal(getRenameRanges(index, callOffset, 'calculate').ranges.length, units);

  const offsets = [0, callOffset, text.length];
  for (let position = 0; position < index.codeTokens.length; position += 97) {
    offsets.push(index.codeTokens[position].start);
  }
  for (const offset of offsets) {
    assert.equal(scopeAt(index, offset), naiveScopeAt(index, offset), `large offset ${offset}`);
    assert.equal(recordAtOffset(index, offset), naiveRecordAtOffset(index, offset));
  }
});
