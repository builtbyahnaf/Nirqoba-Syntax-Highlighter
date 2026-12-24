'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSymbolIndex } = require('../src/symbolIndex');
const {
  chainForOffset,
  selectionRangesAt,
  offsetRange
} = require('../src/selectionRanges');

const source = [
  'module fold;',
  'import list;',
  'import string;',
  'type Handle = ptr void;',
  '/* block',
  '   comment */',
  'struct Pair<A, B> {',
  '    public A first;',
  '    public B second;',
  '    public int function sum() {',
  '        return 1;',
  '    }',
  '}',
  'int function main() {',
  '    let int x = 1;',
  '    if (x > 0) {',
  '        return x;',
  '    }',
  '    return 0;',
  '}'
].join('\n');

function assertNestedChain(chain) {
  assert.ok(chain.length >= 1);
  for (let position = 1; position < chain.length; position += 1) {
    const outer = chain[position];
    const inner = chain[position - 1];
    const startsBefore =
      outer.start.line < inner.start.line ||
      (outer.start.line === inner.start.line && outer.start.character <= inner.start.character);
    const endsAfter =
      outer.end.line > inner.end.line ||
      (outer.end.line === inner.end.line && outer.end.character >= inner.end.character);
    assert.ok(startsBefore && endsAfter, `range ${position} must contain range ${position - 1}`);
    assert.notDeepEqual(outer, inner, 'chain must not repeat identical ranges');
  }
}

test('offsetRange converts offsets to line and character positions', () => {
  const text = 'abc\ndef\n';
  assert.deepEqual(offsetRange(text, 0, 3), {
    start: { line: 0, character: 0 },
    end: { line: 0, character: 3 }
  });
  assert.deepEqual(offsetRange(text, 4, 7), {
    start: { line: 1, character: 0 },
    end: { line: 1, character: 3 }
  });
  assert.deepEqual(offsetRange(text, 0, text.length), {
    start: { line: 0, character: 0 },
    end: { line: 2, character: 0 }
  });
  assert.deepEqual(offsetRange('', 0, 0), {
    start: { line: 0, character: 0 },
    end: { line: 0, character: 0 }
  });
});

test('selection chain grows from token to statement to block to declaration to document', () => {
  const index = buildSymbolIndex(source);
  const offset = source.indexOf('return x;') + 4;
  const chain = chainForOffset(index, offset);
  assert.deepEqual(chain, [
    { start: { line: 16, character: 8 }, end: { line: 16, character: 14 } },
    { start: { line: 16, character: 8 }, end: { line: 16, character: 17 } },
    { start: { line: 15, character: 15 }, end: { line: 17, character: 5 } },
    { start: { line: 13, character: 0 }, end: { line: 19, character: 1 } },
    { start: { line: 0, character: 0 }, end: { line: 19, character: 1 } }
  ]);
  assertNestedChain(chain);

  const outer = selectionRangesAt(index, [offset]);
  assert.equal(outer.length, 1);
  assert.deepEqual(outer[0], chain[chain.length - 1]);

  const multiple = selectionRangesAt(index, [offset, source.indexOf('module') + 2]);
  assert.equal(multiple.length, 2);
  assert.deepEqual(multiple[0], chain[chain.length - 1]);
  assertNestedChain(chainForOffset(index, source.indexOf('module') + 2));
});

test('selection chains include enclosing blocks and stay valid for whitespace offsets', () => {
  const index = buildSymbolIndex(source);
  const inCall = chainForOffset(index, source.indexOf('Pair<A, B>') + 7);
  assertNestedChain(inCall);
  assert.deepEqual(inCall[0], {
    start: { line: 6, character: 13 },
    end: { line: 6, character: 14 }
  });
  assert.ok(inCall.some((range) => range.start.line === 6 && range.end.line === 12));

  const blankLine = source.indexOf('\n\n');
  const whitespaceChain = chainForOffset(index, blankLine + 1);
  assertNestedChain(whitespaceChain);
  for (const range of whitespaceChain) {
    assert.ok(range.start.line <= range.end.line);
  }

  const atEnd = chainForOffset(index, source.length);
  assertNestedChain(atEnd);
  assert.deepEqual(atEnd[atEnd.length - 1], offsetRange(source, 0, source.length));

  assert.deepEqual(selectionRangesAt(index, []), []);
});

test('selection ranges stay safe on empty, incomplete and malformed documents', () => {
  const emptyIndex = buildSymbolIndex('');
  const emptyChain = chainForOffset(emptyIndex, 0);
  assert.deepEqual(emptyChain, [
    { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }
  ]);
  assertNestedChain(emptyChain);

  const malformed = 'module broken;\nstruct Broken {\n    public int function (int value {\n        return value;\n    }\n}\n';
  const malformedIndex = buildSymbolIndex(malformed);
  for (const needle of ['Broken', 'value', 'return', '\n']) {
    const offset = malformed.indexOf(needle);
    let chain;
    assert.doesNotThrow(() => {
      chain = chainForOffset(malformedIndex, offset);
    });
    assertNestedChain(chain);
    const outer = chain[chain.length - 1];
    assert.equal(outer.start.line, 0);
    assert.ok(outer.end.line >= 0);
  }

  const incomplete = 'module incomplete;\nint function add(int a, int b) {\n    return add(1, add(2, 3), \n';
  const incompleteIndex = buildSymbolIndex(incomplete);
  for (const offset of [0, incomplete.length, incomplete.indexOf('add(2'), incomplete.indexOf('return')]) {
    let chain;
    assert.doesNotThrow(() => {
      chain = chainForOffset(incompleteIndex, offset);
    });
    assertNestedChain(chain);
  }
});

