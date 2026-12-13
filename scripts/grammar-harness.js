'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const vsctm = require('vscode-textmate');
const oniguruma = require('vscode-oniguruma');

const projectRoot = path.join(__dirname, '..');
const grammarPath = path.join(projectRoot, 'syntaxes', 'nirqoba.tmLanguage.json');

let grammarPromise;

function createOnigLib() {
  const wasmFile = require.resolve('vscode-oniguruma/release/onig.wasm');
  const raw = fs.readFileSync(wasmFile);
  const wasm = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
  return oniguruma.loadWASM(wasm).then(() => ({
    createOnigScanner: (patterns) => new oniguruma.OnigScanner(patterns),
    createOnigString: (value) => new oniguruma.OnigString(value)
  }));
}

function getGrammar() {
  if (!grammarPromise) {
    const registry = new vsctm.Registry({
      onigLib: createOnigLib(),
      loadGrammar: (scopeName) => {
        if (scopeName !== 'source.nrqba') {
          return Promise.resolve(null);
        }
        const raw = fs.readFileSync(grammarPath, 'utf8');
        return Promise.resolve(vsctm.parseRawGrammar(raw, grammarPath));
      }
    });
    grammarPromise = registry.loadGrammar('source.nrqba').then((grammar) => {
      assert.ok(grammar, 'grammar source.nrqba did not load');
      return grammar;
    });
  }
  return grammarPromise;
}

async function tokenizeLines(lines) {
  const grammar = await getGrammar();
  let ruleStack = vsctm.INITIAL;
  const tokenizedLines = [];

  for (const line of lines) {
    const tokenized = grammar.tokenizeLine(line, ruleStack);
    ruleStack = tokenized.ruleStack;
    tokenizedLines.push(
      tokenized.tokens.map((token) => ({
        text: line.slice(token.startIndex, token.endIndex),
        scopes: token.scopes
      }))
    );
  }

  return tokenizedLines;
}

async function tokenizeLine(line) {
  const [tokens] = await tokenizeLines([line]);
  return tokens;
}

async function tokenizeText(text) {
  return tokenizeLines(text.split(/\r?\n/));
}

function findToken(tokens, text, occurrence = 0) {
  let seen = 0;
  for (const token of tokens) {
    if (token.text === text) {
      if (seen === occurrence) {
        return token;
      }
      seen += 1;
    }
  }
  return undefined;
}

function assertTokenScope(tokens, text, scope, occurrence = 0) {
  const token = findToken(tokens, text, occurrence);
  assert.ok(
    token,
    `no token with text ${JSON.stringify(text)}; line tokens: ${tokens
      .map((entry) => JSON.stringify(entry.text))
      .join(', ')}`
  );
  assert.ok(
    token.scopes.includes(scope),
    `token ${JSON.stringify(text)} has scopes [${token.scopes.join(', ')}], expected ${scope}`
  );
}

function assertNoScope(tokens, scope) {
  for (const token of tokens) {
    assert.ok(
      !token.scopes.includes(scope),
      `token ${JSON.stringify(token.text)} unexpectedly has scope ${scope}`
    );
  }
}

module.exports = {
  projectRoot,
  grammarPath,
  getGrammar,
  tokenizeLines,
  tokenizeLine,
  tokenizeText,
  findToken,
  assertTokenScope,
  assertNoScope
};
