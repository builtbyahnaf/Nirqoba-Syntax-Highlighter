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

function isMemberAccess(index, cursor) {
  const previous = index.codeTokens[cursor - 1];
  return Boolean(previous && (previous.value === '.' || previous.value === '::'));
}

function skipMatchedBracketGroup(index, cursor) {
  const token = index.codeTokens[cursor];
  if (!token || (token.value !== '(' && token.value !== '[')) {
    return cursor;
  }
  const match = index.bracketMatches.get(cursor);
  return match !== undefined && match > cursor ? match : cursor;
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

function diagnoseComments(index) {
  const diagnostics = [];

  for (const token of index.tokens) {
    if (
      token.type !== 'comment' ||
      !token.value.startsWith('/*') ||
      (token.value.length >= 4 && token.value.endsWith('*/'))
    ) {
      continue;
    }
    diagnostics.push(
      makeDiagnostic('NRQ1018', rangeOfToken(token), 'Unterminated block comment.')
    );
  }

  return diagnostics;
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

    const anchor = record.kind === 'impl'
      ? findImplKeywordIndex(index, record)
      : index.tokenIndexByStart.get(record.selection.startOffset);
    if (anchor === undefined) {
      continue;
    }
    const openToken = index.codeTokens[anchor + 1];
    if (!openToken || openToken.value !== '<') {
      continue;
    }

    const list = scanAngleList(index, anchor + 1);
    if (!list.closed && list.terminated) {
      diagnostics.push(
        makeDiagnostic(
          'NRQ1006',
          rangeOfToken(openToken),
          `Unclosed generic parameter list in ${genericTargetLabel(record)}.`
        )
      );
    }
  }

  return diagnostics;
}

function scanAngleList(index, openIndex) {
  let depth = 0;
  for (let cursor = openIndex; cursor < index.codeTokens.length; cursor += 1) {
    const skipped = skipMatchedBracketGroup(index, cursor);
    if (skipped !== cursor) {
      cursor = skipped;
      continue;
    }
    const value = index.codeTokens[cursor].value;
    if (value === '<') {
      depth += 1;
    } else if (isAngleCloseRun(value)) {
      depth -= value.length;
      if (depth <= 0) {
        return { closed: true, closeIndex: cursor };
      }
    } else if (
      depth > 0 &&
      (value === '{' || value === ';' || value === '(' || value === ')' || value === '[' || value === ']')
    ) {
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

function diagnoseGenericParameters(index) {
  const diagnostics = [];

  for (const record of index.records) {
    if (!GENERIC_DECLARATION_KINDS.has(record.kind)) {
      continue;
    }
    const list = genericListForRecord(index, record);
    if (!list || !list.closed) {
      continue;
    }

    const segments = splitTopLevelSegments(index, list.openIndex + 1, list.closeIndex);
    const names = [];
    let malformed = false;

    for (const segment of segments) {
      if (segment.start === segment.end) {
        malformed = true;
        break;
      }
      const first = index.codeTokens[segment.start];
      const length = segment.end - segment.start;
      if (length === 1 && first.type === 'identifier') {
        names.push(first);
        continue;
      }
      const second = index.codeTokens[segment.start + 1];
      const third = index.codeTokens[segment.start + 2];
      if (
        first.value === 'const' &&
        length >= 4 &&
        second &&
        second.type === 'identifier' &&
        third &&
        third.value === ':'
      ) {
        names.push(second);
        continue;
      }
      malformed = true;
      break;
    }

    const openToken = index.codeTokens[list.openIndex];
    const closeToken = index.codeTokens[list.closeIndex];
    if (malformed) {
      const range = {
        start: { line: openToken.line, character: openToken.column },
        end: { line: closeToken.endLine, character: closeToken.endColumn }
      };
      diagnostics.push(
        makeDiagnostic(
          'NRQ1010',
          range,
          `Malformed generic parameter list in ${genericTargetLabel(record)}. Expected parameter names or 'const Name: Type'.`
        )
      );
      continue;
    }

    const firstByName = new Map();
    const reported = new Set();
    for (const nameToken of names) {
      const prior = firstByName.get(nameToken.value);
      if (!prior) {
        firstByName.set(nameToken.value, nameToken);
        continue;
      }
      if (reported.has(nameToken.value)) {
        continue;
      }
      reported.add(nameToken.value);
      diagnostics.push(
        makeDiagnostic(
          'NRQ1011',
          rangeOfToken(nameToken),
          `Duplicate generic parameter '${nameToken.value}' in ${genericTargetLabel(record)}.`,
          [
            related(
              `First generic parameter '${nameToken.value}' is here.`,
              rangeOfToken(prior)
            )
          ]
        )
      );
    }
  }

  return diagnostics;
}

function signatureAfterGenerics(index, record, nameIndex) {
  let cursor = nameIndex + 1;
  const next = index.codeTokens[cursor];
  if (!next) {
    return { kind: 'incomplete' };
  }
  if (next.value === '<') {
    const list = scanAngleList(index, cursor);
    if (!list.closed) {
      return { kind: 'incomplete' };
    }
    cursor = list.closeIndex + 1;
  }
  return { kind: 'scan', cursor };
}

function diagnoseFunctionSignatures(index) {
  const diagnostics = [];

  for (const record of index.records) {
    if (record.kind !== 'function' && record.kind !== 'method') {
      continue;
    }
    const nameIndex = index.tokenIndexByStart.get(record.selection.startOffset);
    if (nameIndex === undefined) {
      continue;
    }

    const after = signatureAfterGenerics(index, record, nameIndex);
    if (after.kind !== 'scan') {
      continue;
    }

    let cursor = after.cursor;
    let paramsOpen;
    let missing = false;
    while (cursor < index.codeTokens.length) {
      const token = index.codeTokens[cursor];
      if (token.value === '(') {
        paramsOpen = cursor;
        break;
      }
      if (token.value === '{' || token.value === ';' || token.value === '}') {
        missing = true;
        break;
      }
      if (cursor > after.cursor && token.type === 'keyword' && DECLARATION_STOPS.has(token.value)) {
        break;
      }
      cursor += 1;
    }

    if (missing) {
      diagnostics.push(
        makeDiagnostic(
          'NRQ1012',
          record.selection.range,
          `Function '${record.name}' is missing a parameter list.`
        )
      );
      continue;
    }
    if (paramsOpen === undefined) {
      continue;
    }
    const paramsClose = index.bracketMatches.get(paramsOpen);
    if (paramsClose === undefined) {
      continue;
    }
    if (paramsClose === paramsOpen + 1) {
      continue;
    }

    const segments = splitTopLevelSegments(index, paramsOpen + 1, paramsClose);
    const reportedCommas = new Set();
    const reportComma = (commaIndex) => {
      if (reportedCommas.has(commaIndex)) {
        return;
      }
      reportedCommas.add(commaIndex);
      diagnostics.push(
        makeDiagnostic(
          'NRQ1012',
          rangeOfToken(index.codeTokens[commaIndex]),
          `Malformed parameter list in '${record.name}': unexpected ','.`
        )
      );
    };

    const firstByName = new Map();
    const reportedNames = new Set();
    for (let segmentIndex = 0; segmentIndex < segments.length; segmentIndex += 1) {
      const segment = segments[segmentIndex];
      if (segment.start === segment.end) {
        if (segment.commaIndex !== undefined) {
          reportComma(segment.commaIndex);
        } else if (
          segmentIndex > 0 &&
          segments[segmentIndex - 1].commaIndex !== undefined
        ) {
          reportComma(segments[segmentIndex - 1].commaIndex);
        }
        continue;
      }

      let variadic = false;
      for (let scan = segment.start; scan < segment.end; scan += 1) {
        if (index.codeTokens[scan].value === '...') {
          variadic = true;
          break;
        }
      }
      if (variadic) {
        continue;
      }
      const last = index.codeTokens[segment.end - 1];
      if (last.type !== 'identifier') {
        continue;
      }
      const prior = firstByName.get(last.value);
      if (!prior) {
        firstByName.set(last.value, last);
        continue;
      }
      if (reportedNames.has(last.value)) {
        continue;
      }
      reportedNames.add(last.value);
      diagnostics.push(
        makeDiagnostic(
          'NRQ1013',
          rangeOfToken(last),
          `Duplicate parameter '${last.value}' in '${record.name}'.`,
          [
            related(
              `First parameter '${last.value}' is here.`,
              rangeOfToken(prior)
            )
          ]
        )
      );
    }
  }

  return diagnostics;
}

function diagnoseRegisterPlacement(index) {
  const diagnostics = [];
  for (let cursor = 0; cursor < index.codeTokens.length; cursor += 1) {
    const token = index.codeTokens[cursor];
    if (token.type !== 'keyword' || token.value !== 'register' || isMemberAccess(index, cursor)) {
      continue;
    }
    const next = index.codeTokens[cursor + 1];
    if (!next) {
      continue;
    }
    if (next.value === 'let' || next.value === 'var') {
      continue;
    }
    diagnostics.push(
      makeDiagnostic(
        'NRQ1014',
        rangeOfToken(token),
        '`register` must be followed by `let` or `var`.'
      )
    );
  }
  return diagnostics;
}

function diagnoseMutPlacement(index) {
  const diagnostics = [];
  for (let cursor = 0; cursor < index.codeTokens.length; cursor += 1) {
    const token = index.codeTokens[cursor];
    if (token.type !== 'keyword' || token.value !== 'mut' || isMemberAccess(index, cursor)) {
      continue;
    }
    const previous = index.codeTokens[cursor - 1];
    if (previous && previous.value === 'borrow') {
      continue;
    }
    diagnostics.push(
      makeDiagnostic(
        'NRQ1015',
        rangeOfToken(token),
        '`mut` is only valid immediately after `borrow`.'
      )
    );
  }
  return diagnostics;
}

function isArrayViewStart(index, cursor) {
  const token = index.codeTokens[cursor];
  if (!token || token.value !== 'array_view') {
    return false;
  }
  const next = index.codeTokens[cursor + 1];
  if (!next) {
    return false;
  }
  return next.value === '<';
}

function diagnoseBorrowQualifiers(index) {
  const diagnostics = [];
  for (let cursor = 0; cursor < index.codeTokens.length; cursor += 1) {
    const token = index.codeTokens[cursor];
    if (token.type !== 'keyword' || token.value !== 'borrow' || isMemberAccess(index, cursor)) {
      continue;
    }
    let nextCursor = cursor + 1;
    let candidate = index.codeTokens[nextCursor];
    if (!candidate) {
      continue;
    }
    if (candidate.value === 'mut') {
      nextCursor += 1;
      candidate = index.codeTokens[nextCursor];
      if (!candidate) {
        continue;
      }
    }

    let valid = candidate.value === 'ptr';
    if (!valid && candidate.value === 'array_view') {
      const next = index.codeTokens[nextCursor + 1];
      valid = !next || next.value === '<';
    }
    if (!valid && candidate.type === 'identifier') {
      const viewToken = index.codeTokens[nextCursor + 1];
      if (viewToken && viewToken.value === 'array_view') {
        const angle = index.codeTokens[nextCursor + 2];
        valid = !angle || angle.value === '<';
      }
    }
    if (valid) {
      continue;
    }
    diagnostics.push(
      makeDiagnostic(
        'NRQ1016',
        rangeOfToken(token),
        '`borrow` must qualify `ptr` or `array_view<T>`.'
      )
    );
  }
  return diagnostics;
}

function diagnoseOwnershipCombinations(index) {
  const diagnostics = [];
  const tokens = index.codeTokens;
  const isFamily = (token) => token && token.type === 'keyword' && OWNERSHIP_QUALIFIERS.has(token.value);

  for (let cursor = 0; cursor < tokens.length; cursor += 1) {
    const token = tokens[cursor];
    if (!isFamily(token) || isMemberAccess(index, cursor)) {
      continue;
    }
    const next = tokens[cursor + 1];
    let conflict = isFamily(next);
    if (!conflict && next && next.value === 'ptr') {
      conflict = isFamily(tokens[cursor + 2]);
    }
    if (!conflict) {
      continue;
    }
    const other = next.value === 'ptr' ? tokens[cursor + 2] : next;
    diagnostics.push(
      makeDiagnostic(
        'NRQ1017',
        rangeOfToken(other),
        `Conflicting ownership qualifiers '${token.value}' and '${other.value}'.`,
        [
          related(
            `First ownership qualifier '${token.value}' is here.`,
            rangeOfToken(token)
          )
        ]
      )
    );
    cursor += next.value === 'ptr' ? 2 : 1;
  }

  return diagnostics;
}

function diagnoseStructural(index) {
  return [
    ...diagnoseComments(index),
    ...diagnoseDelimiters(index),
    ...diagnoseLiterals(index),
    ...diagnoseDeclarations(index),
    ...diagnoseGenerics(index),
    ...diagnoseReservedTraits(index),
    ...diagnoseVisibilityModifiers(index),
    ...diagnoseGenericParameters(index),
    ...diagnoseFunctionSignatures(index),
    ...diagnoseRegisterPlacement(index),
    ...diagnoseMutPlacement(index),
    ...diagnoseBorrowQualifiers(index),
    ...diagnoseOwnershipCombinations(index)
  ];
}

module.exports = {
  diagnoseStructural,
  diagnoseComments,
  diagnoseDelimiters,
  diagnoseLiterals,
  diagnoseDeclarations,
  diagnoseGenerics,
  diagnoseReservedTraits,
  diagnoseVisibilityModifiers,
  diagnoseGenericParameters,
  diagnoseFunctionSignatures,
  diagnoseRegisterPlacement,
  diagnoseMutPlacement,
  diagnoseBorrowQualifiers,
  diagnoseOwnershipCombinations
};
