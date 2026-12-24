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
const BRACKET_TOKENS = new Set(['{', '}', '(', ')', '[', ']']);
const MODULE_RULE_KEYWORDS = new Set([
  'module', 'import', 'function', 'struct', 'class', 'enum', 'interface', 'impl',
  'type', 'let', 'var', 'const'
]);
const OWNERSHIP_KEYWORDS = new Set(['owned', 'shared', 'managed', 'manual', 'borrow']);

const tokenFactsCache = new WeakMap();
const visibilityContextCache = new WeakMap();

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

function buildTokenFacts(index) {
  const tokens = index.codeTokens;
  const count = tokens.length;
  const statementStart = new Array(count);
  const depthBefore = new Array(count);
  const statementBinding = new Uint8Array(count);
  const bindingStarts = new Uint8Array(count);
  const bracketIndices = [];
  const commentTokens = [];
  const literalTokens = [];
  const declarationKeywords = [];
  const traitKeywords = [];
  const registerKeywords = [];
  const mutKeywords = [];
  const borrowKeywords = [];
  const ownershipKeywords = [];
  const visibilityKeywords = [];
  const selfKeywords = [];
  const implKeywords = [];
  const moduleRuleKeywords = [];
  let start = 0;
  let depth = 0;

  for (let cursor = 0; cursor < count; cursor += 1) {
    const token = tokens[cursor];
    const value = token.value;
    if (cursor === 0 || STATEMENT_BOUNDARIES.has(tokens[cursor - 1].value)) {
      start = cursor;
    }
    statementStart[cursor] = start;
    depthBefore[cursor] = depth;
    if (value === '{') {
      depth += 1;
    } else if (value === '}') {
      depth = Math.max(0, depth - 1);
    }

    if (token.type === 'punctuation') {
      if (BRACKET_TOKENS.has(value)) {
        bracketIndices.push(cursor);
      }
      continue;
    }
    if (token.type === 'string' || token.type === 'char') {
      literalTokens.push(token);
      continue;
    }
    if (token.type !== 'keyword') {
      continue;
    }
    if (value === 'let' || value === 'var' || value === 'const') {
      bindingStarts[start] = 1;
    }
    if (
      MODULE_RULE_KEYWORDS.has(value) &&
      (value === 'module' || value === 'import' || depth === 0)
    ) {
      moduleRuleKeywords.push(cursor);
    }
    if (DECLARATION_KEYWORDS.has(value)) {
      declarationKeywords.push(cursor);
    } else if (value === 'impl') {
      implKeywords.push(cursor);
    }
    if (OWNERSHIP_KEYWORDS.has(value)) {
      ownershipKeywords.push(cursor);
    }
    if (value === 'trait') {
      traitKeywords.push(cursor);
    } else if (value === 'register') {
      registerKeywords.push(cursor);
    } else if (value === 'mut') {
      mutKeywords.push(cursor);
    } else if (value === 'borrow') {
      borrowKeywords.push(cursor);
    } else if (value === 'public' || value === 'private' || value === 'protected') {
      visibilityKeywords.push(cursor);
    } else if (value === 'self') {
      selfKeywords.push(cursor);
    }
  }

  for (let cursor = 0; cursor < count; cursor += 1) {
    statementBinding[cursor] = bindingStarts[statementStart[cursor]];
  }
  for (const token of index.tokens) {
    if (token.type === 'comment') {
      commentTokens.push(token);
    }
  }

  return {
    statementStart,
    depthBefore,
    statementBinding,
    bracketIndices,
    commentTokens,
    literalTokens,
    declarationKeywords,
    traitKeywords,
    registerKeywords,
    mutKeywords,
    borrowKeywords,
    ownershipKeywords,
    visibilityKeywords,
    selfKeywords,
    implKeywords,
    moduleRuleKeywords
  };
}

function getTokenFacts(index) {
  const cached = tokenFactsCache.get(index);
  if (cached) {
    return cached;
  }
  const facts = buildTokenFacts(index);
  tokenFactsCache.set(index, facts);
  return facts;
}

function bodyReasonForKind(kind) {
  if (kind === 'enum' || kind === 'interface') {
    return kind;
  }
  if (kind === 'struct' || kind === 'class') {
    return 'field';
  }
  return 'other';
}

function collectVisibilityContext(index) {
  const cached = visibilityContextCache.get(index);
  if (cached) {
    return cached;
  }
  const facts = getTokenFacts(index);
  const tokens = index.codeTokens;
  const allowedByIndex = new Map();
  const bodySpans = [];
  const headerSpans = [];

  for (const record of index.records) {
    const declStart = index.tokenIndexByStart.get(record.declaration.startOffset);
    if (declStart === undefined) {
      continue;
    }
    const anchor = index.tokenIndexByStart.get(record.selection.startOffset);
    let declEnd;
    let declLow = declStart;
    let declHigh = tokens.length - 1;
    while (declLow <= declHigh) {
      const middle = (declLow + declHigh) >> 1;
      if (tokens[middle].start < record.declaration.endOffset) {
        declEnd = middle;
        declLow = middle + 1;
      } else {
        declHigh = middle - 1;
      }
    }
    const open = findBodyOpenIndex(index, record);
    const close = open === undefined
      ? undefined
      : (index.bracketMatches.get(open) ?? tokens.length - 1);
    const order = bodySpans.length + headerSpans.length;
    if (open !== undefined) {
      bodySpans.push({ open, close, kind: record.kind, order });
    }
    const headerEnd = open !== undefined ? open : declEnd;
    if (headerEnd !== undefined) {
      headerSpans.push({ declStart, headerEnd, kind: record.kind, order });
    }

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
        VISIBILITY_MODIFIERS.has(tokens[cursor].value) &&
        isLeadingDeclarationToken(index, declStart, cursor) &&
        !allowedByIndex.has(cursor)
      ) {
        allowedByIndex.set(cursor, record);
      }
    }
  }

  bodySpans.sort((left, right) => left.open - right.open || right.order - left.order);
  headerSpans.sort(
    (left, right) => left.declStart - right.declStart || right.order - left.order
  );

  const contexts = [];
  const bodyStack = [];
  const headerStack = [];
  let bodyCursor = 0;
  let headerCursor = 0;

  for (const cursor of facts.visibilityKeywords) {
    const token = tokens[cursor];
    const previous = tokens[cursor - 1];
    if (previous && (previous.value === '.' || previous.value === '::')) {
      continue;
    }
    const statementStart = facts.statementStart[cursor];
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

    let reason;
    if (facts.statementBinding[cursor]) {
      reason = 'binding';
    } else {
      while (
        bodyCursor < bodySpans.length &&
        bodySpans[bodyCursor].open < cursor
      ) {
        bodyStack.push(bodySpans[bodyCursor]);
        bodyCursor += 1;
      }
      while (
        bodyStack.length > 0 &&
        bodyStack[bodyStack.length - 1].close <= cursor
      ) {
        bodyStack.pop();
      }
      if (bodyStack.length > 0) {
        reason = bodyReasonForKind(bodyStack[bodyStack.length - 1].kind);
      } else {
        while (
          headerCursor < headerSpans.length &&
          headerSpans[headerCursor].declStart <= cursor
        ) {
          headerStack.push(headerSpans[headerCursor]);
          headerCursor += 1;
        }
        while (
          headerStack.length > 0 &&
          headerStack[headerStack.length - 1].headerEnd <= cursor
        ) {
          headerStack.pop();
        }
        const headerContainer = headerStack[headerStack.length - 1];
        if (headerContainer && headerContainer.kind === 'impl') {
          reason = 'impl';
        } else if (facts.depthBefore[cursor] > 0) {
          reason = 'malformed';
        } else {
          reason = 'other';
        }
      }
    }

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
  visibilityContextCache.set(index, contexts);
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
  getTokenFacts,
  collectVisibilityContext
};
