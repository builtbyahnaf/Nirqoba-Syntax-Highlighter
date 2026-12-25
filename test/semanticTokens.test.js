'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSymbolIndex } = require('../src/symbolIndex');
const {
  TOKEN_TYPES,
  TOKEN_MODIFIERS,
  legend,
  computeSemanticTokens,
  encodeSemanticTokens,
  tokenTypeIndex
} = require('../src/semanticTokens');

const showcase = fs.readFileSync(
  path.join(__dirname, 'fixtures', 'editor', 'editor_showcase.nrqba'),
  'utf8'
);

function tokenAt(text, tokens, needle, occurrence = 0) {
  let offset = -1;
  for (let count = 0; count <= occurrence; count += 1) {
    offset = text.indexOf(needle, offset + 1);
  }
  assert.notEqual(offset, -1, `missing needle: ${needle}`);
  let line = 0;
  let lineStart = 0;
  for (let cursor = 0; cursor < offset; cursor += 1) {
    if (text[cursor] === '\n') {
      line += 1;
      lineStart = cursor + 1;
    }
  }
  const character = offset - lineStart;
  return tokens.find((token) => token.line === line && token.character === character);
}

function wordAt(text, token) {
  const lines = text.split('\n');
  return lines[token.line].slice(token.character, token.character + token.length);
}

test('semantic token legend is stable, unique and canonical', () => {
  const first = legend();
  const second = legend();
  assert.deepEqual(first, second);
  assert.notEqual(first.tokenTypes, second.tokenTypes);
  assert.equal(new Set(first.tokenTypes).size, first.tokenTypes.length);
  assert.equal(new Set(first.tokenModifiers).size, first.tokenModifiers.length);
  assert.deepEqual(TOKEN_TYPES.slice(0, 4), ['namespace', 'type', 'class', 'enum']);
  assert.ok(TOKEN_TYPES.includes('typeParameter'));
  assert.ok(TOKEN_TYPES.includes('parameter'));
  assert.ok(TOKEN_TYPES.includes('variable'));
  assert.ok(TOKEN_TYPES.includes('property'));
  assert.ok(TOKEN_TYPES.includes('method'));
  assert.deepEqual(TOKEN_TYPES, [
    'namespace',
    'type',
    'class',
    'enum',
    'interface',
    'struct',
    'typeParameter',
    'parameter',
    'variable',
    'property',
    'enumMember',
    'function',
    'method'
  ]);
  assert.equal(TOKEN_TYPES.includes('keyword'), false, 'grammar keywords stay owned by TextMate');
  assert.equal(TOKEN_TYPES.includes('modifier'), false, 'grammar modifiers stay owned by TextMate');
  assert.deepEqual(TOKEN_MODIFIERS, ['declaration', 'readonly', 'static', 'defaultLibrary']);
  for (const tokenType of TOKEN_TYPES) {
    assert.equal(tokenTypeIndex(tokenType) >= 0, true);
  }
  assert.equal(tokenTypeIndex('unknown'), -1);
});

test('showcase document distinguishes declarations, references and builtins', () => {
  const index = buildSymbolIndex(showcase);
  const tokens = computeSemanticTokens(index);
  assert.equal(tokens.length, 46);

  assert.deepEqual(
    { type: tokenAt(showcase, tokens, 'editor_showcase').tokenType, modifiers: tokenAt(showcase, tokens, 'editor_showcase').tokenModifiers },
    { type: 'namespace', modifiers: ['declaration'] }
  );
  assert.equal(tokenAt(showcase, tokens, 'list').tokenType, 'namespace');
  assert.equal(tokenAt(showcase, tokens, 'string').tokenType, 'namespace');

  const envelopeDecl = tokenAt(showcase, tokens, 'Envelope');
  assert.equal(envelopeDecl.tokenType, 'struct');
  assert.deepEqual(envelopeDecl.tokenModifiers, ['declaration']);

  const genericDecl = tokenAt(showcase, tokens, 'T', showcase.indexOf('Envelope<T>') - showcase.indexOf('Envelope') + 8);
  assert.equal(genericDecl.tokenType, 'typeParameter');
  assert.deepEqual(genericDecl.tokenModifiers, ['declaration']);

  assert.equal(
    tokens.find((token) => token.line === 7 && token.character === 4),
    undefined,
    'public is owned by the grammar, not semantic tokens'
  );

  const valueField = tokens.find((token) => token.line === 7 && token.character === 13);
  assert.equal(valueField.tokenType, 'property');
  assert.deepEqual(valueField.tokenModifiers, ['declaration']);

  assert.equal(
    tokens.find((token) => token.line === 15 && token.character === 11),
    undefined,
    'static is owned by the grammar, not semantic tokens'
  );
  const zero = tokens.find((token) => token.line === 15 && token.character === 31);
  assert.equal(zero.tokenType, 'method');
  assert.deepEqual(zero.tokenModifiers, ['declaration', 'static']);

  const paramDecl = tokenAt(showcase, tokens, 'left');
  assert.equal(paramDecl.tokenType, 'parameter');
  assert.deepEqual(paramDecl.tokenModifiers, ['declaration']);
  const paramUse = tokens.find((token) => token.line === 25 && token.character === 20);
  assert.equal(paramUse.tokenType, 'parameter');
  assert.deepEqual(paramUse.tokenModifiers, []);

  const localDecl = tokens.find((token) => token.line === 25 && token.character === 12);
  assert.equal(localDecl.tokenType, 'variable');
  assert.deepEqual(localDecl.tokenModifiers, ['declaration']);
  const localUse = tokens.find((token) => token.line === 26 && token.character === 8);
  assert.equal(localUse.tokenType, 'variable');
  assert.deepEqual(localUse.tokenModifiers, []);

  const envelopeUse = tokens.find((token) => token.line === 33 && token.character === 8);
  assert.equal(envelopeUse.tokenType, 'struct');
  assert.deepEqual(envelopeUse.tokenModifiers, []);

  const combineUse = tokens.find((token) => token.line === 34 && token.character === 20);
  assert.equal(combineUse.tokenType, 'function');
  assert.deepEqual(combineUse.tokenModifiers, []);

  const intDecl = tokens.find((token) => token.line === 22 && token.character === 0);
  assert.equal(intDecl.tokenType, 'type');
  assert.deepEqual(intDecl.tokenModifiers, ['defaultLibrary']);

  const revisionUse = tokens.find((token) => token.line === 12 && token.character === 20);
  assert.equal(revisionUse.tokenType, 'property');
  assert.deepEqual(revisionUse.tokenModifiers, []);

  const currentDecl = tokens.find((token) => token.line === 10 && token.character === 24);
  assert.equal(currentDecl.tokenType, 'method');
  assert.deepEqual(currentDecl.tokenModifiers, ['declaration']);
  const currentUse = tokens.find((token) => token.line === 35 && token.character === 16);
  assert.equal(currentUse.tokenType, 'method');
  assert.deepEqual(currentUse.tokenModifiers, []);
});

test('semantic tokens never claim grammar keywords or modifiers', () => {
  const text = [
    'module keywords;',
    'public struct Box {',
    '    private int value;',
    '    public static int function make(int n) {',
    '        let int a = n;',
    '        var int b = a;',
    '        const int c = 1;',
    '        let ptr int address = &a;',
    '        if (b > c) { return b; } else { return a; }',
    '    }',
    '}',
    'int function run() {',
    '    let Box box = Box { value: 1 };',
    '    attempt make(1) fetch_error {',
    '        error_type Boom: fallback 0;',
    '    };',
    '    return 0;',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text);
  const tokens = computeSemanticTokens(index);
  assert.ok(tokens.length > 0);
  assert.equal(tokens.some((token) => token.tokenType === 'keyword' || token.tokenType === 'modifier'), false);

  const claimed = new Set(tokens.map((token) => `${token.line}:${token.character}`));
  const lines = text.split('\n');
  const words = [
    'public', 'private', 'protected', 'static', 'let', 'var', 'const', 'ptr',
    'if', 'else', 'return', 'attempt', 'fetch_error', 'error_type', 'fallback'
  ];
  let checked = 0;
  for (let line = 0; line < lines.length; line += 1) {
    for (let column = 0; column < lines[line].length; column += 1) {
      if (column > 0 && /[A-Za-z0-9_]/.test(lines[line][column - 1])) {
        continue;
      }
      for (const word of words) {
        if (
          lines[line].startsWith(word, column) &&
          !/[A-Za-z0-9_]/.test(lines[line][column + word.length] || '')
        ) {
          checked += 1;
          assert.equal(
            claimed.has(`${line}:${column}`),
            false,
            `keyword ${word} at ${line}:${column} must stay owned by the grammar`
          );
        }
      }
    }
  }
  assert.ok(checked >= 15, `expected to inspect keywords, inspected ${checked}`);

  const publicToken = tokens.find((token) => token.line === 1 && token.character === 0);
  assert.equal(publicToken, undefined);
  const boxDecl = tokenAt(text, tokens, 'Box', 0);
  assert.equal(boxDecl.tokenType, 'struct');
  const letBinding = tokenAt(text, tokens, 'address', 0);
  assert.equal(letBinding.tokenType, 'variable');
});

test('semantic tokens honor shadowing, nested scopes and declaration kinds', () => {
  const text = [
    'module scopes;',
    'import list;',
    'import string as str;',
    'const int limit = 4;',
    'enum Mode { Fast, Safe }',
    'class Holder { }',
    'interface Marker { }',
    'type Handle = ptr void;',
    'int function compute(int total) {',
    '    let int before = total;',
    '    {',
    '        let int total = 2;',
    '        let int inner = total;',
    '        let list.List<int> items = list.list_new<int>(total);',
    '        let int size = list.list_len<int>(&items);',
    '        let string label = str.trim(" a ");',
    '        return inner + size + limit;',
    '    }',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text);
  const tokens = computeSemanticTokens(index);

  const parameterUse = tokens.find((token) => token.line === 9 && token.character === 21);
  assert.equal(wordAt(text, parameterUse), 'total');
  assert.equal(parameterUse.tokenType, 'parameter');
  assert.equal(wordAt(text, parameterUse), 'total');

  const shadowDecl = tokens.find((token) => token.line === 11 && token.character === 16);
  assert.equal(shadowDecl.tokenType, 'variable');
  assert.deepEqual(shadowDecl.tokenModifiers, ['declaration']);

  const shadowedUse = tokens.find((token) => token.line === 12 && token.character === 24);
  assert.equal(shadowedUse.tokenType, 'variable');
  assert.deepEqual(shadowedUse.tokenModifiers, []);

  const constDecl = tokenAt(text, tokens, 'limit', 0);
  assert.equal(constDecl.tokenType, 'variable');
  assert.deepEqual(constDecl.tokenModifiers, ['declaration', 'readonly']);
  const constUse = tokenAt(text, tokens, 'limit', 1);
  assert.equal(constUse.tokenType, 'variable');
  assert.deepEqual(constUse.tokenModifiers, []);

  const enumDecl = tokenAt(text, tokens, 'Mode', 0);
  assert.equal(enumDecl.tokenType, 'enum');
  assert.deepEqual(enumDecl.tokenModifiers, ['declaration']);
  const classDecl = tokenAt(text, tokens, 'Holder', 0);
  assert.equal(classDecl.tokenType, 'class');
  const interfaceDecl = tokenAt(text, tokens, 'Marker', 0);
  assert.equal(interfaceDecl.tokenType, 'interface');
  const typeDecl = tokenAt(text, tokens, 'Handle', 0);
  assert.equal(typeDecl.tokenType, 'type');
  const aliasImport = tokenAt(text, tokens, 'str', 0);
  assert.equal(aliasImport.tokenType, 'namespace');
  const voidType = tokenAt(text, tokens, 'void', 0);
  assert.equal(voidType.tokenType, 'type');
  assert.deepEqual(voidType.tokenModifiers, ['defaultLibrary']);

  const moduleNamespace = tokenAt(text, tokens, 'list', 2);
  assert.equal(moduleNamespace.tokenType, 'namespace');
  assert.deepEqual(moduleNamespace.tokenModifiers, ['defaultLibrary']);

  const listMember = tokenAt(text, tokens, 'list_new');
  assert.equal(listMember.tokenType, 'method');
  assert.deepEqual(listMember.tokenModifiers, ['defaultLibrary']);

  const aliasMember = tokenAt(text, tokens, 'trim');
  assert.equal(aliasMember, undefined);
});

test('semantic token encoding emits standard five-field deltas', () => {
  const index = buildSymbolIndex(showcase);
  const tokens = computeSemanticTokens(index);
  const encoded = encodeSemanticTokens(tokens);
  assert.ok(encoded instanceof Uint32Array);
  assert.equal(encoded.length, tokens.length * 5);

  let line = 0;
  let character = 0;
  for (let position = 0; position < tokens.length; position += 1) {
    const token = tokens[position];
    const base = position * 5;
    const expectedLine = token.line - line;
    const expectedCharacter = expectedLine === 0 ? token.character - character : token.character;
    assert.equal(encoded[base], expectedLine);
    assert.equal(encoded[base + 1], expectedCharacter);
    assert.equal(encoded[base + 2], token.length);
    assert.equal(encoded[base + 3], TOKEN_TYPES.indexOf(token.tokenType));
    let mask = 0;
    for (const modifier of token.tokenModifiers) {
      mask |= 1 << TOKEN_MODIFIERS.indexOf(modifier);
    }
    assert.equal(encoded[base + 4], mask);
    line = token.line;
    character = token.character;
  }

  assert.deepEqual(Array.from(encoded.slice(0, 25)), [
    0, 7, 15, 0, 1,
    2, 7, 4, 0, 0,
    1, 7, 6, 0, 0,
    3, 7, 8, 5, 1,
    0, 9, 1, 6, 1
  ]);

  const zeroIndex = tokens.findIndex((token) => token.tokenModifiers.includes('static'));
  assert.equal(encoded[zeroIndex * 5 + 4], (1 << 0) | (1 << 2));
  assert.deepEqual(encodeSemanticTokens([]), new Uint32Array(0));
});

test('semantic token results are cached per index and rebuilt for new text', () => {
  const firstIndex = buildSymbolIndex(showcase);
  const first = computeSemanticTokens(firstIndex);
  assert.equal(firstIndex.semanticTokens, first);
  assert.equal(computeSemanticTokens(firstIndex), first);

  const changed = '// shifted\n' + showcase;
  const secondIndex = buildSymbolIndex(changed);
  assert.equal(secondIndex.semanticTokens, undefined);
  const second = computeSemanticTokens(secondIndex);
  assert.notEqual(second, first);
  const totalUse = second.find((token) => token.line === 27 && token.character === 8);
  assert.equal(totalUse.tokenType, 'variable');
  const oldToken = first.find((token) => token.line === 26 && token.character === 8);
  assert.equal(oldToken.tokenType, 'variable');
  assert.notDeepEqual(
    { line: totalUse.line, character: totalUse.character },
    { line: oldToken.line, character: oldToken.character }
  );

  const shortened = 'module tiny;\nint function f() { return 1; }\n';
  const thirdIndex = buildSymbolIndex(shortened);
  const third = computeSemanticTokens(thirdIndex);
  assert.equal(third.some((token) => token.line > 1), false);
});

test('semantic tokens stay valid on empty, incomplete and malformed input', () => {
  const cases = [
    '',
    'module;',
    'int function broken(int a, {\n    let int value = \n',
    'module malformed;\nstruct Broken {\n    public int function (int value {\n        return value;\n    }\n}\nint function main() {\n    let int value = "unterminated\n    return value;\n}\n',
    '/* unclosed\nint x = 1;\n'
  ];

  for (const text of cases) {
    const index = buildSymbolIndex(text);
    let tokens;
    assert.doesNotThrow(() => {
      tokens = computeSemanticTokens(index);
    });
    const lines = text.split('\n');
    let previous = null;
    for (const token of tokens) {
      assert.ok(token.line >= 0 && token.line < lines.length);
      assert.ok(token.character >= 0);
      assert.ok(token.length > 0);
      assert.ok(token.character + token.length <= lines[token.line].length);
      assert.ok(TOKEN_TYPES.includes(token.tokenType));
      for (const modifier of token.tokenModifiers) {
        assert.ok(TOKEN_MODIFIERS.includes(modifier));
      }
      if (previous) {
        assert.ok(
          token.line > previous.line ||
            (token.line === previous.line && token.character >= previous.character + previous.length)
        );
      }
      previous = token;
    }
    const encoded = encodeSemanticTokens(tokens);
    assert.equal(encoded.length, tokens.length * 5);
  }

  const incomplete = computeSemanticTokens(buildSymbolIndex('int function f(int a, int b) {\n    return a + \n'));
  const parameterDecl = incomplete.find((token) => token.line === 0 && token.character === 19);
  const secondParameter = incomplete.find((token) => token.line === 0 && token.character === 26);
  assert.ok(secondParameter);
  assert.equal(secondParameter.tokenType, 'parameter');
  assert.ok(parameterDecl);
  assert.equal(parameterDecl.tokenType, 'parameter');
});

