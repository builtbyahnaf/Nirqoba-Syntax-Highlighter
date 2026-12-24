'use strict';

const {
  structureOf,
  ensureStructure,
  resolveLocalName,
  resolveGenericName
} = require('./structure');
const {
  entriesByKind,
  moduleEntries,
  memberEntries
} = require('./languageData');

const TOKEN_TYPES = [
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
];

const TOKEN_MODIFIERS = ['declaration', 'readonly', 'static', 'defaultLibrary'];

const RECORD_TOKEN_TYPES = {
  module: 'namespace',
  struct: 'struct',
  class: 'class',
  interface: 'interface',
  enum: 'enum',
  type: 'type',
  function: 'function',
  method: 'method',
  field: 'property',
  variant: 'enumMember'
};

let builtinTypes;
let builtinModules;

function builtinTypeSet() {
  if (!builtinTypes) {
    builtinTypes = new Set(entriesByKind('type').map((entry) => entry.label));
  }
  return builtinTypes;
}

function builtinModuleSet() {
  if (!builtinModules) {
    builtinModules = new Set(moduleEntries().map((entry) => entry.label));
  }
  return builtinModules;
}

function legend() {
  return { tokenTypes: TOKEN_TYPES.slice(), tokenModifiers: TOKEN_MODIFIERS.slice() };
}

function computeSemanticTokens(index) {
  if (index.semanticTokens) {
    return index.semanticTokens;
  }

  const tokens = index.codeTokens;
  const claimed = new Set();
  const output = [];

  function push(token, tokenType, modifiers) {
    if (!token || token.line !== token.endLine) {
      return;
    }
    if (claimed.has(token.start)) {
      return;
    }
    claimed.add(token.start);
    output.push({
      line: token.line,
      character: token.column,
      length: token.end - token.start,
      tokenType,
      tokenModifiers: modifiers || []
    });
  }

  function tokenAt(offset) {
    const position = index.tokenIndexByStart.get(offset);
    if (position === undefined) {
      return undefined;
    }
    return tokens[position];
  }

  for (const record of index.records) {
    if (record.kind === 'impl') {
      continue;
    }
    const tokenType = RECORD_TOKEN_TYPES[record.kind];
    if (!tokenType) {
      continue;
    }
    const structure = structureOf(index, record);
    const isStatic = structure.modifiers.some((modifier) => modifier.value === 'static');
    push(
      tokenAt(record.selection.startOffset),
      tokenType,
      isStatic ? ['declaration', 'static'] : ['declaration']
    );
  }

  const table = ensureStructure(index);
  for (const record of index.records) {
    const structure = structureOf(index, record);
    for (const parameter of structure.parameters) {
      push(tokenAt(parameter.nameOffset), 'parameter', ['declaration']);
    }
    for (const generic of structure.generics) {
      push(tokenAt(generic.startOffset), 'typeParameter', ['declaration']);
    }
    // Grammar keywords (access modifiers, bindings, operational keywords) stay
    // owned by the TextMate grammar so theme scopes apply without semantic
    // token overrides.
  }

  for (const binding of table.bindings) {
    const modifiers = ['declaration'];
    if (binding.keyword === 'const') {
      modifiers.push('readonly');
    }
    push(tokenAt(binding.startOffset), 'variable', modifiers);
  }

  for (const reference of index.referenceTokens) {
    const tokenType = RECORD_TOKEN_TYPES[reference.record.kind];
    if (!tokenType) {
      continue;
    }
    push(reference.token, tokenType, []);
  }

  const types = builtinTypeSet();
  const modules = builtinModuleSet();

  for (let position = 0; position < tokens.length; position += 1) {
    const token = tokens[position];
    if (token.type !== 'identifier' || claimed.has(token.start)) {
      continue;
    }

    const local = resolveLocalName(index, token.value, token.start);
    if (local) {
      push(token, local.kind === 'parameter' ? 'parameter' : 'variable', []);
      continue;
    }

    if (resolveGenericName(index, token.value, token.start)) {
      push(token, 'typeParameter', []);
      continue;
    }

    const next = tokens[position + 1];
    if (next && (next.value === '.' || next.value === '::') && modules.has(token.value)) {
      push(token, 'namespace', ['defaultLibrary']);
      continue;
    }

    const previous = tokens[position - 1];
    if (
      previous &&
      (previous.value === '.' || previous.value === '::') &&
      tokens[position - 2] &&
      tokens[position - 2].type === 'identifier' &&
      modules.has(tokens[position - 2].value) &&
      memberEntries(tokens[position - 2].value).some((entry) => entry.label === token.value)
    ) {
      push(token, 'method', ['defaultLibrary']);
      continue;
    }

    if (index.typeContexts.has(token.start) && types.has(token.value)) {
      push(token, 'type', ['defaultLibrary']);
      continue;
    }

    if (previous && previous.value === 'import') {
      push(token, 'namespace', []);
      continue;
    }

    if (previous && previous.value === 'as') {
      let cursor = position - 2;
      while (cursor >= 0 && tokens[cursor].value !== ';' && tokens[cursor].value !== '}') {
        if (tokens[cursor].value === 'import') {
          push(token, 'namespace', []);
          break;
        }
        cursor -= 1;
      }
    }
  }

  output.sort((left, right) => left.line - right.line || left.character - right.character);

  const filtered = [];
  let lastLine = -1;
  let lastEnd = -1;
  for (const token of output) {
    if (token.line === lastLine && token.character < lastEnd) {
      continue;
    }
    filtered.push(token);
    lastLine = token.line;
    lastEnd = token.character + token.length;
  }

  index.semanticTokens = filtered;
  return filtered;
}

function encodeSemanticTokens(tokens) {
  const data = new Uint32Array(tokens.length * 5);
  let line = 0;
  let character = 0;
  let offset = 0;
  for (const token of tokens) {
    const deltaLine = token.line - line;
    const deltaCharacter = deltaLine === 0 ? token.character - character : token.character;
    data[offset] = deltaLine;
    data[offset + 1] = deltaCharacter;
    data[offset + 2] = token.length;
    data[offset + 3] = TOKEN_TYPES.indexOf(token.tokenType);
    data[offset + 4] = token.tokenModifiers.reduce(
      (mask, modifier) => mask | (1 << TOKEN_MODIFIERS.indexOf(modifier)),
      0
    );
    line = token.line;
    character = token.character;
    offset += 5;
  }
  return data;
}

function tokenTypeIndex(tokenType) {
  return TOKEN_TYPES.indexOf(tokenType);
}

module.exports = {
  TOKEN_TYPES,
  TOKEN_MODIFIERS,
  legend,
  computeSemanticTokens,
  encodeSemanticTokens,
  tokenTypeIndex
};
