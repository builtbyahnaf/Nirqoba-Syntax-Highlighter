'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSymbolIndex } = require('../src/symbolIndex');
const { computeFoldingRanges } = require('../src/foldingRanges');

const showcase = fs.readFileSync(
  path.join(__dirname, 'fixtures', 'editor', 'editor_showcase.nrqba'),
  'utf8'
);

const custom = [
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

function assertValidRanges(ranges, lineCount) {
  const seen = new Set();
  let previous;
  for (const range of ranges) {
    assert.ok(Number.isInteger(range.start));
    assert.ok(Number.isInteger(range.end));
    assert.ok(range.start >= 0);
    assert.ok(range.end > range.start, `range ${range.start}-${range.end} must span lines`);
    assert.ok(range.end < lineCount);
    const key = `${range.start}|${range.end}`;
    assert.equal(seen.has(key), false, `duplicate range ${key}`);
    seen.add(key);
    if (previous) {
      assert.ok(
        range.start > previous.start || (range.start === previous.start && range.end <= previous.end),
        'ranges must be ordered by start and keep outer ranges first'
      );
    }
    previous = range;
  }
}

test('folding ranges for the showcase fixture are exact and cached', () => {
  const index = buildSymbolIndex(showcase);
  const ranges = computeFoldingRanges(index);
  assert.deepEqual(ranges, [
    { start: 2, end: 3 },
    { start: 6, end: 18 },
    { start: 10, end: 13 },
    { start: 15, end: 17 },
    { start: 20, end: 21 },
    { start: 22, end: 30 },
    { start: 32, end: 36 }
  ]);
  assert.equal(index.foldingRanges, ranges);
  assert.equal(computeFoldingRanges(index), ranges);
  assertValidRanges(ranges, showcase.split('\n').length);
});

test('folding covers declarations, nested blocks, comments and import groups', () => {
  const index = buildSymbolIndex(custom);
  const ranges = computeFoldingRanges(index);
  assert.deepEqual(ranges, [
    { start: 1, end: 2 },
    { start: 4, end: 5 },
    { start: 6, end: 12 },
    { start: 9, end: 11 },
    { start: 13, end: 19 }
  ]);
  assertValidRanges(ranges, custom.split('\n').length);

  const inner = ranges.find((range) => range.start === 9);
  const outer = ranges.find((range) => range.start === 6);
  assert.ok(inner.start > outer.start && inner.end < outer.end);
});

test('multiline type declarations fold to their terminator line', () => {
  const text = [
    'module types;',
    'type Callback = fn(int, int) ->',
    '    int;',
    'type Short = int;',
    'type Generic<T> =',
    '    list.List<T>;'
  ].join('\n');
  const ranges = computeFoldingRanges(buildSymbolIndex(text));
  assertValidRanges(ranges, text.split('\n').length);
  assert.deepEqual(ranges, [
    { start: 1, end: 2 },
    { start: 4, end: 5 }
  ]);
});

test('non-contiguous imports fold as separate groups and single-line imports do not fold', () => {
  const text = [
    'module imports;',
    'import list;',
    'import string;',
    '',
    'import set;',
    'import hashmap;',
    'int function main() {',
    '    return 0;',
    '}',
    'import option;'
  ].join('\n');
  const ranges = computeFoldingRanges(buildSymbolIndex(text));
  assertValidRanges(ranges, text.split('\n').length);
  assert.deepEqual(ranges, [
    { start: 1, end: 2 },
    { start: 4, end: 5 },
    { start: 6, end: 8 }
  ]);
});

test('folding stays safe on empty, incomplete and malformed input', () => {
  assert.deepEqual(computeFoldingRanges(buildSymbolIndex('')), []);
  assert.deepEqual(computeFoldingRanges(buildSymbolIndex('module m;\nint x = 1;\n')), []);
  assert.deepEqual(computeFoldingRanges(buildSymbolIndex('int function f() { return 1; }')), []);

  const malformed = 'module m;\nstruct Broken {\n  int function f( {\n    return 1;\n';
  const malformedRanges = computeFoldingRanges(buildSymbolIndex(malformed));
  assertValidRanges(malformedRanges, malformed.split('\n').length);
  assert.deepEqual(malformedRanges, [{ start: 1, end: 3 }]);

  const incomplete = 'module m;\nint function main() {\n    if (true) {\n        return 1;\n';
  const incompleteRanges = computeFoldingRanges(buildSymbolIndex(incomplete));
  for (const range of incompleteRanges) {
    assert.ok(range.end > range.start);
    assert.ok(range.start >= 0);
  }
  assert.ok(incompleteRanges.some((range) => range.start === 1));

  const unclosedComment = ['module m;', '/* still open', 'line'].join('\n');
  const commentRanges = computeFoldingRanges(buildSymbolIndex(unclosedComment));
  assertValidRanges(commentRanges, unclosedComment.split('\n').length);
  assert.deepEqual(commentRanges, [{ start: 1, end: 2 }]);
});

