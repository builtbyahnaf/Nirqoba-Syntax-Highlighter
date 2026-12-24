'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tokenizeText } = require('../scripts/grammar-harness');

const snippetPath = path.join(__dirname, '..', 'snippets', 'nirqoba.json');
const snippets = JSON.parse(fs.readFileSync(snippetPath, 'utf8'));

function resolveDefaults(body) {
  return body
    .join('\n')
    .replace(/\$\{\d+:([^}]*)\}/g, '$1')
    .replace(/\$\{\d+\}/g, '')
    .replace(/\$\d+/g, '');
}

function checkBalanced(text, label) {
  const stack = [];
  const closing = { '}': '{', ']': '[', ')': '(' };
  let state = 'code';

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];

    if (state === 'code') {
      if (char === '"' || char === "'") {
        state = char;
      } else if (char === '/' && next === '/') {
        state = 'line';
        index += 1;
      } else if (char === '/' && next === '*') {
        state = 'block';
        index += 1;
      } else if ('{[('.includes(char)) {
        stack.push(char);
      } else if ('}])'.includes(char)) {
        assert.equal(stack.pop(), closing[char], `${label}: unbalanced ${char}`);
      }
    } else if (state === 'line') {
      if (char === '\n') {
        state = 'code';
      }
    } else if (state === 'block') {
      if (char === '*' && next === '/') {
        state = 'code';
        index += 1;
      }
    } else if (char === '\\') {
      index += 1;
    } else if (char === state || char === '\n') {
      state = 'code';
    }
  }

  assert.equal(stack.length, 0, `${label}: unclosed delimiter`);
  assert.equal(state, 'code', `${label}: unterminated string or comment`);
}

test('every snippet has a valid shape and unique prefix', () => {
  const prefixes = new Set();

  for (const [name, snippet] of Object.entries(snippets)) {
    assert.equal(typeof name, 'string');
    assert.equal(typeof snippet.prefix, 'string', `${name} needs a string prefix`);
    assert.match(snippet.prefix, /^[a-z][a-z0-9]*$/, `${name} prefix is malformed`);
    assert.ok(!prefixes.has(snippet.prefix), `duplicate prefix ${snippet.prefix}`);
    prefixes.add(snippet.prefix);

    assert.ok(Array.isArray(snippet.body), `${name} body must be an array`);
    assert.ok(snippet.body.length > 0, `${name} body is empty`);
    assert.ok(snippet.description.length > 0, `${name} needs a description`);
  }
});

test('required constructs have snippets', () => {
  const required = [
    'fn',
    'main',
    'module',
    'import',
    'struct',
    'enum',
    'class',
    'interface',
    'impl',
    'if',
    'while',
    'for',
    'switch',
    'match',
    'async',
    'attempt',
    'let',
    'var',
    'doc',
    'closurefn',
    'closure',
    'genericfn',
    'comptime',
    'register',
    'ownedptr',
    'borrowptr',
    'reprc',
    'channel',
    'propagate',
    'try',
    'impldrop'
  ];
  const prefixes = new Set(Object.values(snippets).map((snippet) => snippet.prefix));

  for (const prefix of required) {
    assert.ok(prefixes.has(prefix), `missing snippet ${prefix}`);
  }

  assert.ok(!prefixes.has('trait'), 'trait is reserved and must not be advertised');
});

test('snippet bodies are balanced and end with a statement or block', () => {
  for (const [name, snippet] of Object.entries(snippets)) {
    const text = resolveDefaults(snippet.body);
    checkBalanced(text, name);

    const lastLine = text.trim().split('\n').at(-1).trim();
    assert.ok(
      lastLine.endsWith(';') || lastLine === '}' || lastLine === '*/',
      `${name}: last line ${JSON.stringify(lastLine)} does not end a statement or block`
    );
  }
});

test('snippet bodies tokenize without invalid scopes', async () => {
  for (const [name, snippet] of Object.entries(snippets)) {
    const lines = await tokenizeText(resolveDefaults(snippet.body));
    for (const tokens of lines) {
      for (const token of tokens) {
        assert.ok(
          !token.scopes.some((scope) => scope.startsWith('invalid.')),
          `${name}: invalid scope on ${JSON.stringify(token.text)}`
        );
      }
    }
  }
});
