'use strict';

const VISIBILITY_MODIFIERS = new Set(['public', 'private', 'protected']);
const OWNERSHIP_QUALIFIERS = new Set(['owned', 'shared', 'managed', 'manual', 'borrow']);

function computeLineStarts(text) {
  const starts = [0];
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) === 10) {
      starts.push(index + 1);
    }
  }
  return starts;
}

function positionAtOffset(lineStarts, offset) {
  let low = 0;
  let high = lineStarts.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (lineStarts[middle] <= offset) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return { line: low, character: offset - lineStarts[low] };
}

function rangeBetween(lineStarts, start, end) {
  return {
    start: positionAtOffset(lineStarts, start),
    end: positionAtOffset(lineStarts, end)
  };
}

function offsetAtPosition(text, position) {
  const line = position && typeof position.line === 'number' ? position.line : 0;
  const character =
    position && typeof position.character === 'number' ? position.character : 0;
  let currentLine = 0;
  let offset = 0;
  while (currentLine < line && offset < text.length) {
    if (text.charCodeAt(offset) === 10) {
      currentLine += 1;
    }
    offset += 1;
  }
  return Math.min(offset + character, text.length);
}

function diagnosticCode(diagnostic) {
  if (!diagnostic) {
    return undefined;
  }
  const code = diagnostic.code;
  if (typeof code === 'string') {
    return code;
  }
  if (code && typeof code.value === 'string') {
    return code.value;
  }
  return undefined;
}

function offsetAtLineStarts(lineStarts, textLength, position) {
  const line = position && typeof position.line === 'number' ? position.line : 0;
  const character =
    position && typeof position.character === 'number' ? position.character : 0;
  if (line < 0) {
    return Math.min(Math.max(character, 0), textLength);
  }
  if (line >= lineStarts.length) {
    return textLength;
  }
  return Math.min(lineStarts[line] + Math.max(character, 0), textLength);
}

function tokenForDiagnostic(index, textLength, lineStarts, diagnostic) {
  if (!diagnostic || !diagnostic.range) {
    return undefined;
  }
  const start = offsetAtLineStarts(lineStarts, textLength, diagnostic.range.start);
  const end = offsetAtLineStarts(lineStarts, textLength, diagnostic.range.end);
  const tokenIndex = index.tokenIndexByStart.get(start);
  if (tokenIndex === undefined) {
    return undefined;
  }
  const token = index.codeTokens[tokenIndex];
  if (!token || token.start !== start || token.end !== end) {
    return undefined;
  }
  return { token, tokenIndex, start, end };
}

function deletionOffsets(text, start, end) {
  let deletionStart = start;
  let deletionEnd = end;
  const following = text[deletionEnd];
  if (following === ' ' || following === '\t') {
    deletionEnd += 1;
  } else if (
    deletionStart > 0 &&
    (text[deletionStart - 1] === ' ' || text[deletionStart - 1] === '\t')
  ) {
    deletionStart -= 1;
  }
  return { start: deletionStart, end: deletionEnd };
}

function findAngleClose(index, openIndex) {
  let depth = 0;
  for (let cursor = openIndex; cursor < index.codeTokens.length; cursor += 1) {
    const token = index.codeTokens[cursor];
    if (token.value === '(' || token.value === '[') {
      const match = index.bracketMatches.get(cursor);
      if (match !== undefined && match > cursor) {
        cursor = match;
        continue;
      }
    }
    const value = token.value;
    if (value === '<') {
      depth += 1;
    } else if (/^>+$/.test(value)) {
      depth -= value.length;
      if (depth <= 0) {
        return cursor;
      }
    } else if (depth > 0 && (value === '{' || value === ';' || value === ')' || value === ']')) {
      return undefined;
    }
  }
  return undefined;
}

function traitBodyIsSignatureOnly(index, traitIndex) {
  const name = index.codeTokens[traitIndex + 1];
  if (!name || name.type !== 'identifier') {
    return false;
  }
  let cursor = traitIndex + 2;
  if (index.codeTokens[cursor] && index.codeTokens[cursor].value === '<') {
    const close = findAngleClose(index, cursor);
    if (close === undefined) {
      return false;
    }
    cursor = close + 1;
  }
  const open = index.codeTokens[cursor];
  if (!open || open.value !== '{') {
    return false;
  }
  const closeIndex = index.bracketMatches.get(cursor);
  if (closeIndex === undefined) {
    return false;
  }
  let hasFunction = false;
  let statementHasTokens = false;
  for (let scan = cursor + 1; scan < closeIndex; scan += 1) {
    const token = index.codeTokens[scan];
    if (token.value === '{' || token.value === '}') {
      return false;
    }
    if (token.value === ';') {
      if (!statementHasTokens || !hasFunction) {
        return false;
      }
      hasFunction = false;
      statementHasTokens = false;
      continue;
    }
    statementHasTokens = true;
    if (token.type === 'keyword' && token.value === 'function') {
      hasFunction = true;
    }
  }
  return !statementHasTokens;
}

function buildQuickFixes(index, diagnostics) {
  const list = diagnostics || [];
  if (list.length === 0) {
    return [];
  }
  const text = index.text;
  const lineStarts = computeLineStarts(text);
  const fixes = [];
  const seen = new Set();

  for (const diagnostic of list) {
    const code = diagnosticCode(diagnostic);
    if (!code) {
      continue;
    }
    const entry = tokenForDiagnostic(index, text.length, lineStarts, diagnostic);
    let fix;

    if (code === 'NRQ1008' || code === 'NRQ1009' || code === 'NRQ2014') {
      if (!entry || !VISIBILITY_MODIFIERS.has(entry.token.value)) {
        continue;
      }
      const label =
        code === 'NRQ1008'
          ? 'Remove conflicting visibility modifier'
          : code === 'NRQ1009'
            ? 'Remove duplicate visibility modifier'
            : 'Remove visibility modifier';
      const removal = deletionOffsets(text, entry.start, entry.end);
      fix = {
        title: `${label} '${entry.token.value}'`,
        edits: [{ start: removal.start, end: removal.end, newText: '' }]
      };
    } else if (code === 'NRQ1017') {
      if (!entry || !OWNERSHIP_QUALIFIERS.has(entry.token.value)) {
        continue;
      }
      const removal = deletionOffsets(text, entry.start, entry.end);
      fix = {
        title: `Remove conflicting ownership qualifier '${entry.token.value}'`,
        edits: [{ start: removal.start, end: removal.end, newText: '' }]
      };
    } else if (code === 'NRQ1012') {
      if (!entry) {
        continue;
      }
      const message = diagnostic.message || '';
      if (entry.token.value === ',') {
        const removal = deletionOffsets(text, entry.start, entry.end);
        fix = {
          title: "Remove unexpected ','",
          edits: [{ start: removal.start, end: removal.end, newText: '' }]
        };
      } else if (message.includes('missing a parameter list')) {
        let insertOffset = entry.end;
        const next = index.codeTokens[entry.tokenIndex + 1];
        if (next && next.value === '<') {
          const close = findAngleClose(index, entry.tokenIndex + 1);
          if (close === undefined) {
            continue;
          }
          insertOffset = index.codeTokens[close].end;
        }
        fix = {
          title: "Add missing parameter list '()'",
          edits: [{ start: insertOffset, end: insertOffset, newText: '()' }]
        };
      } else {
        continue;
      }
    } else if (code === 'NRQ1014') {
      if (!entry || entry.token.value !== 'register' || entry.tokenIndex === 0) {
        continue;
      }
      const previous = index.codeTokens[entry.tokenIndex - 1];
      if (!previous || (previous.value !== 'let' && previous.value !== 'var')) {
        continue;
      }
      const separator = text.slice(previous.end, entry.start);
      if (!/^[ \t]+$/.test(separator)) {
        continue;
      }
      fix = {
        title: `Move 'register' before '${previous.value}'`,
        edits: [
          {
            start: previous.start,
            end: entry.end,
            newText: `register${separator}${previous.value}`
          }
        ]
      };
    } else if (code === 'NRQ1007') {
      if (
        !entry ||
        entry.token.value !== 'trait' ||
        !traitBodyIsSignatureOnly(index, entry.tokenIndex)
      ) {
        continue;
      }
      fix = {
        title: "Replace 'trait' with 'interface'",
        edits: [{ start: entry.start, end: entry.end, newText: 'interface' }]
      };
    } else {
      continue;
    }

    const key = `${code}|${diagnostic.range.start.line}|${diagnostic.range.start.character}|${fix.title}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    fixes.push({
      code,
      title: fix.title,
      diagnostic,
      edits: fix.edits.map((edit) => ({
        range: rangeBetween(lineStarts, edit.start, edit.end),
        newText: edit.newText
      }))
    });
  }

  return fixes;
}

module.exports = {
  buildQuickFixes,
  computeLineStarts,
  positionAtOffset,
  offsetAtPosition
};
