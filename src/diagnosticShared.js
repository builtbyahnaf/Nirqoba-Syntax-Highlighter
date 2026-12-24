'use strict';

const { CATALOG } = require('./diagnosticCatalog');

const DECLARATION_KEYWORDS = new Set([
  'module', 'function', 'struct', 'class', 'enum', 'interface', 'type'
]);
const NAVIGABLE_KINDS = new Set([
  'module', 'function', 'method', 'struct', 'class', 'interface', 'enum', 'type', 'field', 'variant'
]);
const OPENER_FOR = { ')': '(', ']': '[', '}': '{' };
const CLOSER_FOR = { '(': ')', '[': ']', '{': '}' };
const SELF_CONTAINER_KINDS = new Set(['class', 'struct', 'interface', 'impl']);
const CALLABLE_KINDS = new Set(['function', 'method']);
const VISIBILITY_MODIFIERS = new Set(['public', 'private', 'protected']);
const LEADING_DECLARATION_MODIFIERS = new Set([
  'public', 'private', 'protected', 'static', 'async', 'comptime', 'extern'
]);
const VISIBILITY_RECORD_KINDS = new Set([
  'function', 'method', 'struct', 'class', 'interface', 'enum', 'type', 'field'
]);
const STATEMENT_BOUNDARIES = new Set([';', '{', '}', ',']);

function rangeOfToken(token) {
  return {
    start: { line: token.line, character: token.column },
    end: { line: token.endLine, character: token.endColumn }
  };
}

function makeDiagnostic(code, range, message, relatedInformation = []) {
  const definition = CATALOG[code];
  return {
    code,
    severity: definition.severity,
    category: definition.category,
    message,
    range,
    relatedInformation: relatedInformation.filter(Boolean)
  };
}

function related(message, range) {
  return { message, range };
}

function isAngleCloseRun(value) {
  if (value.length === 0) {
    return false;
  }
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) !== 62) {
      return false;
    }
  }
  return true;
}

function findBodyOpenIndex(index, record) {
  const start = index.tokenIndexByStart.get(record.declaration.startOffset);
  if (start === undefined) {
    return undefined;
  }
  for (let cursor = start; cursor < index.codeTokens.length; cursor += 1) {
    const token = index.codeTokens[cursor];
    if (token.start >= record.declaration.endOffset) {
      break;
    }
    if (token.value === '{') {
      return cursor;
    }
  }
  return undefined;
}

function isLeadingDeclarationToken(index, declStart, tokenIndex) {
  let cursor = tokenIndex - 1;
  while (cursor >= declStart) {
    const token = index.codeTokens[cursor];
    if (token.value === ')') {
      const open = index.bracketMatches.get(cursor);
      const nameIndex = open === undefined ? undefined : open - 1;
      const atIndex = nameIndex === undefined ? undefined : nameIndex - 1;
      if (
        open === undefined ||
        atIndex === undefined ||
        atIndex < declStart ||
        index.codeTokens[nameIndex].type !== 'identifier' ||
        index.codeTokens[atIndex].value !== '@'
      ) {
        return false;
      }
      cursor = atIndex - 1;
      continue;
    }
    if (!LEADING_DECLARATION_MODIFIERS.has(token.value)) {
      return false;
    }
    cursor -= 1;
  }
  return true;
}

function statementBounds(index, tokenIndex) {
  let start = tokenIndex;
  while (start > 0 && !STATEMENT_BOUNDARIES.has(index.codeTokens[start - 1].value)) {
    start -= 1;
  }
  let end = tokenIndex;
  while (
    end + 1 < index.codeTokens.length &&
    !STATEMENT_BOUNDARIES.has(index.codeTokens[end].value)
  ) {
    end += 1;
  }
  return { start, end };
}

function visibilityContextReason(index, tokenIndex, recordRanges, depthBefore) {
  const bounds = statementBounds(index, tokenIndex);
  for (let cursor = bounds.start; cursor <= bounds.end; cursor += 1) {
    const value = index.codeTokens[cursor].value;
    if (value === 'let' || value === 'var' || value === 'const') {
      return 'binding';
    }
  }

  let bodyContainer;
  for (const entry of recordRanges) {
    if (
      entry.open !== undefined &&
      tokenIndex > entry.open &&
      tokenIndex < entry.close
    ) {
      if (!bodyContainer || entry.open > bodyContainer.open) {
        bodyContainer = entry;
      }
    }
  }
  if (bodyContainer) {
    if (bodyContainer.kind === 'enum' || bodyContainer.kind === 'interface') {
      return bodyContainer.kind;
    }
    if (bodyContainer.kind === 'struct' || bodyContainer.kind === 'class') {
      return 'field';
    }
    return 'other';
  }

  let headerContainer;
  for (const entry of recordRanges) {
    const headerEnd = entry.open !== undefined ? entry.open : entry.declEnd;
    if (tokenIndex >= entry.declStart && tokenIndex < headerEnd) {
      if (!headerContainer || entry.declStart > headerContainer.declStart) {
        headerContainer = entry;
      }
    }
  }
  if (headerContainer && headerContainer.kind === 'impl') {
    return 'impl';
  }
  if (depthBefore[tokenIndex] > 0) {
    return 'malformed';
  }
  return 'other';
}

function collectVisibilityContext(index) {
  const allowedByIndex = new Map();
  const recordRanges = [];

  for (const record of index.records) {
    const declStart = index.tokenIndexByStart.get(record.declaration.startOffset);
    if (declStart === undefined) {
      continue;
    }
    const anchor = index.tokenIndexByStart.get(record.selection.startOffset);
    let declEnd;
    for (let cursor = declStart; cursor < index.codeTokens.length; cursor += 1) {
      if (index.codeTokens[cursor].start < record.declaration.endOffset) {
        declEnd = cursor;
      } else {
        break;
      }
    }
    const open = findBodyOpenIndex(index, record);
    const close = open === undefined
      ? undefined
      : (index.bracketMatches.get(open) ?? index.codeTokens.length - 1);
    recordRanges.push({ record, kind: record.kind, declStart, declEnd, open, close });

    if (!VISIBILITY_RECORD_KINDS.has(record.kind)) {
      continue;
    }
    if (
      record.kind === 'method' &&
      record.parent &&
      record.parent.kind === 'interface'
    ) {
      continue;
    }
    if (anchor === undefined || anchor <= declStart) {
      continue;
    }
    for (let cursor = declStart; cursor < anchor; cursor += 1) {
      if (
        VISIBILITY_MODIFIERS.has(index.codeTokens[cursor].value) &&
        isLeadingDeclarationToken(index, declStart, cursor) &&
        !allowedByIndex.has(cursor)
      ) {
        allowedByIndex.set(cursor, record);
      }
    }
  }

  const depthBefore = new Array(index.codeTokens.length);
  let depth = 0;
  for (let cursor = 0; cursor < index.codeTokens.length; cursor += 1) {
    depthBefore[cursor] = depth;
    const value = index.codeTokens[cursor].value;
    if (value === '{') {
      depth += 1;
    } else if (value === '}') {
      depth = Math.max(0, depth - 1);
    }
  }

  const contexts = [];
  for (let cursor = 0; cursor < index.codeTokens.length; cursor += 1) {
    const token = index.codeTokens[cursor];
    if (token.type !== 'keyword' || !VISIBILITY_MODIFIERS.has(token.value)) {
      continue;
    }
    const previous = index.codeTokens[cursor - 1];
    if (previous && (previous.value === '.' || previous.value === '::')) {
      continue;
    }
    const statementStart = statementBounds(index, cursor).start;
    const record = allowedByIndex.get(cursor);
    if (record) {
      contexts.push({
        token,
        tokenIndex: cursor,
        allowed: true,
        record,
        statementStart
      });
      continue;
    }
    const reason = visibilityContextReason(index, cursor, recordRanges, depthBefore);
    if (reason === 'malformed') {
      continue;
    }
    if (reason === 'field') {
      contexts.push({
        token,
        tokenIndex: cursor,
        allowed: true,
        record: undefined,
        statementStart
      });
      continue;
    }
    contexts.push({
      token,
      tokenIndex: cursor,
      allowed: false,
      record: undefined,
      reason,
      statementStart
    });
  }
  return contexts;
}

module.exports = {
  DECLARATION_KEYWORDS,
  NAVIGABLE_KINDS,
  OPENER_FOR,
  CLOSER_FOR,
  SELF_CONTAINER_KINDS,
  CALLABLE_KINDS,
  VISIBILITY_MODIFIERS,
  rangeOfToken,
  makeDiagnostic,
  related,
  isAngleCloseRun,
  findBodyOpenIndex,
  statementBounds,
  collectVisibilityContext
};
