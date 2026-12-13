'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const config = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'language-configuration.json'), 'utf8')
);

test('comments match the Nirqoba lexer', () => {
  assert.equal(config.comments.lineComment, '//');
  assert.deepEqual(config.comments.blockComment, ['/*', '*/']);
});

test('brackets and auto-closing pairs are declared', () => {
  assert.deepEqual(config.brackets, [['{', '}'], ['[', ']'], ['(', ')']]);

  const pairs = new Map();
  for (const pair of config.autoClosingPairs) {
    const open = typeof pair === 'string' ? pair : pair.open;
    const close = typeof pair === 'string' ? pair : pair.close;
    pairs.set(open, close);
  }

  assert.equal(pairs.get('{'), '}');
  assert.equal(pairs.get('['), ']');
  assert.equal(pairs.get('('), ')');
  assert.equal(pairs.get('"'), '"');
  assert.equal(pairs.get("'"), "'");

  const quotePair = config.autoClosingPairs.find(
    (pair) => typeof pair === 'object' && pair.open === '"'
  );
  assert.deepEqual(quotePair.notIn, ['string', 'comment']);
});

test('surrounding pairs cover brackets and quotes', () => {
  const pairs = config.surroundingPairs.map((pair) => pair.join(''));
  assert.ok(pairs.includes('{}'));
  assert.ok(pairs.includes('[]'));
  assert.ok(pairs.includes('()'));
  assert.ok(pairs.includes('""'));
  assert.ok(pairs.includes("''"));
});

test('indentation rules follow braces, not whitespace', () => {
  const increase = new RegExp(config.indentationRules.increaseIndentPattern);
  const decrease = new RegExp(config.indentationRules.decreaseIndentPattern);

  assert.ok(increase.test('int function main() {'));
  assert.ok(increase.test('    if (value > 0) {'));
  assert.ok(!increase.test('    return 0;'));
  assert.ok(!increase.test('}'));
  assert.ok(!increase.test('    }'));

  assert.ok(decrease.test('}'));
  assert.ok(decrease.test('    }'));
  assert.ok(!decrease.test('    value += 1;'));
});

test('onEnterRules compile and continue block comments', () => {
  assert.ok(Array.isArray(config.onEnterRules));
  assert.ok(config.onEnterRules.length > 0);

  for (const rule of config.onEnterRules) {
    assert.doesNotThrow(() => new RegExp(rule.beforeText));
    assert.ok(['indent', 'none'].includes(rule.action.indent));
  }

  const docRule = config.onEnterRules.find((rule) => rule.action.appendText === ' * ');
  assert.ok(docRule);
  assert.ok(new RegExp(docRule.beforeText).test('/** Summary'));
});

test('folding markers are valid region comments', () => {
  const start = new RegExp(config.folding.markers.start);
  const end = new RegExp(config.folding.markers.end);

  assert.ok(start.test('// #region helpers'));
  assert.ok(start.test('// region helpers'));
  assert.ok(end.test('// #endregion helpers'));
  assert.ok(end.test('    // endregion'));
  assert.ok(!start.test('// helper'));
});

test('wordPattern is a valid expression', () => {
  assert.doesNotThrow(() => new RegExp(config.wordPattern));
});
