'use strict';

/**
 * Structural queries shared by every editor provider.
 *
 * Everything here is derived from the token stream and symbol index that the
 * document state already caches. No provider is allowed to re-tokenize or
 * invent information that the parser cannot establish.
 */

const MODIFIER_KEYWORDS = new Set([
  'public', 'private', 'protected', 'static', 'async', 'extern', 'comptime'
]);
const FUNCTION_KINDS = new Set(['function', 'method']);
const TYPE_DECLARATION_KINDS = new Set(['struct', 'class', 'interface', 'enum', 'type']);
const DECLARATION_KEYWORDS = new Set([
  'module', 'function', 'struct', 'class', 'interface', 'enum', 'type', 'impl'
]);
const BINDING_KEYWORDS = new Set(['let', 'var', 'const']);

function tokenRange(token) {
  return {
    start: { line: token.line, character: token.column },
    end: { line: token.endLine, character: token.endColumn }
  };
}

function angleDelta(value) {
  let delta = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code === 60) {
      delta += 1;
    } else if (code === 62) {
      delta -= 1;
    } else {
      return 0;
    }
  }
  return delta;
}

function updateNesting(depth, value) {
  const code = value.charCodeAt(0);
  if (code === 40 || code === 91) {
    return depth + 1;
  }
  if (code === 41 || code === 93) {
    return Math.max(0, depth - 1);
  }
  if (code === 60 || code === 62) {
    const delta = angleDelta(value);
    return delta === 0 ? depth : Math.max(0, depth + delta);
  }
  return depth;
}

function tokenIndexAtOffset(index, offset) {
  const tokens = index.codeTokens;
  let low = 0;
  let high = tokens.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (tokens[middle].start <= offset) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

function tokenAtOffset(index, offset) {
  const position = tokenIndexAtOffset(index, offset);
  if (position < 0) {
    return undefined;
  }
  const token = index.codeTokens[position];
  return offset <= token.end ? token : undefined;
}

function indexOfStart(index, offset) {
  const position = index.tokenIndexByStart.get(offset);
  return position === undefined ? -1 : position;
}

function headerOf(index, record) {
  const tokens = index.codeTokens;
  const startIndex = indexOfStart(index, record.declaration.startOffset);
  if (startIndex < 0) {
    return undefined;
  }
  let depth = 0;
  for (let position = startIndex; position < tokens.length; position += 1) {
    const token = tokens[position];
    const value = token.value;
    if (value === '(' || value === '[' || value === '<') {
      depth += value === '<' ? 1 : 1;
      continue;
    }
    if (value === ')' || value === ']' || value === '>') {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (isAngleCloseRun(value)) {
      depth = Math.max(0, depth - value.length);
      continue;
    }
    if (depth !== 0) {
      continue;
    }
    if (value === '{') {
      const close = index.bracketMatches.get(position);
      return {
        startIndex,
        endIndex: position - 1,
        openIndex: position,
        closeIndex: close === undefined ? tokens.length - 1 : close
      };
    }
    if (value === ';') {
      return { startIndex, endIndex: position - 1, openIndex: -1, closeIndex: -1, terminatorIndex: position };
    }
    if (value === '}') {
      return { startIndex, endIndex: Math.max(startIndex, position - 1), openIndex: -1, closeIndex: -1 };
    }
  }
  return {
    startIndex,
    endIndex: tokens.length - 1,
    openIndex: -1,
    closeIndex: -1
  };
}

function findParameterList(index, record, header) {
  const tokens = index.codeTokens;
  const nameIndex = indexOfStart(index, record.selection.startOffset);
  let start = nameIndex >= 0 ? nameIndex + 1 : header.startIndex;
  for (let position = start; position <= header.endIndex; position += 1) {
    if (tokens[position].value === '(') {
      const close = index.bracketMatches.get(position);
      return { openIndex: position, closeIndex: close === undefined ? header.endIndex : close };
    }
    if (tokens[position].value === '{' || tokens[position].value === ';') {
      return undefined;
    }
  }
  return undefined;
}

function collapse(text) {
  return text.replace(/\s+/g, ' ').trim();
}

function parameterSegments(index, openIndex, closeIndex) {
  const tokens = index.codeTokens;
  const segments = [];
  let depth = 0;
  let start = openIndex + 1;
  for (let position = openIndex + 1; position <= closeIndex; position += 1) {
    const value = tokens[position] ? tokens[position].value : ')';
    if (position === closeIndex || (value === ',' && depth === 0)) {
      if (position > start) {
        segments.push({ startIndex: start, endIndex: position - 1 });
      }
      start = position + 1;
      continue;
    }
    depth = updateNesting(depth, value);
  }
  return segments;
}

function parametersOf(index, record, header = headerOf(index, record)) {
  if (!header) {
    return { parameters: [], openIndex: -1, closeIndex: -1 };
  }
  if (!FUNCTION_KINDS.has(record.kind) && record.kind !== 'variant') {
    return { parameters: [], openIndex: -1, closeIndex: -1 };
  }
  let list = findParameterList(index, record, header);
  if (record.kind === 'variant') {
    const nameIndex = indexOfStart(index, record.selection.startOffset);
    if (nameIndex >= 0 && index.codeTokens[nameIndex + 1] && index.codeTokens[nameIndex + 1].value === '(') {
      const openIndex = nameIndex + 1;
      list = { openIndex, closeIndex: index.bracketMatches.get(openIndex) || header.endIndex };
    }
  }
  if (!list) {
    return { parameters: [], openIndex: -1, closeIndex: -1 };
  }

  const tokens = index.codeTokens;
  const parameters = [];
  for (const segment of parameterSegments(index, list.openIndex, list.closeIndex)) {
    const identifiers = [];
    for (let position = segment.startIndex; position <= segment.endIndex; position += 1) {
      if (tokens[position].type === 'identifier') {
        identifiers.push({ token: tokens[position], position });
      }
    }
    if (identifiers.length === 0) {
      continue;
    }
    const nameEntry = identifiers[identifiers.length - 1];
    const hasName = identifiers.length > 1;
    const first = tokens[segment.startIndex];
    const last = tokens[segment.endIndex];
    const typeText = hasName
      ? collapse(index.text.slice(first.start, nameEntry.token.start))
      : '';
    parameters.push({
      name: nameEntry.token.value,
      hasName,
      typeText,
      text: collapse(index.text.slice(first.start, last.end)),
      startOffset: first.start,
      nameOffset: nameEntry.token.start,
      endOffset: last.end,
      range: {
        start: { line: first.line, character: first.column },
        end: { line: last.endLine, character: last.endColumn }
      },
      nameRange: tokenRange(nameEntry.token)
    });
  }

  return { parameters, openIndex: list.openIndex, closeIndex: list.closeIndex };
}

function genericListBounds(index, record, header) {
  const tokens = index.codeTokens;
  const nameIndex = indexOfStart(index, record.selection.startOffset);
  let start = nameIndex >= 0 ? nameIndex + 1 : header.startIndex + 1;
  if (record.kind === 'impl') {
    let implIndex = header.startIndex;
    while (implIndex <= header.endIndex && tokens[implIndex].value !== 'impl') {
      implIndex += 1;
    }
    start = implIndex + 1;
    if (!tokens[start] || tokens[start].value !== '<') {
      return undefined;
    }
  }
  for (let position = start; position <= header.endIndex; position += 1) {
    const value = tokens[position].value;
    if (value === '<') {
      let depth = 1;
      for (let cursor = position + 1; cursor <= header.endIndex; cursor += 1) {
        const current = tokens[cursor].value;
        if (current === '<') {
          depth += 1;
        } else if (current === '>') {
          depth -= 1;
        } else if (isAngleCloseRun(current)) {
          depth -= current.length;
        }
        if (depth <= 0) {
          return { openIndex: position, closeIndex: cursor };
        }
      }
      return { openIndex: position, closeIndex: -1 };
    }
    if (value === '(' || value === '{' || value === ';' || value === '=') {
      return undefined;
    }
  }
  return undefined;
}

function isAngleCloseRun(value) {
  if (!value || value.length === 0) {
    return false;
  }
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) !== 62) {
      return false;
    }
  }
  return true;
}

function genericsOf(index, record, header = headerOf(index, record)) {
  if (!header) {
    return [];
  }
  if (!FUNCTION_KINDS.has(record.kind) && !TYPE_DECLARATION_KINDS.has(record.kind) && record.kind !== 'impl') {
    return [];
  }
  const bounds = genericListBounds(index, record, header);
  if (!bounds || bounds.closeIndex < 0) {
    return [];
  }
  const tokens = index.codeTokens;
  const generics = [];
  let depth = 0;
  for (let position = bounds.openIndex; position <= bounds.closeIndex; position += 1) {
    const token = tokens[position];
    const value = token.value;
    if (value === '<') {
      depth += 1;
      continue;
    }
    if (value === '>') {
      depth -= 1;
      continue;
    }
    if (isAngleCloseRun(value)) {
      depth -= value.length;
      continue;
    }
    if (depth !== 1 || token.type !== 'identifier') {
      continue;
    }
    const previous = tokens[position - 1];
    const next = tokens[position + 1];
    const startsParameter =
      (previous && (previous.value === '<' || previous.value === ',')) ||
      (previous && previous.value === 'const');
    if (!startsParameter) {
      continue;
    }
    if (!next) {
      continue;
    }
    if (!['>', ',', ':', '='].includes(next.value) && !isAngleCloseRun(next.value)) {
      continue;
    }
    generics.push({
      name: token.value,
      kind: previous.value === 'const' ? 'const' : 'type',
      startOffset: token.start,
      endOffset: token.end,
      range: tokenRange(token)
    });
  }
  return generics;
}

function modifiersOf(index, record, header = headerOf(index, record)) {
  if (!header) {
    return [];
  }
  const tokens = index.codeTokens;
  const nameIndex = indexOfStart(index, record.selection.startOffset);
  const stop = nameIndex >= 0 ? nameIndex : header.endIndex + 1;
  const modifiers = [];
  for (let position = header.startIndex; position < stop; position += 1) {
    const token = tokens[position];
    if (token.type === 'keyword' && MODIFIER_KEYWORDS.has(token.value)) {
      modifiers.push({
        value: token.value,
        startOffset: token.start,
        endOffset: token.end,
        range: tokenRange(token)
      });
    }
  }
  return modifiers;
}

function signatureOf(index, record, header = headerOf(index, record), parameters = undefined) {
  if (!header) {
    return record.name;
  }
  const tokens = index.codeTokens;
  const params = parameters || parametersOf(index, record, header);
  let endIndex = header.endIndex;
  if (params.openIndex >= 0) {
    endIndex = params.closeIndex;
  }
  if (endIndex < header.startIndex) {
    return record.name;
  }
  const start = tokens[header.startIndex];
  const end = tokens[endIndex];
  return collapse(index.text.slice(start.start, end.end));
}

function structureOf(index, record) {
  const table = ensureStructure(index);
  return table.byId[record.id];
}

function ensureStructure(index) {
  if (index.structure) {
    return index.structure;
  }

  const byId = [];
  for (const record of index.records) {
    const header = headerOf(index, record);
    const parameters = parametersOf(index, record, header);
    const generics = genericsOf(index, record, header);
    byId[record.id] = {
      header,
      parameters: parameters.parameters,
      parameterList: parameters,
      generics,
      modifiers: modifiersOf(index, record, header),
      signature: signatureOf(index, record, header, parameters)
    };
  }

  const bindings = collectBindings(index);
  const parameters = collectParameters(index, byId);
  const generics = collectGenerics(index, byId);
  index.structure = {
    byId,
    bindings,
    bindingsByName: groupBindings(bindings),
    parameters,
    parametersByName: groupBindings(parameters),
    generics,
    genericsByName: groupBindings(generics)
  };
  return index.structure;
}

function collectParameters(index, byId) {
  const entries = [];
  for (const record of index.records) {
    const structure = byId[record.id];
    if (!structure) {
      continue;
    }
    for (const parameter of structure.parameters) {
      if (!parameter.hasName) {
        continue;
      }
      entries.push({
        name: parameter.name,
        keyword: 'parameter',
        typeText: parameter.typeText,
        text: parameter.text,
        startOffset: parameter.nameOffset,
        endOffset: parameter.nameOffset + parameter.name.length,
        range: parameter.nameRange,
        scope: record
      });
    }
  }
  return entries;
}

function collectGenerics(index, byId) {
  const entries = [];
  for (const record of index.records) {
    const structure = byId[record.id];
    if (!structure) {
      continue;
    }
    for (const generic of structure.generics) {
      entries.push({
        name: generic.name,
        kind: generic.kind,
        startOffset: generic.startOffset,
        endOffset: generic.endOffset,
        range: generic.range,
        scope: record
      });
    }
  }
  return entries;
}

function resolveLocalName(index, name, offset) {
  const table = ensureStructure(index);
  let best;

  const candidates = table.bindingsByName.get(name);
  if (candidates && candidates.length > 0) {
    const referenceDepth = depthAtOffset(index, offset);
    const referenceScope = scopeRecordAt(index, offset);
    for (const binding of candidates) {
      if (binding.startOffset > offset || binding.depth > referenceDepth) {
        continue;
      }
      if (!scopeContains(binding.scope, referenceScope)) {
        continue;
      }
      if (!best || binding.startOffset > best.binding.startOffset) {
        best = { kind: 'variable', binding };
      }
    }
  }

  const parameterCandidates = table.parametersByName.get(name);
  if (parameterCandidates && parameterCandidates.length > 0) {
    const referenceScope = scopeRecordAt(index, offset);
    for (const parameter of parameterCandidates) {
      if (parameter.startOffset > offset) {
        continue;
      }
      if (!scopeContains(parameter.scope, referenceScope)) {
        continue;
      }
      if (!best || parameter.startOffset > best.binding.startOffset) {
        best = { kind: 'parameter', binding: parameter };
      }
    }
  }

  return best ? { ...best.binding, kind: best.kind } : undefined;
}

function resolveGenericName(index, name, offset) {
  const table = ensureStructure(index);
  const candidates = table.genericsByName.get(name);
  if (!candidates || candidates.length === 0) {
    return undefined;
  }
  const referenceScope = scopeRecordAt(index, offset);
  for (const generic of candidates) {
    if (scopeContains(generic.scope, referenceScope)) {
      return generic;
    }
  }
  return undefined;
}

function groupBindings(bindings) {
  const grouped = new Map();
  for (const binding of bindings) {
    const group = grouped.get(binding.name);
    if (group) {
      group.push(binding);
    } else {
      grouped.set(binding.name, [binding]);
    }
  }
  return grouped;
}

function collectBindings(index) {
  const tokens = index.codeTokens;
  const bindings = [];
  const depths = braceDepths(index);

  for (let position = 0; position < tokens.length; position += 1) {
    const token = tokens[position];
    if (token.type !== 'keyword' || !BINDING_KEYWORDS.has(token.value)) {
      continue;
    }
    let depth = 0;
    let equalsIndex = -1;
    let endIndex = tokens.length - 1;
    for (let cursor = position + 1; cursor < tokens.length; cursor += 1) {
      const value = tokens[cursor].value;
      if (value === ';' && depth <= 0) {
        endIndex = cursor;
        break;
      }
      if (value === '=' && depth <= 0 && equalsIndex === -1) {
        equalsIndex = cursor;
      }
      depth = updateNesting(depth, value);
    }
    const nameEnd = equalsIndex === -1 ? endIndex : equalsIndex;
    let nameToken;
    let nameIndex = -1;
    for (let cursor = nameEnd - 1; cursor > position; cursor -= 1) {
      if (tokens[cursor].type === 'identifier') {
        nameToken = tokens[cursor];
        nameIndex = cursor;
        break;
      }
    }
    if (!nameToken) {
      continue;
    }
    let typeText = '';
    if (nameIndex > position + 1) {
      const typeStart = tokens[position + 1];
      const typeEnd = tokens[nameIndex - 1];
      typeText = collapse(index.text.slice(typeStart.start, typeEnd.end));
    }
    const initializerToken = equalsIndex === -1 ? undefined : tokens[equalsIndex + 1];
    bindings.push({
      name: nameToken.value,
      keyword: token.value,
      typeText,
      hasType: typeText.length > 0,
      equalsOffset: equalsIndex === -1 ? undefined : tokens[equalsIndex].start,
      initializerStartOffset: initializerToken ? initializerToken.start : undefined,
      startOffset: nameToken.start,
      endOffset: nameToken.end,
      range: tokenRange(nameToken),
      depth: depths[position],
      scope: scopeRecordAt(index, token.start)
    });
  }

  return bindings;
}

function braceDepths(index) {
  if (index.braceDepths) {
    return index.braceDepths;
  }
  const tokens = index.codeTokens;
  const depths = new Array(tokens.length);
  let depth = 0;
  for (let position = 0; position < tokens.length; position += 1) {
    depths[position] = depth;
    const value = tokens[position].value;
    if (value === '{') {
      depth += 1;
    } else if (value === '}') {
      depth = Math.max(0, depth - 1);
    }
  }
  index.braceDepths = depths;
  return depths;
}

function depthAtOffset(index, offset) {
  const depths = braceDepths(index);
  const position = tokenIndexAtOffset(index, offset);
  if (position < 0) {
    return 0;
  }
  return depths[position];
}

function scopeRecordAt(index, offset) {
  const { scopeAt } = require('./symbolIndex');
  return scopeAt(index, offset);
}

function scopeContains(scope, candidate) {
  if (!scope) {
    return true;
  }
  let current = candidate;
  while (current) {
    if (current === scope) {
      return true;
    }
    current = current.parent;
  }
  return false;
}

function resolveLocalBinding(index, name, offset) {
  const table = ensureStructure(index);
  const candidates = table.bindingsByName.get(name);
  if (!candidates || candidates.length === 0) {
    return undefined;
  }
  const referenceDepth = depthAtOffset(index, offset);
  const referenceScope = scopeRecordAt(index, offset);
  let best;
  for (const binding of candidates) {
    if (binding.startOffset > offset) {
      continue;
    }
    if (binding.depth > referenceDepth) {
      continue;
    }
    if (!scopeContains(binding.scope, referenceScope)) {
      continue;
    }
    if (!best || binding.startOffset > best.startOffset) {
      best = binding;
    }
  }
  return best;
}

function callAt(index, offset) {
  const tokens = index.codeTokens;
  let position = tokenIndexAtOffset(index, offset);
  if (
    position >= 0 &&
    tokens[position].start === offset &&
    (tokens[position].value === ')' ||
      tokens[position].value === ']' ||
      tokens[position].value === '}' ||
      tokens[position].value === ',')
  ) {
    position -= 1;
  }
  if (position < 0) {
    return undefined;
  }

  let best;
  for (let cursor = position; cursor >= 0; cursor -= 1) {
    const token = tokens[cursor];
    const value = token.value;
    if ((value === ')' || value === '}') && cursor < position) {
      const match = index.bracketMatches.get(cursor);
      if (match !== undefined && match >= 0 && match < cursor) {
        cursor = match;
        continue;
      }
    }
    if (value === ';' || value === '{' || value === '}' || value === ')') {
      break;
    }
    if (value !== '(') {
      continue;
    }
    if (offset <= token.start) {
      continue;
    }
    const close = index.bracketMatches.get(cursor);
    const closeIndex = close === undefined ? tokens.length - 1 : close;
    if (close !== undefined && offset > tokens[closeIndex].start) {
      continue;
    }
    best = { openIndex: cursor, closeIndex };
    break;
  }

  if (!best) {
    return undefined;
  }

  let calleeIndex = best.openIndex - 1;
  if (calleeIndex < 0) {
    return undefined;
  }
  if (tokens[calleeIndex].value === '>') {
    let depth = 1;
    calleeIndex -= 1;
    while (calleeIndex >= 0 && depth > 0) {
      const value = tokens[calleeIndex].value;
      if (value === '>') {
        depth += 1;
      } else if (value === '<') {
        depth -= 1;
      } else if (isAngleCloseRun(value)) {
        depth -= value.length;
      }
      calleeIndex -= 1;
    }
  }
  const calleeToken = tokens[calleeIndex];
  if (!calleeToken || calleeToken.type !== 'identifier') {
    return undefined;
  }

  let activeParameter = 0;
  let depth = 0;
  const limit = Math.min(position, best.closeIndex);
  for (let cursor = best.openIndex + 1; cursor <= limit; cursor += 1) {
    const value = tokens[cursor].value;
    if (value === ',' && depth === 0) {
      activeParameter += 1;
      continue;
    }
    depth = updateNesting(depth, value);
  }

  const receiverIndex = calleeIndex - 2;
  const receiver =
    receiverIndex >= 0 && (tokens[calleeIndex - 1].value === '.' || tokens[calleeIndex - 1].value === '::')
      ? tokens[receiverIndex]
      : undefined;

  return {
    openIndex: best.openIndex,
    closeIndex: best.closeIndex,
    calleeToken,
    calleeIndex,
    receiver,
    activeParameter
  };
}

function statementBoundsAt(index, offset) {
  const tokens = index.codeTokens;
  const position = tokenIndexAtOffset(index, offset);
  if (position < 0) {
    return undefined;
  }
  let depth = 0;
  let start = 0;
  for (let cursor = position; cursor >= 0; cursor -= 1) {
    const value = tokens[cursor].value;
    if (value === ')' || value === ']' || value === '}') {
      depth += 1;
    } else if (value === '{') {
      if (depth > 0) {
        depth -= 1;
      } else {
        start = cursor + 1;
        break;
      }
    } else if (value === '(' || value === '[') {
      if (depth > 0) {
        depth -= 1;
      }
    } else if (depth === 0 && (value === ';' || value === ':')) {
      start = cursor + 1;
      break;
    }
  }

  depth = 0;
  let openedBrace = false;
  let end = position;
  for (let cursor = position; cursor < tokens.length; cursor += 1) {
    const value = tokens[cursor].value;
    if (value === ';' && depth === 0) {
      end = cursor;
      break;
    }
    if (value === '}') {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && openedBrace) {
          end = cursor;
          break;
        }
      } else {
        end = Math.max(position, cursor - 1);
        break;
      }
    } else if (value === '(' || value === '[') {
      depth += 1;
    } else if (value === ')' || value === ']') {
      depth = Math.max(0, depth - 1);
    } else if (value === '{') {
      depth += 1;
      openedBrace = true;
    }
    end = cursor;
  }

  const first = tokens[start];
  const last = tokens[end];
  if (!first || !last || last.end < first.start) {
    return undefined;
  }
  return {
    startOffset: first.start,
    endOffset: last.end,
    range: {
      start: { line: first.line, character: first.column },
      end: { line: last.endLine, character: last.endColumn }
    }
  };
}

module.exports = {
  MODIFIER_KEYWORDS,
  FUNCTION_KINDS,
  TYPE_DECLARATION_KINDS,
  DECLARATION_KEYWORDS,
  BINDING_KEYWORDS,
  tokenAtOffset,
  tokenIndexAtOffset,
  headerOf,
  parametersOf,
  genericsOf,
  modifiersOf,
  signatureOf,
  structureOf,
  ensureStructure,
  depthAtOffset,
  braceDepths,
  resolveLocalBinding,
  resolveLocalName,
  resolveGenericName,
  callAt,
  statementBoundsAt,
  scopeContains,
  tokenRange
};
