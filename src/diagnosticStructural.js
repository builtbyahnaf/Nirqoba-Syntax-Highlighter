'use strict';

const {
  DECLARATION_KEYWORDS,
  OPENER_FOR,
  CLOSER_FOR,
  rangeOfToken,
  makeDiagnostic,
  related,
  isAngleCloseRun,
  collectVisibilityContext
} = require('./diagnosticShared');

const GENERIC_DECLARATION_KINDS = new Set([
  'function', 'method', 'struct', 'class', 'interface', 'enum', 'type', 'impl'
]);
const DECLARATION_STOPS = new Set([
  'module', 'import', 'function', 'struct', 'class', 'interface', 'enum', 'impl',
  'type', 'let', 'var', 'const'
]);
const OWNERSHIP_QUALIFIERS = new Set(['owned', 'shared', 'managed', 'manual', 'borrow']);

function findStackMatch(stack, closer) {
  const opener = OPENER_FOR[closer];
  for (let index = stack.length - 1; index >= 0; index -= 1) {
    if (stack[index].value === opener) {
      return index;
    }
  }
  return -1;
}

function tokenIndex(index, token) {
  return index.tokenIndexByStart.get(token.start);
}

function hasMalformedDeclarationBefore(index, openToken) {
  const position = tokenIndex(index, openToken);
  if (position === undefined) {
    return false;
  }

  for (let cursor = position - 1; cursor >= 0; cursor -= 1) {
    const value = index.codeTokens[cursor].value;
    if (value === ';' || value === '{' || value === '}') {
      return false;
    }
    if (DECLARATION_KEYWORDS.has(value)) {
      const next = index.codeTokens[cursor + 1];
      return !next || next.type !== 'identifier';
    }
  }
  return false;
}

function hasUnclosedGenericBefore(index, openToken) {
  const position = tokenIndex(index, openToken);
  if (position === undefined) {
    return false;
  }

  let depth = 0;
  let unmatchedOpen = false;
  for (let cursor = position - 1; cursor >= 0; cursor -= 1) {
    const value = index.codeTokens[cursor].value;
    if (value === ';' || value === '{' || value === '}') {
      return false;
    }
    if (DECLARATION_KEYWORDS.has(value) || value === 'impl') {
      return unmatchedOpen;
    }
    if (isAngleCloseRun(value)) {
      depth += value.length;
    } else if (value === '<') {
      if (depth === 0) {
        unmatchedOpen = true;
      } else {
        depth -= 1;
      }
    }
  }
  return false;
}

function diagnoseDelimiters(index) {
  const diagnostics = [];
  const stack = [];
  const recoveredClosers = new Map();
  let mismatchReported = false;

  for (const token of index.codeTokens) {
    if (token.type !== 'punctuation') {
      continue;
    }

    if (CLOSER_FOR[token.value]) {
      stack.push(token);
      continue;
    }

    if (!OPENER_FOR[token.value]) {
      continue;
    }

    if (stack.length === 0) {
      const recovered = recoveredClosers.get(token.value) || 0;
      if (recovered > 0) {
        recoveredClosers.set(token.value, recovered - 1);
        continue;
      }
      diagnostics.push(
        makeDiagnostic(
          'NRQ1002',
          rangeOfToken(token),
          `Unexpected closing '${token.value}' without a matching opener.`
        )
      );
      continue;
    }

    const top = stack[stack.length - 1];
    if (CLOSER_FOR[top.value] === token.value) {
      stack.pop();
      continue;
    }

    const message = `Closing '${token.value}' does not match the innermost '${top.value}'.`;
    const relatedInformation = [
      related(`This '${top.value}' is still open.`, rangeOfToken(top))
    ];
    mismatchReported = true;
    diagnostics.push(makeDiagnostic('NRQ1003', rangeOfToken(token), message, relatedInformation));

    const match = findStackMatch(stack, token.value);
    if (match === -1) {
      stack.pop();
      continue;
    }

    for (let cursor = stack.length - 1; cursor > match; cursor -= 1) {
      const closer = CLOSER_FOR[stack[cursor].value];
      recoveredClosers.set(closer, (recoveredClosers.get(closer) || 0) + 1);
    }
    stack.length = match;
  }

  if (stack.length > 0 && !mismatchReported) {
    const deepest = stack[stack.length - 1];
    if (
      !hasMalformedDeclarationBefore(index, deepest) &&
      !hasUnclosedGenericBefore(index, deepest)
    ) {
      const relatedInformation = stack.slice(0, -1).map((entry) =>
        related(`This '${entry.value}' is also unclosed.`, rangeOfToken(entry))
      );
      diagnostics.push(
        makeDiagnostic(
          'NRQ1001',
          rangeOfToken(deepest),
          `Unclosed '${deepest.value}'.`,
          relatedInformation
        )
      );
    }
  }

  return diagnostics;
}

function isTerminatedLiteral(value, quote) {
  if (value.length < 2) {
    return false;
  }
  let backslashes = 0;
  for (let index = value.length - 2; index >= 1; index -= 1) {
    if (value[index] === '\\') {
      backslashes += 1;
    } else {
      break;
    }
  }
  return value[value.length - 1] === quote && backslashes % 2 === 0;
}

function diagnoseLiterals(index) {
  const diagnostics = [];

  for (const token of index.tokens) {
    if (token.type !== 'string' && token.type !== 'char') {
      continue;
    }
    const quote = token.value[0];
    if (isTerminatedLiteral(token.value, quote)) {
      continue;
    }
    const kind = token.type === 'string' ? 'string' : 'character';
    diagnostics.push(
      makeDiagnostic(
        'NRQ1004',
        rangeOfToken(token),
        `Unterminated ${kind} literal.`
      )
    );
  }

  return diagnostics;
}

function diagnoseDeclarations(index) {
  const diagnostics = [];

  for (let cursor = 0; cursor < index.codeTokens.length; cursor += 1) {
    const token = index.codeTokens[cursor];
    if (token.type !== 'keyword' || !DECLARATION_KEYWORDS.has(token.value)) {
      continue;
    }

    const previous = index.codeTokens[cursor - 1];
    if (previous && (previous.value === '@' || previous.value === '.' || previous.value === '::')) {
      continue;
    }

    const next = index.codeTokens[cursor + 1];
    if (!next) {
      continue;
    }
    if (next.type === 'identifier') {
      continue;
    }

    diagnostics.push(
      makeDiagnostic(
        'NRQ1005',
        rangeOfToken(token),
        `Expected a declaration name after '${token.value}'.`
      )
    );
  }

  return diagnostics;
}

function diagnoseGenerics(index) {
  const diagnostics = [];

  for (const record of index.records) {
    if (!GENERIC_DECLARATION_KINDS.has(record.kind)) {
      continue;
    }

    const nameIndex = record.kind === 'impl'
      ? index.tokenIndexByStart.get(record.declaration.startOffset)
      : index.tokenIndexByStart.get(record.selection.startOffset);
    if (nameIndex === undefined) {
      continue;
    }
    if (!index.codeTokens[nameIndex + 1] || index.codeTokens[nameIndex + 1].value !== '<') {
      continue;
    }

    const openToken = index.codeTokens[nameIndex + 1];
    let depth = 0;
    let closed = false;
    let terminated = false;

    for (let cursor = nameIndex + 1; cursor < index.codeTokens.length; cursor += 1) {
      const value = index.codeTokens[cursor].value;
      if (value === '<') {
        depth += 1;
      } else if (isAngleCloseRun(value)) {
        depth -= value.length;
        if (depth <= 0) {
          closed = true;
          break;
        }
      } else if (depth > 0 && (value === '{' || value === ';' || value === '(' || value === ')')) {
        terminated = true;
        break;
      }
    }

    if (!closed && terminated) {
      const target = record.kind === 'impl' ? 'impl declaration' : `'${record.name}'`;
      diagnostics.push(
        makeDiagnostic(
          'NRQ1006',
          rangeOfToken(openToken),
          `Unclosed generic parameter list in ${target}.`
        )
      );
    }
  }

  return diagnostics;
}

function scanAngleList(index, openIndex) {
  let depth = 0;
  for (let cursor = openIndex; cursor < index.codeTokens.length; cursor += 1) {
    const value = index.codeTokens[cursor].value;
    if (value === '<') {
      depth += 1;
    } else if (isAngleCloseRun(value)) {
      depth -= value.length;
      if (depth <= 0) {
        return { closed: true, closeIndex: cursor };
      }
    } else if (depth > 0 && (value === '{' || value === ';' || value === '(' || value === ')')) {
      return { closed: false, terminated: true };
    }
  }
  return { closed: false, terminated: false };
}

function findImplKeywordIndex(index, record) {
  const start = index.tokenIndexByStart.get(record.declaration.startOffset);
  if (start === undefined) {
    return undefined;
  }
  for (let cursor = start; cursor < index.codeTokens.length; cursor += 1) {
    const token = index.codeTokens[cursor];
    if (token.start >= record.selection.startOffset) {
      break;
    }
    if (token.value === 'impl') {
      return cursor;
    }
  }
  return undefined;
}

function genericListForRecord(index, record) {
  const anchor = record.kind === 'impl'
    ? findImplKeywordIndex(index, record)
    : index.tokenIndexByStart.get(record.selection.startOffset);
  if (anchor === undefined) {
    return undefined;
  }
  const openIndex = anchor + 1;
  const openToken = index.codeTokens[openIndex];
  if (!openToken || openToken.value !== '<') {
    return undefined;
  }
  return { openIndex, ...scanAngleList(index, openIndex) };
}

function splitTopLevelSegments(index, start, endExclusive) {
  const segments = [];
  let segmentStart = start;
  let angleDepth = 0;
  let cursor = start;

  while (cursor < endExclusive) {
    const token = index.codeTokens[cursor];
    if (token.value === '(' || token.value === '[' || token.value === '{') {
      const match = index.bracketMatches.get(cursor);
      if (match !== undefined && match < endExclusive) {
        cursor = match + 1;
        continue;
      }
    }
    if (token.value === '<') {
      angleDepth += 1;
    } else if (isAngleCloseRun(token.value)) {
      angleDepth = Math.max(0, angleDepth - token.value.length);
    }
    if (token.value === ',' && angleDepth === 0) {
      segments.push({ start: segmentStart, end: cursor, commaIndex: cursor });
      segmentStart = cursor + 1;
    }
    cursor += 1;
  }
  segments.push({ start: segmentStart, end: endExclusive, commaIndex: undefined });
  return segments;
}

function genericTargetLabel(record) {
  return record.kind === 'impl' ? 'impl declaration' : `'${record.name}'`;
}

function diagnoseReservedTraits(index) {
  const diagnostics = [];
  for (let cursor = 0; cursor < index.codeTokens.length; cursor += 1) {
    const token = index.codeTokens[cursor];
    if (token.type !== 'keyword' || token.value !== 'trait') {
      continue;
    }
    const previous = index.codeTokens[cursor - 1];
    if (previous && (previous.value === '.' || previous.value === '::')) {
      continue;
    }
    diagnostics.push(
      makeDiagnostic(
        'NRQ1007',
        rangeOfToken(token),
        "`trait` is reserved; use an `interface` declaration with `impl` instead."
      )
    );
  }
  return diagnostics;
}

function diagnoseVisibilityModifiers(index) {
  const diagnostics = [];
  const groups = new Map();

  for (const context of collectVisibilityContext(index)) {
    if (!context.allowed) {
      continue;
    }
    const key = context.record ? context.record.id : `statement:${context.statementStart}`;
    const group = groups.get(key);
    if (group) {
      group.push(context);
    } else {
      groups.set(key, [context]);
    }
  }

  for (const group of groups.values()) {
    if (group.length < 2) {
      continue;
    }
    const first = group[0];
    const conflicting = group.find((entry) => entry.token.value !== first.token.value);
    if (conflicting) {
      diagnostics.push(
        makeDiagnostic(
          'NRQ1008',
          rangeOfToken(conflicting.token),
          `Conflicting visibility modifiers '${first.token.value}' and '${conflicting.token.value}'.`,
          [
            related(
              `First visibility modifier '${first.token.value}' is here.`,
              rangeOfToken(first.token)
            )
          ]
        )
      );
      continue;
    }
    const duplicate = group[1];
    diagnostics.push(
      makeDiagnostic(
        'NRQ1009',
        rangeOfToken(duplicate.token),
        `Duplicate visibility modifier '${duplicate.token.value}'.`,
        [
          related(
            `First visibility modifier '${first.token.value}' is here.`,
            rangeOfToken(first.token)
          )
        ]
      )
    );
  }

  return diagnostics;
}

function diagnoseStructural(index) {
  return [
    ...diagnoseDelimiters(index),
    ...diagnoseLiterals(index),
    ...diagnoseDeclarations(index),
    ...diagnoseGenerics(index),
    ...diagnoseReservedTraits(index),
    ...diagnoseVisibilityModifiers(index)
  ];
}

module.exports = {
  diagnoseStructural,
  diagnoseDelimiters,
  diagnoseLiterals,
  diagnoseDeclarations,
  diagnoseGenerics,
  diagnoseReservedTraits,
  diagnoseVisibilityModifiers
};
