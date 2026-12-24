'use strict';

const { statementBoundsAt, tokenAtOffset } = require('./structure');

function offsetRange(text, start, end) {
  function positionAt(offset) {
    let line = 0;
    let lineStart = 0;
    for (let index = 0; index < offset && index < text.length; index += 1) {
      if (text.charCodeAt(index) === 10) {
        line += 1;
        lineStart = index + 1;
      }
    }
    return { line, character: offset - lineStart };
  }
  return { start: positionAt(start), end: positionAt(end) };
}

function tokenPositionRange(token) {
  return {
    start: { line: token.line, character: token.column },
    end: { line: token.endLine, character: token.endColumn }
  };
}

function contains(outer, inner) {
  return (
    outer.start.line < inner.start.line ||
    (outer.start.line === inner.start.line && outer.start.character <= inner.start.character)
  ) && (
    outer.end.line > inner.end.line ||
    (outer.end.line === inner.end.line && outer.end.character >= inner.end.character)
  );
}

function sameRange(left, right) {
  return (
    left.start.line === right.start.line &&
    left.start.character === right.start.character &&
    left.end.line === right.end.line &&
    left.end.character === right.end.character
  );
}

function chainForOffset(index, offset) {
  const tokens = index.codeTokens;
  const chain = [];

  function append(range) {
    if (!range) {
      return;
    }
    const current = chain[chain.length - 1];
    if (current) {
      if (!contains(range, current)) {
        return;
      }
      if (sameRange(range, current)) {
        return;
      }
    }
    chain.push(range);
  }

  const token = tokenAtOffset(index, offset);
  if (token) {
    append(tokenPositionRange(token));
  } else {
    const position = offsetRange(index.text, offset, Math.min(offset + 1, index.text.length));
    append(position);
  }

  const statement = statementBoundsAt(index, offset);
  if (statement) {
    append(statement.range);
  }

  const bracketRanges = [];
  for (let position = 0; position < tokens.length; position += 1) {
    const value = tokens[position].value;
    if (value !== '{' && value !== '(' && value !== '[') {
      continue;
    }
    const close = index.bracketMatches.get(position);
    if (close === undefined) {
      continue;
    }
    const openToken = tokens[position];
    const closeToken = tokens[close];
    if (openToken.start <= offset && offset <= closeToken.end) {
      bracketRanges.push({
        open: position,
        range: {
          start: { line: openToken.line, character: openToken.column },
          end: { line: closeToken.endLine, character: closeToken.endColumn }
        }
      });
    }
  }
  bracketRanges.sort((left, right) => right.open - left.open);

  const declarationRanges = [];
  for (const record of index.records) {
    if (record.declaration.startOffset <= offset && offset <= record.declaration.endOffset) {
      declarationRanges.push({ record, range: record.declaration.range });
    }
  }
  declarationRanges.sort((left, right) => {
    return (
      right.record.declaration.startOffset - left.record.declaration.startOffset ||
      right.record.declaration.endOffset - left.record.declaration.endOffset
    );
  });

  const enclosing = [
    ...declarationRanges.map((entry) => entry.range),
    ...bracketRanges.map((entry) => entry.range)
  ].sort((left, right) => {
    const leftSize = left.end.line - left.start.line;
    const rightSize = right.end.line - right.start.line;
    return leftSize - rightSize;
  });

  for (const range of enclosing) {
    append(range);
  }

  append(offsetRange(index.text, 0, index.text.length));
  return chain;
}

function selectionRangesAt(index, offsets) {
  const result = [];
  for (const offset of offsets) {
    const chain = chainForOffset(index, offset);
    result.push(chain[chain.length - 1] || offsetRange(index.text, 0, 0));
  }
  return result;
}

module.exports = {
  chainForOffset,
  selectionRangesAt,
  offsetRange
};
