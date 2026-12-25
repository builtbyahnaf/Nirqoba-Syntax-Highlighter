'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { analyze } = require('../src/diagnostics');
const { buildSymbolIndex } = require('../src/symbolIndex');
const { computeSemanticTokens, TOKEN_TYPES, TOKEN_MODIFIERS } = require('../src/semanticTokens');
const { computeFoldingRanges } = require('../src/foldingRanges');
const { chainForOffset } = require('../src/selectionRanges');
const { getSignatureHelp } = require('../src/signatureHelp');
const { formatDocument } = require('../src/formatter');

const editorDir = path.join(__dirname, 'fixtures', 'editor');

function loadFixture(name) {
  return fs.readFileSync(path.join(editorDir, name), 'utf8');
}

function readEditorFixtures() {
  return fs
    .readdirSync(editorDir)
    .filter((name) => name.endsWith('.nrqba'))
    .sort()
    .map((name) => ({ name, text: loadFixture(name) }));
}

function assertNestedSelection(chain) {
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
    assert.ok(startsBefore && endsAfter);
  }
}

function assertValidSemanticTokens(text, tokens) {
  const lines = text.split('\n');
  for (const token of tokens) {
    assert.ok(token.line >= 0 && token.line < lines.length);
    assert.ok(token.character >= 0);
    assert.ok(token.length > 0);
    assert.ok(token.character + token.length <= lines[token.line].length);
    assert.ok(TOKEN_TYPES.includes(token.tokenType));
    for (const modifier of token.tokenModifiers) {
      assert.ok(TOKEN_MODIFIERS.includes(modifier));
    }
  }
}

function assertValidFolding(text, ranges) {
  const lineCount = text.split('\n').length;
  for (const range of ranges) {
    assert.ok(range.start >= 0);
    assert.ok(range.end > range.start);
    assert.ok(range.end < lineCount);
  }
}

test('every editor fixture is safe across diagnostics, structure, formatting and editor providers', () => {
  const fixtures = readEditorFixtures();
  assert.deepEqual(fixtures.map((fixture) => fixture.name), [
    'editor_formatting.expected.nrqba',
    'editor_formatting.nrqba',
    'editor_incomplete.nrqba',
    'editor_malformed.nrqba',
    'editor_showcase.nrqba'
  ]);

  for (const fixture of fixtures) {
    const index = buildSymbolIndex(fixture.text);
    let diagnostics;
    assert.doesNotThrow(() => {
      diagnostics = analyze(fixture.text);
    });
    assert.ok(Array.isArray(diagnostics));

    const tokens = computeSemanticTokens(index);
    assertValidSemanticTokens(fixture.text, tokens);

    const folding = computeFoldingRanges(index);
    assertValidFolding(fixture.text, folding);

    for (const offset of [0, Math.floor(fixture.text.length / 2), fixture.text.length]) {
      let chain;
      assert.doesNotThrow(() => {
        chain = chainForOffset(index, offset);
      });
      assertNestedSelection(chain);
    }

    const formatted = formatDocument(fixture.text);
    assert.equal(formatDocument(formatted), formatted);
    assert.equal(typeof formatted, 'string');
  }
});

test('showcase fixture drives signatures, folding and semantic declarations', () => {
  const text = loadFixture('editor_showcase.nrqba');
  assert.deepEqual(analyze(text), []);
  const index = buildSymbolIndex(text);
  assert.equal(computeSemanticTokens(index).length, 46);
  assert.deepEqual(computeFoldingRanges(index), [
    { start: 2, end: 3 },
    { start: 6, end: 18 },
    { start: 10, end: 13 },
    { start: 15, end: 17 },
    { start: 20, end: 21 },
    { start: 22, end: 30 },
    { start: 32, end: 36 }
  ]);

  const combinePosition = text.indexOf('combine(10, ') + 'combine(10, '.length;
  const help = getSignatureHelp(index, combinePosition);
  assert.equal(help.signatures[0].label, 'int function combine(int left, int right)');
  assert.equal(help.activeParameter, 1);

  const memberHelp = getSignatureHelp(index, text.indexOf('item.current(') + 'item.current('.length);
  assert.equal(memberHelp.signatures[0].label, 'public int function current()');
  assert.deepEqual(memberHelp.signatures[0].parameters, []);
  assert.equal(formatDocument(text), text);
});

test('incomplete fixture remains usable while reporting its missing terminator', () => {
  const text = loadFixture('editor_incomplete.nrqba');
  assert.deepEqual(analyze(text).map((diagnostic) => diagnostic.code), ['NRQ1003']);
  const index = buildSymbolIndex(text);

  const outerPosition = text.indexOf('add(1, add(2, 3), ') + 'add(1, add(2, 3), '.length;
  const outer = getSignatureHelp(index, outerPosition);
  assert.equal(outer.signatures[0].label, 'int function add(int a, int b)');
  assert.equal(outer.activeParameter, 1);

  const innerPosition = text.indexOf('add(2, ') + 'add(2, '.length;
  const inner = getSignatureHelp(index, innerPosition);
  assert.equal(inner.signatures[0].label, 'int function add(int a, int b)');
  assert.equal(inner.activeParameter, 1);

  const tokens = computeSemanticTokens(index);
  assert.ok(tokens.length > 0);
  assertValidSemanticTokens(text, tokens);
  assert.ok(computeFoldingRanges(index).some((range) => range.start === 9));

  assert.equal(formatDocument(text), text);
});

test('malformed fixture yields verified diagnostics while every provider stays safe', () => {
  const text = loadFixture('editor_malformed.nrqba');
  assert.deepEqual(analyze(text).map((diagnostic) => diagnostic.code), [
    'NRQ1005',
    'NRQ1003',
    'NRQ1004'
  ]);
  const index = buildSymbolIndex(text);
  const tokens = computeSemanticTokens(index);
  assertValidSemanticTokens(text, tokens);
  assert.ok(tokens.length > 0);

  const folding = computeFoldingRanges(index);
  assertValidFolding(text, folding);

  for (const needle of ['Broken', 'value', 'return', '\n']) {
    const offset = text.indexOf(needle);
    const chain = chainForOffset(index, offset);
    assertNestedSelection(chain);
    assert.deepEqual(chain[chain.length - 1], {
      start: { line: 0, character: 0 },
      end: {
        line: text.split('\n').length - 1,
        character: text.split('\n')[text.split('\n').length - 1].length
      }
    });
  }

  assert.equal(formatDocument(text), text);
  const brokenCall = text.indexOf('(int value {') + 1;
  assert.equal(getSignatureHelp(index, brokenCall), undefined);
});

test('formatting fixture matches its snapshot and the snapshot is stable', () => {
  const source = loadFixture('editor_formatting.nrqba');
  const expected = loadFixture('editor_formatting.expected.nrqba');
  assert.notEqual(source, expected);
  assert.equal(formatDocument(source), expected);
  assert.equal(formatDocument(expected), expected);
  assert.deepEqual(analyze(source), []);
  assert.deepEqual(analyze(expected), []);
  assert.equal(computeSemanticTokens(buildSymbolIndex(source)).length, 49);
  assert.equal(
    computeSemanticTokens(buildSymbolIndex(expected)).length,
    49
  );
  assert.deepEqual(
    computeFoldingRanges(buildSymbolIndex(source)),
    computeFoldingRanges(buildSymbolIndex(expected))
  );
});
