'use strict';

const { parseDocument } = require('./parser');
const { KEYWORDS, findDocumentation } = require('./languageData');

const TYPE_KINDS = new Set(['struct', 'class', 'interface', 'enum', 'type']);
const MEMBER_KINDS = new Set(['field', 'method', 'variant']);
const CALLABLE_KINDS = new Set(['function', 'method', 'struct', 'class', 'type']);
const SCOPE_KINDS = new Set([
  'module', 'function', 'method', 'struct', 'class', 'interface', 'enum', 'impl', 'type'
]);
const NAVIGABLE_KINDS = new Set([
  'module', 'function', 'method', 'struct', 'class', 'interface', 'enum', 'type', 'field', 'variant'
]);
const MODIFIERS = new Set(['public', 'private', 'protected']);
const RECEIVER_KINDS = new Set([...TYPE_KINDS, 'module']);

function tokenRange(token) {
  return {
    start: { line: token.line, character: token.column },
    end: { line: token.endLine, character: token.endColumn }
  };
}

function symbolRange(symbol) {
  return {
    start: { line: symbol.selection.start.line, character: symbol.selection.start.character },
    end: { line: symbol.selection.end.line, character: symbol.selection.end.character }
  };
}

function visibilityOf(symbol, tokens, tokenIndexByStart) {
  const nameIndex = tokenIndexByStart.get(symbol.selectionOffset);
  if (nameIndex === undefined) {
    return undefined;
  }
  for (let index = nameIndex; index >= 0; index -= 1) {
    const token = tokens[index];
    if (token.start < symbol.startOffset) {
      break;
    }
    if (MODIFIERS.has(token.value)) {
      return token.value;
    }
  }
  return undefined;
}

function buildSymbolIndex(text, options = {}) {
  const parsed = parseDocument(text);
  const documentId = options.documentId || '<document>';
  const records = [];
  const roots = [];
  const declarationByOffset = new Map();
  const rootBindings = new Set();
  const tokenIndexByStart = new Map();
  parsed.codeTokens.forEach((token, index) => {
    tokenIndexByStart.set(token.start, index);
  });

  function makeRecord(symbol, parent) {
    const record = {
      id: records.length,
      name: symbol.name,
      kind: symbol.kind,
      documentId,
      symbol,
      parent,
      scope: parent,
      children: [],
      qualifiedName: symbol.name,
      visibility: visibilityOf(symbol, parsed.codeTokens, tokenIndexByStart),
      ambiguous: false,
      bindings: new Set(),
      references: [],
      declaration: {
        startOffset: symbol.startOffset,
        endOffset: symbol.endOffset,
        range: {
          start: { line: symbol.start.line, character: symbol.start.character },
          end: { line: symbol.end.line, character: symbol.end.character }
        }
      },
      selection: {
        startOffset: symbol.selectionOffset,
        endOffset: symbol.selectionEndOffset,
        range: symbolRange(symbol)
      }
    };

    records.push(record);
    if (record.kind !== 'impl') {
      declarationByOffset.set(record.selection.startOffset, record);
    }
    return record;
  }

  function visit(symbol, parent) {
    const record = makeRecord(symbol, parent);
    if (parent) {
      parent.children.push(record);
    } else {
      roots.push(record);
    }
    for (const child of symbol.children) {
      visit(child, record);
    }
  }

  for (const symbol of parsed.symbols) {
    visit(symbol, null);
  }

  const moduleRecord = roots.find((record) => record.kind === 'module');

  for (const record of records) {
    if (!record.parent) {
      record.qualifiedName = record.kind === 'module'
        ? record.name
        : `${moduleRecord ? `${moduleRecord.name}.` : ''}${record.name}`;
      continue;
    }
    record.qualifiedName = `${record.parent.qualifiedName}.${record.name}`;
  }

  const groups = new Map();
  for (const record of records) {
    if (!NAVIGABLE_KINDS.has(record.kind)) {
      continue;
    }
    const key = `${record.parent ? record.parent.id : 'root'}|${record.name}`;
    const group = groups.get(key);
    if (group) {
      group.push(record);
    } else {
      groups.set(key, [record]);
    }
  }

  for (const group of groups.values()) {
    if (group.length < 2) {
      continue;
    }
    for (const record of group) {
      record.ambiguous = true;
    }
  }

  const markTainted = (record) => {
    if (record.ambiguous) {
      for (const child of record.children) {
        child.ambiguous = true;
      }
    }
    for (const child of record.children) {
      markTainted(child);
    }
  };
  for (const root of roots) {
    markTainted(root);
  }

  const byName = new Map();
  const childrenByName = new Map();
  for (const record of records) {
    const group = byName.get(record.name);
    if (group) {
      group.push(record);
    } else {
      byName.set(record.name, [record]);
    }
    if (record.children.length > 0) {
      const childGroups = new Map();
      for (const child of record.children) {
        const childGroup = childGroups.get(child.name);
        if (childGroup) {
          childGroup.push(child);
        } else {
          childGroups.set(child.name, [child]);
        }
      }
      childrenByName.set(record, childGroups);
    }
  }

  const rootsByName = new Map();
  for (const record of roots) {
    const group = rootsByName.get(record.name);
    if (group) {
      group.push(record);
    } else {
      rootsByName.set(record.name, [record]);
    }
  }

  const selectionRecords = records
    .filter((record) => record.kind !== 'impl')
    .slice()
    .sort((left, right) =>
      left.selection.startOffset - right.selection.startOffset || left.id - right.id
    );

  const index = {
    text,
    documentId,
    tokens: parsed.tokens,
    codeTokens: parsed.codeTokens,
    symbols: parsed.symbols,
    records,
    roots,
    moduleRecord,
    declarationByOffset,
    rootBindings,
    tokenIndexByStart,
    byName,
    childrenByName,
    rootsByName,
    selectionRecords,
    scopeSegments: buildScopeSegments(records)
  };

  collectParameterBindings(index);
  collectLocalBindings(index);
  index.typeContexts = collectTypeContexts(index);
  collectReferences(index);
  return index;
}

function findClosing(tokens, openIndex, open, close) {
  let depth = 0;
  for (let index = openIndex; index < tokens.length; index += 1) {
    if (tokens[index].value === open) {
      depth += 1;
    } else if (tokens[index].value === close) {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }
  return tokens.length - 1;
}

function splitTopLevel(tokens, start, end, separator) {
  const segments = [];
  let depth = 0;
  let segmentStart = start;

  for (let index = start; index <= end; index += 1) {
    const value = tokens[index].value;
    if (value === separator && depth === 0) {
      segments.push(tokens.slice(segmentStart, index));
      segmentStart = index + 1;
      continue;
    }
    depth = updateNesting(depth, value);
  }

  segments.push(tokens.slice(segmentStart, end + 1));
  return segments;
}

function lastIdentifier(tokens) {
  for (let index = tokens.length - 1; index >= 0; index -= 1) {
    if (tokens[index].type === 'identifier') {
      return tokens[index];
    }
  }
  return undefined;
}

function angleDelta(value) {
  if (!/^[<>]+$/.test(value)) {
    return 0;
  }
  let delta = 0;
  for (const character of value) {
    delta += character === '<' ? 1 : -1;
  }
  return delta;
}

function updateNesting(depth, value) {
  if (value === '(' || value === '[' || value === '{') {
    return depth + 1;
  }
  if (value === ')' || value === ']' || value === '}') {
    return depth - 1;
  }
  const delta = angleDelta(value);
  return delta === 0 ? depth : depth + delta;
}

function markIdentifiers(tokens, starts, startIndex, endIndex) {
  for (let index = Math.max(0, startIndex); index <= Math.min(endIndex, tokens.length - 1); index += 1) {
    if (tokens[index].type === 'identifier') {
      starts.add(tokens[index].start);
    }
  }
}

function markParameterTypes(tokens, starts, openIndex, closeIndex, singleAsType = false) {
  const segments = splitTopLevel(tokens, openIndex + 1, closeIndex - 1, ',');
  for (const segment of segments) {
    const identifiers = segment.filter((token) => token.type === 'identifier');
    if (identifiers.length === 0) {
      continue;
    }
    if (identifiers.length === 1) {
      if (singleAsType) {
        starts.add(identifiers[0].start);
      }
      continue;
    }
    const nameToken = identifiers[identifiers.length - 1];
    for (const token of identifiers) {
      if (token !== nameToken) {
        starts.add(token.start);
      }
    }
  }
}

function isImportAlias(tokens, index) {
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const value = tokens[cursor].value;
    if (value === 'import') {
      return true;
    }
    if (value === ';' || value === '{' || value === '}') {
      return false;
    }
  }
  return false;
}

function collectTypeContexts(index) {
  const tokens = index.codeTokens;
  const starts = new Set();

  for (const record of index.records) {
    const declarationIndex = index.tokenIndexByStart.get(record.declaration.startOffset);
    const nameIndex = index.tokenIndexByStart.get(record.selection.startOffset);
    if (declarationIndex === -1 || nameIndex === -1) {
      continue;
    }

    if (record.kind === 'function' || record.kind === 'method') {
      let functionIndex = nameIndex;
      while (functionIndex > declarationIndex && tokens[functionIndex].value !== 'function') {
        functionIndex -= 1;
      }
      markIdentifiers(tokens, starts, declarationIndex, functionIndex - 1);

      let openIndex = -1;
      for (let cursor = nameIndex + 1; cursor < tokens.length; cursor += 1) {
        if (tokens[cursor].value === '(') {
          openIndex = cursor;
          break;
        }
        if (tokens[cursor].value === '{' || tokens[cursor].value === ';') {
          break;
        }
      }
      if (openIndex !== -1) {
        const closeIndex = findClosing(tokens, openIndex, '(', ')');
        markParameterTypes(tokens, starts, openIndex, closeIndex);
      }

      let whereIndex = -1;
      for (let cursor = Math.max(openIndex, nameIndex); cursor < tokens.length; cursor += 1) {
        if (tokens[cursor].value === 'where') {
          whereIndex = cursor;
          break;
        }
        if (tokens[cursor].value === '{' || tokens[cursor].value === ';') {
          break;
        }
      }
      if (whereIndex !== -1) {
        let colonIndex = -1;
        for (let cursor = whereIndex + 1; cursor < tokens.length; cursor += 1) {
          if (tokens[cursor].value === ':') {
            colonIndex = cursor;
            break;
          }
          if (tokens[cursor].value === '{' || tokens[cursor].value === ';') {
            break;
          }
        }
        if (colonIndex !== -1) {
          markIdentifiers(tokens, starts, colonIndex + 1, findBoundEnd(tokens, colonIndex + 1));
        }
      }
    } else if (record.kind === 'type') {
      let equalsIndex = -1;
      for (let cursor = nameIndex + 1; cursor < tokens.length; cursor += 1) {
        if (tokens[cursor].value === '=') {
          equalsIndex = cursor;
          break;
        }
        if (tokens[cursor].value === ';' || tokens[cursor].value === '}') {
          break;
        }
      }
      if (equalsIndex !== -1) {
        markIdentifiers(tokens, starts, equalsIndex + 1, findBoundEnd(tokens, equalsIndex + 1, ';', false));
      }
    } else if (record.kind === 'field') {
      markIdentifiers(tokens, starts, declarationIndex, nameIndex - 1);
    } else if (record.kind === 'variant') {
      let openIndex = nameIndex + 1;
      if (tokens[openIndex] && tokens[openIndex].value === '(') {
        const closeIndex = findClosing(tokens, openIndex, '(', ')');
        markParameterTypes(tokens, starts, openIndex, closeIndex, true);
      }
    } else if (record.kind === 'impl') {
      let forIndex = -1;
      let openIndex = -1;
      for (let cursor = declarationIndex + 1; cursor < tokens.length; cursor += 1) {
        if (tokens[cursor].value === 'for') {
          forIndex = cursor;
          break;
        }
        if (tokens[cursor].value === '{' || tokens[cursor].value === ';') {
          openIndex = cursor;
          break;
        }
      }
      if (forIndex !== -1) {
        markIdentifiers(tokens, starts, declarationIndex + 1, forIndex - 1);
        let targetEnd = forIndex + 1;
        while (targetEnd < tokens.length) {
          if (tokens[targetEnd].value === '{' || tokens[targetEnd].value === ';') {
            break;
          }
          targetEnd += 1;
        }
        markIdentifiers(tokens, starts, forIndex + 1, targetEnd - 1);
      }
    }
  }

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];

    if ((token.value === 'as' && !isImportAlias(tokens, index)) || token.value === '->') {
      markTypePath(tokens, starts, index + 1);
    } else if (token.value === 'sizeof' && tokens[index + 1] && tokens[index + 1].value === '(') {
      const closeIndex = findClosing(tokens, index + 1, '(', ')');
      markIdentifiers(tokens, starts, index + 2, closeIndex - 1);
    } else if (token.value === 'where') {
      let colonIndex = -1;
      for (let cursor = index + 1; cursor < tokens.length; cursor += 1) {
        if (tokens[cursor].value === ':') {
          colonIndex = cursor;
          break;
        }
        if (tokens[cursor].value === '{' || tokens[cursor].value === ';') {
          break;
        }
      }
      if (colonIndex !== -1) {
        markIdentifiers(tokens, starts, colonIndex + 1, findBoundEnd(tokens, colonIndex + 1));
      }
    }
  }

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.value === 'let' || token.value === 'var' || token.value === 'const') {
      const endIndex = statementEnd(tokens, index + 1);
      let equalsIndex = -1;
      let depth = 0;
      for (let cursor = index + 1; cursor < endIndex; cursor += 1) {
        if (tokens[cursor].value === '=' && depth === 0) {
          equalsIndex = cursor;
          break;
        }
        depth = updateNesting(depth, tokens[cursor].value);
      }
      const nameEnd = equalsIndex === -1 ? endIndex : equalsIndex;
      let nameIndex = -1;
      for (let cursor = nameEnd - 1; cursor > index; cursor -= 1) {
        if (tokens[cursor].type === 'identifier') {
          nameIndex = cursor;
          break;
        }
      }
      if (nameIndex !== -1) {
        markIdentifiers(tokens, starts, index + 1, nameIndex - 1);
      }
    }

    if (token.type === 'identifier' && tokens[index + 1] && tokens[index + 1].value === '{') {
      starts.add(token.start);
    }
  }

  return starts;
}

function findBoundEnd(tokens, start, defaultEnd = '{', stopAtComma = true) {
  let depth = 0;
  for (let index = start; index < tokens.length; index += 1) {
    const value = tokens[index].value;
    if (
      depth === 0 &&
      (value === defaultEnd || value === ';' || (stopAtComma && value === ','))
    ) {
      return index - 1;
    }
    depth = updateNesting(depth, value);
  }
  return tokens.length - 1;
}

function markTypePath(tokens, starts, start) {
  let index = start;
  let depth = 0;
  while (index < tokens.length) {
    const token = tokens[index];
    if (token.value === '(' || token.value === ')' || token.value === ';' || token.value === '{' || token.value === '}') {
      break;
    }
    if (token.type === 'identifier') {
      starts.add(token.start);
    } else if (token.value === '<') {
      depth += 1;
    } else if (token.value === '>' || token.value === '>>') {
      depth += angleDelta(token.value);
      if (depth <= 0) {
        index += 1;
        break;
      }
    } else if (token.value === ',' && depth === 0) {
      break;
    }
    index += 1;
  }
}

function addReference(index, record, token) {
  if (!record || record.ambiguous || index.declarationByOffset.has(token.start)) {
    return;
  }
  if (index.referenceByStart.has(token.start)) {
    return;
  }

  const reference = {
    startOffset: token.start,
    endOffset: token.end,
    range: tokenRange(token)
  };
  record.references.push(reference);
  index.referenceByStart.set(token.start, { record, token, reference });
  index.referenceTokens.push({ start: token.start, end: token.end, record, token, reference });
}

function directMembers(index, record, name) {
  if (!record) {
    return [];
  }
  const group = index.childrenByName.get(record);
  const candidates = group ? group.get(name) : undefined;
  if (!candidates) {
    return [];
  }
  const members = [];
  for (const child of candidates) {
    if (MEMBER_KINDS.has(child.kind) && !child.ambiguous) {
      members.push(child);
    }
  }
  return members;
}

function moduleMembers(index, name) {
  const candidates = index.rootsByName.get(name);
  if (!candidates) {
    return [];
  }
  const members = [];
  for (const record of candidates) {
    if (NAVIGABLE_KINDS.has(record.kind)) {
      members.push(record);
    }
  }
  return members;
}

function implTargetRecord(index, impl) {
  const match = / for (.+)$/.exec(impl.name);
  if (!match) {
    return undefined;
  }
  const target = match[1].split('<')[0];
  const identifiers = target.match(/[A-Za-z_][A-Za-z0-9_]*/g);
  if (!identifiers || identifiers.length === 0) {
    return undefined;
  }
  return resolveSimple(
    index,
    identifiers[identifiers.length - 1],
    impl.declaration.startOffset,
    TYPE_KINDS,
    { ignoreBindings: true }
  );
}

function selfContainer(index, offset) {
  let scope = scopeAt(index, offset);
  while (scope) {
    if (scope.kind === 'impl') {
      return { record: scope, target: implTargetRecord(index, scope) };
    }
    if (scope.kind === 'class' || scope.kind === 'struct' || scope.kind === 'interface') {
      return { record: scope, target: scope };
    }
    scope = scope.parent;
  }
  return undefined;
}

function selfMember(index, container, name) {
  if (!container) {
    return undefined;
  }
  const own = directMembers(index, container.record, name);
  if (own.length === 1) {
    return own[0];
  }
  if (own.length > 1) {
    return undefined;
  }
  if (container.target && container.target !== container.record) {
    const targetMembers = directMembers(index, container.target, name);
    return targetMembers.length === 1 ? targetMembers[0] : undefined;
  }
  return undefined;
}

function resolveQualified(index, tokens, tokenIndex, token) {
  const dot = tokens[tokenIndex - 1];
  const receiver = tokens[tokenIndex - 2];
  if (!dot || !receiver || (dot.value !== '.' && dot.value !== '::')) {
    return;
  }

  const memberName = token.value;
  if (receiver.value === 'self') {
    const member = selfMember(index, selfContainer(index, token.start), memberName);
    addReference(index, member, token);
    return;
  }

  if (receiver.type !== 'identifier') {
    return;
  }

  const receiverRecord = resolveSimple(index, receiver.value, receiver.start, RECEIVER_KINDS, { ignoreBindings: true });
  if (!receiverRecord) {
    return;
  }

  addReference(index, receiverRecord, receiver);

  const members = receiverRecord.kind === 'module'
    ? moduleMembers(index, memberName)
    : directMembers(index, receiverRecord, memberName);
  if (members.length === 1) {
    addReference(index, members[0], token);
  }
}

function isCallStart(tokens, index) {
  let cursor = index + 1;
  if (!tokens[cursor]) {
    return false;
  }
  if (tokens[cursor].value === '<') {
    let depth = 1;
    cursor += 1;
    while (cursor < tokens.length && depth > 0) {
      const value = tokens[cursor].value;
      if (value === '<') {
        depth += 1;
      } else if (/^>+$/.test(value)) {
        depth -= value.length;
      }
      cursor += 1;
    }
  }
  return Boolean(tokens[cursor] && tokens[cursor].value === '(');
}

function findBraceEnd(tokens, openIndex) {
  let depth = 0;
  for (let index = openIndex; index < tokens.length; index += 1) {
    if (tokens[index].value === '{') {
      depth += 1;
    } else if (tokens[index].value === '}') {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }
  return tokens.length - 1;
}

function collectLiteralFields(index) {
  const tokens = index.codeTokens;
  const targets = new Map();

  for (let startIndex = 0; startIndex < tokens.length - 1; startIndex += 1) {
    const token = tokens[startIndex];
    if (
      token.type !== 'identifier' ||
      !index.typeContexts.has(token.start) ||
      tokens[startIndex + 1].value !== '{' ||
      index.declarationByOffset.has(token.start)
    ) {
      continue;
    }
    const type = resolveSimple(index, token.value, token.start, TYPE_KINDS, { ignoreBindings: true });
    if (!type) {
      continue;
    }

    const closeIndex = findBraceEnd(tokens, startIndex + 1);
    let depth = 1;
    for (let cursor = startIndex + 2; cursor < closeIndex; cursor += 1) {
      const current = tokens[cursor];
      if (current.value === '{') {
        depth += 1;
      } else if (current.value === '}') {
        depth -= 1;
      } else if (
        depth === 1 &&
        current.type === 'identifier' &&
        tokens[cursor + 1] &&
        tokens[cursor + 1].value === ':'
      ) {
        const groups = index.childrenByName.get(type);
        const candidates = groups ? groups.get(current.value) : undefined;
        let field;
        if (candidates) {
          for (const child of candidates) {
            if (child.kind === 'field' && !child.ambiguous) {
              field = child;
              break;
            }
          }
        }
        if (field) {
          targets.set(current.start, field);
        }
      }
    }
  }

  return targets;
}

function collectReferences(index) {
  const tokens = index.codeTokens;
  index.referenceByStart = new Map();
  index.referenceTokens = [];
  index.fieldLabelTargets = collectLiteralFields(index);

  for (let indexToken = 0; indexToken < tokens.length; indexToken += 1) {
    const token = tokens[indexToken];
    if (token.type !== 'identifier' || index.declarationByOffset.has(token.start)) {
      continue;
    }

    const previous = tokens[indexToken - 1];
    if (previous && (previous.value === '.' || previous.value === '::')) {
      resolveQualified(index, tokens, indexToken, token);
      continue;
    }

    if (isCallStart(tokens, indexToken)) {
      addReference(
        index,
        resolveSimple(index, token.value, token.start, CALLABLE_KINDS),
        token
      );
      continue;
    }

    if (index.typeContexts.has(token.start)) {
      addReference(
        index,
        resolveSimple(index, token.value, token.start, TYPE_KINDS, { ignoreBindings: true }),
        token
      );
      continue;
    }

    const field = index.fieldLabelTargets.get(token.start);
    if (field) {
      addReference(index, field, token);
    }
  }

  index.referenceTokens.sort((left, right) => left.start - right.start);
}

function referenceAtOffset(index, offset) {
  const references = index.referenceTokens;
  let low = 0;
  let high = references.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const entry = references[middle];
    if (offset < entry.start) {
      high = middle - 1;
    } else if (offset > entry.end) {
      low = middle + 1;
    } else {
      return entry;
    }
  }
  return undefined;
}

function resolveAtOffset(index, offset) {
  const declaration = recordAtOffset(index, offset);
  if (declaration) {
    return { record: declaration, role: 'declaration', token: undefined };
  }
  const reference = referenceAtOffset(index, offset);
  if (reference) {
    return { record: reference.record, role: 'reference', token: reference.token };
  }
  return undefined;
}

function getDefinition(index, offset) {
  const resolved = resolveAtOffset(index, offset);
  if (!resolved || resolved.record.ambiguous) {
    return undefined;
  }
  return { record: resolved.record, range: resolved.record.selection.range };
}

function getReferences(index, offset, includeDeclaration = false) {
  const resolved = resolveAtOffset(index, offset);
  if (!resolved || resolved.record.ambiguous) {
    return { record: undefined, ranges: [] };
  }

  const ranges = resolved.record.references.map((reference) => reference.range);
  if (includeDeclaration) {
    ranges.unshift(resolved.record.selection.range);
  }
  return { record: resolved.record, ranges };
}

function isValidRenameIdentifier(name) {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name);
}

function getRenameRanges(index, offset, newName) {
  const resolved = resolveAtOffset(index, offset);
  if (!resolved) {
    throw new Error('No local Nirqoba declaration or verified reference was found at this position.');
  }
  const record = resolved.record;
  if (record.kind === 'module') {
    throw new Error('The module name is tied to the file name and cannot be renamed safely.');
  }
  if (record.ambiguous) {
    throw new Error(`The declaration "${record.name}" is ambiguous in this document.`);
  }
  if (!isValidRenameIdentifier(newName)) {
    throw new Error('The new name must start with a letter or underscore and contain only letters, digits and underscores.');
  }
  if (KEYWORDS.has(newName) || findDocumentation(newName)) {
    throw new Error(`"${newName}" is reserved by the Nirqoba language.`);
  }
  if (newName === record.name) {
    return { record, ranges: [] };
  }

  const siblings = record.parent ? record.parent.children : index.roots;
  if (siblings.some((sibling) => sibling !== record && sibling.name === newName && NAVIGABLE_KINDS.has(sibling.kind))) {
    throw new Error(`The name "${newName}" already exists in this scope.`);
  }

  if (hasUnsafeOccurrence(index, record)) {
    throw new Error(`The rename is unsafe because "${record.name}" has unresolved occurrences in the document.`);
  }
  if (hasBindingConflict(index, record, newName)) {
    throw new Error(`The name "${newName}" is shadowed by a local binding at a reference.`);
  }

  const ranges = [record.selection.range];
  for (const reference of record.references) {
    ranges.push(reference.range);
  }
  return { record, ranges };
}

function hasUnsafeOccurrence(index, record) {
  const tokens = index.codeTokens;
  for (let indexToken = 0; indexToken < tokens.length; indexToken += 1) {
    const token = tokens[indexToken];
    if (token.type !== 'identifier' || token.value !== record.name) {
      continue;
    }
    if (index.declarationByOffset.has(token.start) || index.referenceByStart.has(token.start)) {
      continue;
    }

    const previous = tokens[indexToken - 1];
    const member = Boolean(previous && (previous.value === '.' || previous.value === '::'));

    if (TYPE_KINDS.has(record.kind) && (index.typeContexts.has(token.start) || member)) {
      return true;
    }
    if ((record.kind === 'function' || record.kind === 'method') && isCallStart(tokens, indexToken)) {
      return true;
    }
    if (record.kind === 'method' && member) {
      return true;
    }
    if ((record.kind === 'field' || record.kind === 'variant') && (member || index.fieldLabelTargets.has(token.start))) {
      return true;
    }
  }
  return false;
}

function hasBindingConflict(index, record, newName) {
  if (record.kind !== 'function' && record.kind !== 'method') {
    return false;
  }
  for (const reference of record.references) {
    let scope = scopeAt(index, reference.startOffset);
    while (scope) {
      if (scope.bindings.has(newName)) {
        return true;
      }
      scope = scope.parent;
    }
    if (index.rootBindings.has(newName)) {
      return true;
    }
  }
  return false;
}

function prepareRename(index, offset) {
  const resolved = resolveAtOffset(index, offset);
  if (!resolved || resolved.record.ambiguous || resolved.record.kind === 'module') {
    return undefined;
  }
  return { record: resolved.record, range: resolved.record.selection.range };
}

function collectParameterBindings(index) {
  for (const record of index.records) {
    if (record.kind !== 'function' && record.kind !== 'method') {
      continue;
    }

    const nameIndex = index.tokenIndexByStart.get(record.selection.startOffset);
    if (nameIndex === undefined) {
      continue;
    }

    let openIndex = -1;
    for (let cursor = nameIndex + 1; cursor < index.codeTokens.length; cursor += 1) {
      const value = index.codeTokens[cursor].value;
      if (value === '(') {
        openIndex = cursor;
        break;
      }
      if (value === '{' || value === ';') {
        break;
      }
    }
    if (openIndex === -1) {
      continue;
    }

    const closeIndex = findClosing(index.codeTokens, openIndex, '(', ')');
    const segments = splitTopLevel(index.codeTokens, openIndex + 1, closeIndex - 1, ',');
    for (const segment of segments) {
      const nameToken = lastIdentifier(segment);
      if (nameToken) {
        record.bindings.add(nameToken.value);
      }
    }
  }
}

function statementEnd(tokens, start) {
  let depth = 0;
  for (let index = start; index < tokens.length; index += 1) {
    const value = tokens[index].value;
    if (value === ';' && depth <= 0) {
      return index;
    }
    depth = updateNesting(depth, value);
  }
  return tokens.length - 1;
}

function collectLocalBindings(index) {
  for (let tokenIndex = 0; tokenIndex < index.codeTokens.length; tokenIndex += 1) {
    const token = index.codeTokens[tokenIndex];
    if (token.value !== 'let' && token.value !== 'var' && token.value !== 'const') {
      continue;
    }

    const endIndex = statementEnd(index.codeTokens, tokenIndex + 1);
    let equalsIndex = -1;
    let depth = 0;
    for (let cursor = tokenIndex + 1; cursor < endIndex; cursor += 1) {
      const value = index.codeTokens[cursor].value;
      if (value === '=' && depth === 0) {
        equalsIndex = cursor;
        break;
      }
      depth = updateNesting(depth, value);
    }

    const nameEnd = equalsIndex === -1 ? endIndex : equalsIndex;
    let nameToken;
    for (let cursor = nameEnd - 1; cursor > tokenIndex; cursor -= 1) {
      if (index.codeTokens[cursor].type === 'identifier') {
        nameToken = index.codeTokens[cursor];
        break;
      }
    }
    if (!nameToken) {
      continue;
    }

    const scope = scopeAt(index, token.start);
    if (scope) {
      scope.bindings.add(nameToken.value);
    } else {
      index.rootBindings.add(nameToken.value);
    }
  }
}

function recordAtOffset(index, offset) {
  const records = index.selectionRecords;
  let low = 0;
  let high = records.length - 1;
  let found = -1;

  while (low <= high) {
    const middle = (low + high) >> 1;
    if (records[middle].selection.startOffset <= offset) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }

  if (found === -1) {
    return undefined;
  }
  const record = records[found];
  return offset <= record.selection.endOffset ? record : undefined;
}

function buildScopeSegments(records) {
  const events = [];

  for (const record of records) {
    if (!SCOPE_KINDS.has(record.kind)) {
      continue;
    }
    events.push({ offset: record.declaration.startOffset, type: 1, record });
    events.push({ offset: record.declaration.endOffset + 1, type: 0, record });
  }

  if (events.length === 0) {
    return { offsets: [], records: [] };
  }

  events.sort((left, right) => left.offset - right.offset || left.type - right.type);

  const active = [];
  const offsets = [];
  const segmentRecords = [];
  let cursor = 0;

  while (cursor < events.length) {
    const offset = events[cursor].offset;
    while (cursor < events.length && events[cursor].offset === offset) {
      const event = events[cursor];
      if (event.type === 0) {
        const position = active.indexOf(event.record);
        if (position !== -1) {
          active.splice(position, 1);
        }
      } else {
        active.push(event.record);
      }
      cursor += 1;
    }

    let best;
    for (const record of active) {
      if (
        !best ||
        record.declaration.startOffset > best.declaration.startOffset ||
        (record.declaration.startOffset === best.declaration.startOffset && record.id > best.id)
      ) {
        best = record;
      }
    }

    offsets.push(offset);
    segmentRecords.push(best);
  }

  return { offsets, records: segmentRecords };
}

function scopeAt(index, offset) {
  const segments = index.scopeSegments;
  if (!segments || segments.offsets.length === 0) {
    return undefined;
  }

  const offsets = segments.offsets;
  let low = 0;
  let high = offsets.length - 1;
  let found = -1;

  while (low <= high) {
    const middle = (low + high) >> 1;
    if (offsets[middle] <= offset) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }

  return found === -1 ? undefined : segments.records[found];
}

function ancestors(record) {
  const result = [];
  let current = record.parent;
  while (current) {
    result.push(current);
    current = current.parent;
  }
  return result;
}

function uniqueCandidates(record, name, kinds, childrenByName) {
  const group = childrenByName.get(record);
  const candidates = group ? group.get(name) : undefined;
  if (!candidates) {
    return undefined;
  }
  let match;
  for (const child of candidates) {
    if (child.ambiguous || !kinds.has(child.kind)) {
      continue;
    }
    if (match) {
      return null;
    }
    match = child;
  }
  return match;
}

function uniqueRootCandidates(index, name, kinds) {
  const candidates = index.rootsByName.get(name);
  if (!candidates) {
    return undefined;
  }
  let match;
  for (const record of candidates) {
    if (record.ambiguous || !kinds.has(record.kind)) {
      continue;
    }
    if (match) {
      return null;
    }
    match = record;
  }
  return match;
}

function resolveSimple(index, name, offset, kinds, options = {}) {
  let scope = scopeAt(index, offset);

  while (scope) {
    if (!options.ignoreBindings && scope.bindings.has(name)) {
      return undefined;
    }
    const candidates = uniqueCandidates(scope, name, kinds, index.childrenByName);
    if (candidates === null) {
      return undefined;
    }
    if (candidates) {
      return candidates;
    }
    scope = scope.parent;
  }

  if (!options.ignoreBindings && index.rootBindings.has(name)) {
    return undefined;
  }

  return uniqueRootCandidates(index, name, kinds) || undefined;
}

module.exports = {
  TYPE_KINDS,
  MEMBER_KINDS,
  CALLABLE_KINDS,
  SCOPE_KINDS,
  NAVIGABLE_KINDS,
  buildSymbolIndex,
  recordAtOffset,
  scopeAt,
  ancestors,
  resolveSimple,
  resolveAtOffset,
  referenceAtOffset,
  getDefinition,
  getReferences,
  getRenameRanges,
  prepareRename,
  isValidRenameIdentifier,
  tokenRange,
  symbolRange
};
