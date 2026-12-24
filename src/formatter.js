'use strict';

const { tokenize } = require('./parser');

const DEFAULT_OPTIONS = Object.freeze({
  indentWidth: 4,
  useTabs: false
});

const CONTROL_KEYWORDS = new Set(['if', 'while', 'for', 'switch', 'return', 'sizeof', 'catch']);

function normalizeFormatOptions(options) {
  const source = options && typeof options === 'object' ? options : {};
  let indentWidth = Number.isInteger(source.indentWidth) ? source.indentWidth : DEFAULT_OPTIONS.indentWidth;
  indentWidth = Math.min(8, Math.max(1, indentWidth));
  return {
    indentWidth,
    useTabs: typeof source.useTabs === 'boolean' ? source.useTabs : DEFAULT_OPTIONS.useTabs
  };
}

function indentText(level, options) {
  if (level <= 0) {
    return '';
  }
  return options.useTabs ? '\t'.repeat(level) : ' '.repeat(level * options.indentWidth);
}

function isAngleRun(value) {
  if (!value) {
    return false;
  }
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) !== 60 && value.charCodeAt(index) !== 62) {
      return false;
    }
  }
  return true;
}

function isOperatorToken(token) {
  return token.type === 'punctuation' && /^[+\-*/%&|^!=<>~?:]+$/.test(token.value);
}

function isUnaryAt(tokens, position) {
  const token = tokens[position];
  if (!token) {
    return false;
  }
  if (!['-', '+', '*', '&', '~'].includes(token.value)) {
    return false;
  }
  const previous = tokens[position - 1];
  if (!previous) {
    return true;
  }
  if (previous.value === '(' || previous.value === '[' || previous.value === ',' || previous.value === '=') {
    return true;
  }
  if (isOperatorToken(previous) || previous.value === 'return') {
    return true;
  }
  return false;
}

function markGenericAngles(tokens, text) {
  for (let position = 0; position < tokens.length; position += 1) {
    const token = tokens[position];
    if (token.value !== '<') {
      continue;
    }
    const previous = tokens[position - 1];
    if (!previous) {
      continue;
    }
    if (previous.type !== 'identifier' && previous.value !== '>' && previous.value !== ']' && previous.value !== '::') {
      continue;
    }
    if (position > 0 && text.slice(previous.end, token.start).length > 0) {
      continue;
    }
    let depth = 1;
    let close = -1;
    for (let cursor = position + 1; cursor < tokens.length; cursor += 1) {
      const value = tokens[cursor].value;
      if (value === '<') {
        depth += 1;
      } else if (value === '>') {
        depth -= 1;
      } else if (isAngleRun(value) && value.length > 0 && value.charCodeAt(0) === 62) {
        depth -= value.length;
      } else if (value === ';' || value === '{' || value === '}' || value === '=' || value === '->') {
        break;
      }
      if (depth <= 0) {
        close = cursor;
        break;
      }
    }
    if (close === -1) {
      continue;
    }
    for (let cursor = position; cursor <= close; cursor += 1) {
      const value = tokens[cursor].value;
      if (value === '<' || value === '>' || (isAngleRun(value) && value.charCodeAt(0) === 62)) {
        tokens[cursor].generic = true;
      }
    }
  }
}

function needsSpace(context) {
  const { previous, token, beforePrevious, gap } = context;
  if (!previous) {
    return false;
  }
  if (previous.type === 'comment' || token.type === 'comment') {
    return true;
  }

  const p = previous.value;
  const n = token.value;

  if (n === ',' || n === ';' || n === ')' || n === ']' || n === '.' || n === '::') {
    return false;
  }
  if (n === '?') {
    return gap.length > 0;
  }
  if (n === '++' || n === '--') {
    return previous.type === 'identifier' || p === ')' || p === ']';
  }
  if (n === '}') {
    return p !== '{';
  }
  if (p === '(' || p === '[' || p === '.' || p === '::' || p === '@' || p === '!' || p === '~') {
    return false;
  }
  if (p === '?') {
    return gap.length > 0;
  }
  if (n === '(') {
    if (previous.type === 'identifier' || p === ')' || p === ']' || p === '>') {
      return false;
    }
    return previous.type === 'keyword' && CONTROL_KEYWORDS.has(p);
  }
  if (n === '[') {
    return !(previous.type === 'identifier' || p === ')' || p === ']');
  }
  if (n === '{') {
    return !(p === '(' || p === '[' || p === '{');
  }
  if (n === '<' || n === '>' || isAngleRun(n)) {
    return token.generic ? false : true;
  }
  if (p === '<' || p === '>' || isAngleRun(p)) {
    if (!previous.generic) {
      return true;
    }
    return p.charCodeAt(0) === 62 && (n === '<' || token.type === 'identifier' || token.type === 'keyword');
  }
  if (n === ':' ) {
    return gap.length > 0;
  }
  if (p === ':') {
    return gap.length > 0;
  }
  if (p === ',' || p === ';') {
    return true;
  }
  if (p === '++' || p === '--') {
    return false;
  }
  if (p === '-' || p === '+' || p === '*' || p === '&' || p === '~') {
    return !isUnaryAt([{ value: beforePrevious ? beforePrevious.value : '' }, previous], 1);
  }
  if (p === '}') {
    return true;
  }
  return true;
}

function buildLine(tokens, start, end, text, indent) {
  let output = indent;
  let previous;
  let beforePrevious;
  for (let position = start; position <= end; position += 1) {
    const token = tokens[position];
    if (previous) {
      const gap = text.slice(previous.end, token.start);
      if (needsSpace({ previous, token, beforePrevious, gap })) {
        output += ' ';
      }
    }
    output += token.value;
    beforePrevious = previous;
    previous = token;
  }
  return output;
}

function isTerminatedQuote(value, quote) {
  if (typeof value !== 'string' || value.length < 2 || !value.startsWith(quote) || !value.endsWith(quote)) {
    return false;
  }
  let backslashes = 0;
  for (let index = value.length - 2; index >= 1 && value[index] === '\\'; index -= 1) {
    backslashes += 1;
  }
  return backslashes % 2 === 0;
}

function isStructurallyUnsafe(tokens) {
  const stack = [];
  const pairs = { '{': '}', '(': ')', '[': ']' };
  for (const token of tokens) {
    if (token.type === 'comment') {
      if (token.value.startsWith('/*') && !token.value.endsWith('*/')) {
        return true;
      }
      continue;
    }
    if (token.type === 'string') {
      if (!isTerminatedQuote(token.value, '"')) {
        return true;
      }
      continue;
    }
    if (token.type === 'char') {
      if (!isTerminatedQuote(token.value, "'")) {
        return true;
      }
      continue;
    }
    const value = token.value;
    if (pairs[value]) {
      stack.push(pairs[value]);
    } else if (value === '}' || value === ')' || value === ']') {
      if (stack.pop() !== value) {
        return true;
      }
    }
  }
  return stack.length > 0;
}

function analyzeLines(text) {
  const tokens = tokenize(text);
  markGenericAngles(tokens, text);
  const lineCount = text.split('\n').length;
  const depthAtLine = new Array(lineCount).fill(0);
  const parenAtLine = new Array(lineCount).fill(0);
  const tokensByLine = new Map();
  const skipLines = new Set();
  const unsafe = isStructurallyUnsafe(tokens);

  let brace = 0;
  let paren = 0;
  let lastLine = 0;

  for (const token of tokens) {
    if (token.line > lastLine) {
      for (let line = lastLine + 1; line <= token.line && line < lineCount; line += 1) {
        depthAtLine[line] = brace;
        parenAtLine[line] = paren;
      }
      lastLine = token.line;
    }

    if (token.type === 'comment' || token.type === 'string' || token.type === 'char') {
      if (token.endLine > token.line) {
        for (let line = token.line; line <= token.endLine && line < lineCount; line += 1) {
          skipLines.add(line);
        }
      }
    }

    if (token.endLine === token.line) {
      const list = tokensByLine.get(token.line);
      if (list) {
        list.push(token);
      } else {
        tokensByLine.set(token.line, [token]);
      }
    }

    if (token.type === 'comment' || token.type === 'string' || token.type === 'char') {
      continue;
    }
    if (token.value === '{') {
      brace += 1;
    } else if (token.value === '}') {
      brace = Math.max(0, brace - 1);
    } else if (token.value === '(' || token.value === '[') {
      paren += 1;
    } else if (token.value === ')' || token.value === ']') {
      paren = Math.max(0, paren - 1);
    }
  }

  for (let line = lastLine + 1; line < lineCount; line += 1) {
    depthAtLine[line] = brace;
    parenAtLine[line] = paren;
  }

  return { tokens, tokensByLine, depthAtLine, parenAtLine, skipLines, lineCount, unsafe };
}

function formatLines(text, options, lineFilter) {
  const normalized = normalizeFormatOptions(options);
  const analysis = analyzeLines(text);
  const sourceLines = text.split('\n');
  const formatted = new Array(sourceLines.length);
  if (analysis.unsafe) {
    return { lines: sourceLines.slice(), sourceLines };
  }

  for (let line = 0; line < sourceLines.length; line += 1) {
    const original = sourceLines[line];
    if (lineFilter && !lineFilter(line)) {
      formatted[line] = original;
      continue;
    }
    if (analysis.skipLines.has(line)) {
      formatted[line] = original;
      continue;
    }
    const tokens = analysis.tokensByLine.get(line);
    if (!tokens || tokens.length === 0) {
      formatted[line] = original.replace(/\s+$/, '');
      continue;
    }
    const first = tokens[0];
    const closer = first.value === '}' || first.value === ')' || first.value === ']';
    let level = Math.max(0, analysis.depthAtLine[line] - (closer ? 1 : 0));
    if (analysis.parenAtLine[line] > 0 && !closer) {
      level += 1;
    }
    const indent = indentText(level, normalized);
    formatted[line] = buildLine(tokens, 0, tokens.length - 1, text, indent);
  }

  return { lines: formatted, sourceLines };
}

function normalizeWithEol(text, run) {
  if (!text.includes('\r\n')) {
    return run(text);
  }
  const normalized = text.replace(/\r\n/g, '\n');
  return run(normalized).replace(/\n/g, '\r\n');
}

function formatDocument(text, options) {
  return normalizeWithEol(text, (normalized) => {
    const { lines } = formatLines(normalized, options);
    return lines.join('\n');
  });
}

function formatRange(text, range, options) {
  return normalizeWithEol(text, (normalized) => {
    const startLine = range && range.start ? range.start.line : 0;
    let endLine = range && range.end ? range.end.line : normalized.split('\n').length - 1;
    if (range && range.end && range.end.character === 0 && endLine > startLine) {
      endLine -= 1;
    }
    const { lines, sourceLines } = formatLines(
      normalized,
      options,
      (line) => line >= startLine && line <= endLine
    );
    for (let line = 0; line < sourceLines.length; line += 1) {
      if (lines[line] === undefined) {
        lines[line] = sourceLines[line];
      }
    }
    return lines.join('\n');
  });
}

function formatOnType(text, position, character, options) {
  const line = position && typeof position.line === 'number' ? position.line : 0;
  if (character !== '}' && character !== '\n' && character !== ';') {
    return [];
  }
  if (character === ';') {
    return [];
  }
  const { lines, sourceLines } = formatLines(text, options, (candidate) => candidate === line);
  const current = sourceLines[line];
  const next = lines[line];
  if (next === undefined || next === current) {
    return [];
  }
  return [
    {
      range: {
        start: { line, character: 0 },
        end: { line, character: current.length }
      },
      newText: next
    }
  ];
}

module.exports = {
  DEFAULT_OPTIONS,
  normalizeFormatOptions,
  formatDocument,
  formatRange,
  formatOnType,
  indentText
};
