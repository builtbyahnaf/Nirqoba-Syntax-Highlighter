'use strict';

const { tokenize, parseSymbols, maskSource } = require('./parser');
const {
  completionEntries,
  entriesByKind,
  moduleEntries,
  findDocumentation,
  findMemberDocumentation,
  memberEntries
} = require('./languageData');
const {
  ensureStructure,
  resolveLocalName,
  resolveGenericName,
  scopeContains
} = require('./structure');
const { scopeAt, selfContainer } = require('./symbolIndex');
const {
  resolveLocalType,
  resolveSelf,
  memberListForResolution,
  describeType,
  describeProvenance
} = require('./typeResolver');

const CONTAINER_KINDS = new Set(['struct', 'class', 'interface', 'enum', 'impl']);

function findWordAt(lineText, character) {
  const pattern = /[A-Za-z_][A-Za-z0-9_]*/g;
  let match = pattern.exec(lineText);

  while (match) {
    if (character >= match.index && character <= match.index + match[0].length) {
      return { word: match[0], start: match.index, end: match.index + match[0].length };
    }
    if (match.index > character) {
      break;
    }
    match = pattern.exec(lineText);
  }

  return undefined;
}

function wordAt(lineText, character) {
  const span = findWordAt(lineText, character);
  return span ? span.word : '';
}

function offsetAtPosition(text, line, character) {
  let offset = 0;

  for (let current = 0; current < line; current += 1) {
    const newline = text.indexOf('\n', offset);
    if (newline === -1) {
      return text.length;
    }
    offset = newline + 1;
  }

  return Math.min(offset + Math.max(0, character), text.length);
}

function enclosingContainer(symbols, offset, best = undefined) {
  const stack = [];
  for (let index = symbols.length - 1; index >= 0; index -= 1) {
    stack.push(symbols[index]);
  }
  while (stack.length > 0) {
    const symbol = stack.pop();
    if (symbol.startOffset > offset || symbol.endOffset < offset) {
      continue;
    }
    if (CONTAINER_KINDS.has(symbol.kind)) {
      if (!best || symbol.startOffset >= best.startOffset) {
        best = symbol;
      }
    }
    for (let index = symbol.children.length - 1; index >= 0; index -= 1) {
      stack.push(symbol.children[index]);
    }
  }
  return best;
}

function memberCompletionEntries(container) {
  return container.children
    .filter((child) => child.kind === 'field' || child.kind === 'method')
    .map((child) => ({
      label: child.name,
      kind: 'builtin',
      detail: `${container.name} ${child.kind}`,
      documentation: `${child.kind === 'field' ? 'Field' : 'Method'} of \`${container.name}\`.`,
      category: 'member',
      memberType: child.kind,
      receiverType: container.name,
      provenance: 'enclosing type',
      confidence: 'exact'
    }));
}

function containerMemberEntries(children, containerName) {
  return children
    .filter((child) => child.kind === 'field' || child.kind === 'method')
    .map((child) => ({
      label: child.name,
      kind: 'builtin',
      detail: `${containerName} ${child.kind}`,
      documentation: `${child.kind === 'field' ? 'Field' : 'Method'} of \`${containerName}\`.`,
      category: 'member',
      memberType: child.kind
    }));
}

function resolvedMemberEntries(index, resolution) {
  const receiverType = describeType(resolution);
  const provenance = describeProvenance(resolution);
  return memberListForResolution(index, resolution).map((entry) => {
    const child = entry.record;
    const containerName = child.parent ? child.parent.name : resolution.typeRecord.name;
    return {
      label: child.name,
      kind: 'builtin',
      detail: `${containerName} ${child.kind}`,
      documentation: `${child.kind === 'field' ? 'Field' : 'Method'} of \`${containerName}\`.`,
      category: 'member',
      memberType: child.kind,
      receiverType,
      provenance,
      confidence: resolution.confidence
    };
  });
}

function localReceiverContext(index, receiver, receiverOffset) {
  const local = resolveLocalName(index, receiver, receiverOffset);
  if (local) {
    const resolution = resolveLocalType(index, local, receiverOffset);
    if (!resolution || !resolution.typeRecord) {
      return { kind: 'none' };
    }
    return { kind: 'members', members: resolvedMemberEntries(index, resolution) };
  }
  if (resolveGenericName(index, receiver, receiverOffset)) {
    return { kind: 'none' };
  }
  return undefined;
}

function memberContext(receiver, text, offset, index, receiverOffset) {
  if (receiver === 'self') {
    if (index) {
      const resolution = resolveSelf(index, offset);
      if (!resolution) {
        return { kind: 'none' };
      }
      return { kind: 'members', members: resolvedMemberEntries(index, resolution) };
    }
    const symbols = parseSymbols(text);
    const container = enclosingContainer(symbols, offset);
    return container
      ? { kind: 'members', members: memberCompletionEntries(container) }
      : { kind: 'none' };
  }

  if (index && typeof receiverOffset === 'number') {
    const localContext = localReceiverContext(index, receiver, receiverOffset);
    if (localContext) {
      return localContext;
    }
  }

  if (memberEntries(receiver).length > 0) {
    return { kind: 'members', members: memberEntries(receiver) };
  }

  if (index && typeof receiverOffset === 'number') {
    const record = index.records.find(
      (candidate) =>
        candidate.name === receiver &&
        LOCAL_TYPE_KINDS.has(candidate.kind) &&
        candidate.selection.startOffset <= receiverOffset
    );
    if (record) {
      const container = selfContainer(index, receiverOffset);
      const members = containerMemberEntries(record.children || [], record.name);
      if (container && container.record && container.record.name === record.name) {
        members.push(...containerMemberEntries(record.children || [], record.name));
      }
      return { kind: 'members', members };
    }
  }

  return { kind: 'none' };
}

function getCompletionContext(text, lineText, character, offset = offsetAtPosition(text, 0, character), index = undefined) {
  const prefix = lineText.slice(0, character);

  const receiverMatch = /([A-Za-z_][A-Za-z0-9_]*)\s*\.\s*(?:[A-Za-z_][A-Za-z0-9_]*)?$/.exec(prefix);
  if (receiverMatch) {
    return memberContext(receiverMatch[1], text, offset, index, offset - (prefix.length - receiverMatch.index));
  }

  if (/\.\s*(?:[A-Za-z_][A-Za-z0-9_]*)?$/.test(prefix)) {
    return { kind: 'none' };
  }

  if (/\bimport\s+(?:[A-Za-z_][A-Za-z0-9_]*)?$/.test(prefix)) {
    return { kind: 'modules' };
  }

  if (/\b(?:function|module|struct|class|enum|interface|type|impl)\s+$/.test(prefix)) {
    return { kind: 'none' };
  }

  if (/\bregister\s+$/.test(prefix)) {
    return { kind: 'types' };
  }

  if (
    /(?:^|\W)(?:as|ptr|owned|shared|managed|manual|borrow(?:\s+mut)?(?:\s+ptr)?|where\s+[A-Za-z_][A-Za-z0-9_]*\s*:|->)\s*$/.test(
      prefix
    )
  ) {
    return { kind: 'types' };
  }

  const declarationMatch = /\b(?:let|var|const)\s+(.*)$/.exec(prefix);
  if (declarationMatch) {
    const raw = declarationMatch[1];
    const rest = raw.trim();
    if (rest.includes('=')) {
      return { kind: 'all' };
    }
    if (rest.length === 0) {
      return { kind: 'types' };
    }
    if (/\s$/.test(raw)) {
      return { kind: 'none' };
    }
    if (!/\s/.test(rest)) {
      return { kind: 'types' };
    }
    return { kind: 'none' };
  }

  const lastOpen = prefix.lastIndexOf('<');
  const lastClose = prefix.lastIndexOf('>');
  if (lastOpen > lastClose && /\b[A-Za-z_][A-Za-z0-9_.]*<\s*[A-Za-z0-9_.,\s]*$/.test(prefix)) {
    return { kind: 'types' };
  }

  return { kind: 'all' };
}

function uniqueEntries(entries) {
  const seen = new Set();
  return entries.filter((entry) => {
    if (seen.has(entry.label)) {
      return false;
    }
    seen.add(entry.label);
    return true;
  });
}

const LOCAL_TYPE_KINDS = new Set(['struct', 'class', 'interface', 'enum', 'type']);

function localTypeEntries(text, index = undefined) {
  if (!text && !index) {
    return [];
  }

  const entries = [];
  if (index) {
    for (const record of index.records) {
      if (LOCAL_TYPE_KINDS.has(record.kind)) {
        entries.push({
          label: record.name,
          kind: 'type',
          detail: `${record.kind} in this document`,
          documentation: `Local ${record.kind} declaration.`,
          category: 'localType'
        });
      }
    }
    return entries;
  }

  const stack = [];
  const symbols = parseSymbols(text);
  for (let index = symbols.length - 1; index >= 0; index -= 1) {
    stack.push(symbols[index]);
  }
  while (stack.length > 0) {
    const symbol = stack.pop();
    if (LOCAL_TYPE_KINDS.has(symbol.kind)) {
      entries.push({
        label: symbol.name,
        kind: 'type',
        detail: `${symbol.kind} in this document`,
        documentation: `Local ${symbol.kind} declaration.`,
        category: 'localType'
      });
    }
    for (let index = symbol.children.length - 1; index >= 0; index -= 1) {
      stack.push(symbol.children[index]);
    }
  }
  return entries;
}

function importedModuleEntries(text, index = undefined) {
  if (!text && !index) {
    return [];
  }

  let tokens;
  if (index) {
    tokens = [];
    for (const token of index.tokens) {
      if (token.type !== 'comment') {
        tokens.push(token);
      }
    }
  } else {
    tokens = tokenize(text).filter((token) => token.type !== 'comment');
  }
  const entries = [];

  for (let index = 0; index < tokens.length; index += 1) {
    if (tokens[index].value !== 'import') {
      continue;
    }

    let cursor = index + 1;
    let label;
    if (tokens[cursor] && tokens[cursor].type === 'identifier') {
      label = tokens[cursor].value;
      while (tokens[cursor + 1] && tokens[cursor + 1].value === '.') {
        cursor += 2;
        if (tokens[cursor] && tokens[cursor].type === 'identifier') {
          label = tokens[cursor].value;
        }
      }
    } else if (tokens[cursor] && tokens[cursor].type === 'string') {
      const path = tokens[cursor].value.slice(1, -1);
      const segment = path.split(/[\\/]/).filter(Boolean).pop();
      if (segment) {
        label = segment.replace(/\.[A-Za-z0-9]+$/, '');
      }
    }

    if (tokens[cursor + 1] && tokens[cursor + 1].value === 'as' && tokens[cursor + 2]) {
      label = tokens[cursor + 2].value;
    }

    if (!label) {
      continue;
    }

    entries.push({
      label,
      kind: 'builtin',
      detail: 'module imported in this document',
      documentation: 'This module is already imported by the current document.',
      category: 'module'
    });
  }

  return entries;
}

function localSymbolEntries(index, offset) {
  if (!index || typeof offset !== 'number') {
    return [];
  }
  const table = ensureStructure(index);
  const referenceScope = scopeAt(index, offset);
  const entries = [];

  function addScope(scope) {
    if (!scope) {
      return;
    }
    for (const child of scope.children || []) {
      if (child.kind === 'field' || child.kind === 'method') {
        entries.push({
          label: child.name,
          kind: 'builtin',
          detail: `${scope.name} ${child.kind}`,
          documentation: `${child.kind === 'field' ? 'Field' : 'Method'} of \`${scope.name}\`.`,
          category: 'member',
          memberType: child.kind
        });
      }
    }
    for (const parameter of table.parameters) {
      if (parameter.scope === scope && parameter.startOffset <= offset) {
        entries.push({
          label: parameter.name,
          kind: 'variable',
          detail: 'parameter in this scope',
          documentation: 'Parameter declared in this scope.',
          category: 'localBinding',
          bindingKind: 'parameter'
        });
      }
    }
    for (const generic of table.generics) {
      if (generic.scope === scope) {
        entries.push({
          label: generic.name,
          kind: 'type',
          detail: 'generic parameter',
          documentation: 'Type parameter declared on this declaration.',
          category: 'genericParameter'
        });
      }
    }
  }

  let scope = referenceScope;
  while (scope) {
    addScope(scope);
    scope = scope.parent;
  }

  for (const binding of table.bindings) {
    if (binding.startOffset > offset) {
      continue;
    }
    if (scopeContains(binding.scope, referenceScope)) {
      entries.push({
        label: binding.name,
        kind: 'variable',
        detail: `${binding.keyword} binding in this scope`,
        documentation: `Local \`${binding.keyword}\` binding.`,
        category: 'localBinding',
        bindingKind: binding.keyword
      });
    }
  }

  for (const record of index.records) {
    if (record.kind === 'function') {
      entries.push({
        label: record.name,
        kind: 'builtin',
        detail: 'function in this document',
        documentation: `Local function \`${record.name}\`.`,
        category: 'localFunction'
      });
    }
  }

  return entries;
}

function typeEntriesFor(index, offset) {
  if (!index) {
    return [];
  }
  const table = ensureStructure(index);
  const referenceScope = scopeAt(index, offset);
  const generics = table.generics
    .filter((generic) => scopeContains(generic.scope, referenceScope))
    .map((generic) => ({
      label: generic.name,
      kind: 'type',
      detail: 'generic parameter',
      documentation: 'Type parameter declared on this declaration.',
      category: 'genericParameter'
    }));
  return [...localTypeEntries(undefined, index), ...generics];
}

function completionEntriesForContext(context, text, index = undefined, offset = undefined) {
  if (context.kind === 'none') {
    return [];
  }
  if (context.kind === 'types') {
    return uniqueEntries([...entriesByKind('type'), ...typeEntriesFor(index, offset), ...localTypeEntries(text, index)]);
  }
  if (context.kind === 'modules') {
    return uniqueEntries([...moduleEntries(), ...importedModuleEntries(text, index)]);
  }
  if (context.kind === 'members') {
    return uniqueEntries(context.members);
  }
  return uniqueEntries([...completionEntries(), ...localSymbolEntries(index, offset)]);
}

function findDocumentationForLine(lineText, character) {
  const span = findWordAt(lineText, character);
  if (!span) {
    return undefined;
  }

  const before = lineText.slice(0, span.start);
  const receiverMatch = /([A-Za-z_][A-Za-z0-9_]*)\s*\.\s*$/.exec(before);
  if (receiverMatch) {
    const member = findMemberDocumentation(receiverMatch[1], span.word);
    if (member) {
      return member;
    }
  }

  return findDocumentation(span.word);
}

module.exports = {
  collectSymbols: parseSymbols,
  parseSymbols,
  tokenize,
  maskSource,
  completionEntries,
  completionEntriesForContext,
  localSymbolEntries,
  localTypeEntries,
  importedModuleEntries,
  getCompletionContext,
  findDocumentation,
  findDocumentationForLine,
  findMemberDocumentation,
  memberEntries,
  wordAt,
  findWordAt,
  offsetAtPosition
};
