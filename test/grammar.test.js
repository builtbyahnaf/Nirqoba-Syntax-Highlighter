'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const grammarPath = path.join(__dirname, '..', 'syntaxes', 'nirqoba.tmLanguage.json');
const grammar = JSON.parse(fs.readFileSync(grammarPath, 'utf8'));

function countCaptureGroups(source) {
  let count = 0;
  let inClass = false;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];

    if (char === '\\') {
      index += 1;
      continue;
    }
    if (inClass) {
      if (char === ']') {
        inClass = false;
      }
      continue;
    }
    if (char === '[') {
      inClass = true;
      continue;
    }
    if (char === '(') {
      if (source[index + 1] !== '?') {
        count += 1;
      } else if (source[index + 2] === '<' && !['=', '!'].includes(source[index + 3])) {
        count += 1;
      }
    }
  }

  return count;
}

function walkPatterns(patterns, where, visit) {
  patterns.forEach((rule, index) => {
    const location = `${where}[${index}]`;
    visit(rule, location);
    if (rule.patterns) {
      walkPatterns(rule.patterns, `${location}.patterns`, visit);
    }
  });
}

test('grammar has the expected identity', () => {
  assert.equal(grammar.scopeName, 'source.nrqba');
  assert.equal(grammar.name, 'Nirqoba');
  assert.ok(Array.isArray(grammar.patterns));
  assert.ok(grammar.repository);
});

test('root includes resolve to repository entries', () => {
  const seen = new Set();

  for (const pattern of grammar.patterns) {
    assert.ok(pattern.include, 'root patterns must be includes');
    assert.match(pattern.include, /^#[A-Za-z0-9_]+$/);
    const key = pattern.include.slice(1);
    assert.ok(grammar.repository[key], `missing repository entry for ${pattern.include}`);
    assert.ok(!seen.has(key), `duplicate root include ${pattern.include}`);
    seen.add(key);
  }
});

test('comments, strings and characters take precedence', () => {
  const includeIndex = (name) => grammar.patterns.findIndex((p) => p.include === `#${name}`);

  assert.equal(includeIndex('comments'), 0);
  assert.ok(includeIndex('strings') < includeIndex('keywords'));
  assert.ok(includeIndex('characters') < includeIndex('keywords'));
  assert.ok(includeIndex('strings') < includeIndex('declarations'));
  assert.ok(includeIndex('comments') < includeIndex('declarations'));
});

test('every rule is well formed and uses a Nirqoba scope', () => {
  for (const [key, entry] of Object.entries(grammar.repository)) {
    assert.ok(Array.isArray(entry.patterns), `${key} must have patterns`);

    walkPatterns(entry.patterns, key, (rule, location) => {
      const hasMatch = typeof rule.match === 'string';
      const hasBegin = typeof rule.begin === 'string';
      const hasInclude = typeof rule.include === 'string';

      assert.ok(
        [hasMatch, hasBegin, hasInclude].filter(Boolean).length === 1,
        `${location} must have exactly one of match, begin or include`
      );

      if (hasBegin) {
        assert.equal(typeof rule.end, 'string', `${location} has begin but no end`);
        assert.doesNotThrow(() => new RegExp(rule.end), `${location} has an invalid end regex`);
      }

      if (hasMatch || hasBegin) {
        assert.equal(typeof rule.name, 'string', `${location} has no scope name`);
        assert.match(rule.name, /^[a-z0-9][a-z0-9.-]*\.nirqoba$/, `${location} scope is unconventional`);
      }

      if (hasMatch) {
        assert.doesNotThrow(() => new RegExp(rule.match), `${location} has an invalid regex`);
      }

      if (rule.captures) {
        const groups = hasMatch ? countCaptureGroups(rule.match) : countCaptureGroups(rule.begin);
        for (const key of Object.keys(rule.captures)) {
          assert.match(key, /^\d+$/, `${location} capture key ${key} is not a number`);
          assert.ok(Number(key) <= groups, `${location} capture ${key} exceeds ${groups} groups`);
          assert.match(
            rule.captures[key].name,
            /^[a-z0-9][a-z0-9.-]*\.nirqoba$/,
            `${location} capture ${key} scope is unconventional`
          );
        }
      }
    });
  }
});

test('no duplicate match expressions inside a repository entry', () => {
  for (const [key, entry] of Object.entries(grammar.repository)) {
    const matches = new Set();
    for (const rule of entry.patterns) {
      if (typeof rule.match !== 'string') {
        continue;
      }
      assert.ok(!matches.has(rule.match), `${key} has a duplicate match expression`);
      matches.add(rule.match);
    }
  }
});

test('long lines tokenize without pathological backtracking', async () => {
  const { tokenizeLine } = require('../scripts/grammar-harness');
  const { performance } = require('node:perf_hooks');
  const cases = [
    '0'.repeat(4000) + ';',
    'a'.repeat(4000) + '(1);',
    'a.'.repeat(2000) + 'b;',
    '"' + 'x'.repeat(4000) + '";'
  ];

  for (const line of cases) {
    const started = performance.now();
    await tokenizeLine(line);
    const elapsed = performance.now() - started;
    assert.ok(
      elapsed < 5000,
      `tokenizing a ${line.length}-character line took ${elapsed.toFixed(0)} ms`
    );
  }
});

test('required syntax groups are present', () => {
  const required = [
    'comments',
    'strings',
    'characters',
    'numbers',
    'declarations',
    'keywords',
    'constants',
    'builtins',
    'types',
    'functions',
    'operators',
    'punctuation'
  ];

  for (const name of required) {
    assert.ok(grammar.repository[name], `missing ${name} group`);
  }
});
