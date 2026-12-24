'use strict';

const { KEYWORDS } = require('./languageData');

const MULTI_CHAR_OPERATORS = [
  '<<=', '>>=', '...', '->', '=>', '::', '==', '!=', '<=', '>=', '&&', '||',
  '+=', '-=', '*=', '/=', '%=', '|=', '&=', '^=', '<<', '>>', '++', '--', '**'
];

const SINGLE_CHAR_PUNCTUATION = new Set('{}[](),;:.@?+-*/%&|^~!=<>#');
const MULTI_CHAR_BY_FIRST = new Map();
for (const candidate of MULTI_CHAR_OPERATORS) {
  const first = candidate[0];
  const list = MULTI_CHAR_BY_FIRST.get(first);
  if (list) {
    list.push(candidate);
  } else {
    MULTI_CHAR_BY_FIRST.set(first, [candidate]);
  }
}

const TYPE_DECLARATIONS = new Set(['struct', 'class', 'interface', 'enum', 'type']);
const CONTAINER_KINDS = new Set(['struct', 'class', 'interface', 'enum', 'impl']);
const MEMBER_CONTAINER_KINDS = new Set(['struct', 'class', 'enum']);
const STATEMENT_BOUNDARIES = new Set([';', '{', '}', ':']);
const TERMINATOR_STOPS = new Set([
  'module', 'import', 'function', 'struct', 'class', 'interface', 'enum', 'impl', 'type'
]);

function isDigit(code) {
  return code >= 48 && code <= 57;
}

function isIdentifierStart(code) {
  return code === 95 || (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isIdentifierPart(code) {
  return isIdentifierStart(code) || isDigit(code);
}

function tokenize(text) {
  const tokens = [];
  const length = text.length;
  let index = 0;
  let line = 0;
  let lineStart = 0;

  function push(type, start, startLine, startColumn, value) {
    tokens.push({
      type,
      value: value === undefined ? text.slice(start, index) : value,
      start,
      end: index,
      line: startLine,
      column: startColumn,
      endLine: line,
      endColumn: index - lineStart
    });
  }

  while (index < length) {
    let code = text.charCodeAt(index);

    if (code === 32 || code === 9 || code === 13 || code === 10) {
      while (index < length) {
        code = text.charCodeAt(index);
        if (code === 10) {
          line += 1;
          index += 1;
          lineStart = index;
        } else if (code === 32 || code === 9 || code === 13) {
          index += 1;
        } else {
          break;
        }
      }
      continue;
    }

    const start = index;
    const startLine = line;
    const startColumn = index - lineStart;
    const nextCode = text.charCodeAt(index + 1);

    if (code === 47 && nextCode === 47) {
      const newline = text.indexOf('\n', index + 2);
      index = newline === -1 ? length : newline;
      push('comment', start, startLine, startColumn);
      continue;
    }

    if (code === 47 && nextCode === 42) {
      const close = text.indexOf('*/', index + 2);
      const end = close === -1 ? length : close + 2;
      let newline = text.indexOf('\n', index);
      while (newline !== -1 && newline < end) {
        line += 1;
        lineStart = newline + 1;
        newline = text.indexOf('\n', newline + 1);
      }
      index = end;
      push('comment', start, startLine, startColumn);
      continue;
    }

    if (code === 34 || code === 39) {
      const quote = code;
      index += 1;

      while (index < length) {
        const current = text.charCodeAt(index);

        if (current === 92) {
          if (index + 1 < length && text.charCodeAt(index + 1) === 10) {
            line += 1;
            index += 2;
            lineStart = index;
          } else if (
            index + 1 < length &&
            text.charCodeAt(index + 1) === 13 &&
            index + 2 < length &&
            text.charCodeAt(index + 2) === 10
          ) {
            line += 1;
            index += 3;
            lineStart = index;
          } else {
            index = Math.min(index + 2, length);
          }
        } else if (current === quote) {
          index += 1;
          break;
        } else if (current === 10) {
          break;
        } else {
          index += 1;
        }
      }

      push(quote === 34 ? 'string' : 'char', start, startLine, startColumn);
      continue;
    }

    if (isIdentifierStart(code)) {
      index += 1;
      while (index < length && isIdentifierPart(text.charCodeAt(index))) {
        index += 1;
      }
      const value = text.slice(start, index);
      push(
        KEYWORDS.has(value) ? 'keyword' : 'identifier',
        start,
        startLine,
        startColumn,
        value
      );
      continue;
    }

    if (isDigit(code)) {
      index += 1;
      while (index < length) {
        const current = text.charCodeAt(index);
        if (isIdentifierPart(current) || current === 46) {
          index += 1;
        } else if (
          (text.charCodeAt(index - 1) === 101 || text.charCodeAt(index - 1) === 69) &&
          (current === 43 || current === 45)
        ) {
          index += 1;
        } else {
          break;
        }
      }
      push('number', start, startLine, startColumn);
      continue;
    }

    const character = text[index];
    const candidates = MULTI_CHAR_BY_FIRST.get(character);
    let operator = null;
    if (candidates) {
      for (const candidate of candidates) {
        if (text.startsWith(candidate, index)) {
          operator = candidate;
          break;
        }
      }
    }

    if (operator) {
      index += operator.length;
      push('punctuation', start, startLine, startColumn);
      continue;
    }

    index += 1;
    push('punctuation', start, startLine, startColumn);
  }

  return tokens;
}

function matchBrackets(tokens) {
  const matches = new Map();
  const stack = [];
  const openers = {
    '{': '}',
    '(': ')',
    '[': ']'
  };
  const closers = {
    '}': '{',
    ')': '(',
    ']': '['
  };
  const recoveredClosers = new Map();

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.type !== 'punctuation') {
      continue;
    }
    if (openers[token.value]) {
      stack.push(index);
      continue;
    }
    const opener = closers[token.value];
    if (!opener) {
      continue;
    }
    const recovered = recoveredClosers.get(token.value) || 0;
    if (recovered > 0) {
      recoveredClosers.set(token.value, recovered - 1);
      continue;
    }
    if (stack.length === 0) {
      continue;
    }
    const top = stack[stack.length - 1];
    if (tokens[top].value === opener) {
      stack.pop();
      matches.set(top, index);
      matches.set(index, top);
      continue;
    }
    let match = -1;
    for (let cursor = stack.length - 1; cursor >= 0; cursor -= 1) {
      if (tokens[stack[cursor]].value === opener) {
        match = cursor;
        break;
      }
    }
    if (match === -1) {
      continue;
    }
    for (let cursor = stack.length - 1; cursor > match; cursor -= 1) {
      const closer = openers[tokens[stack[cursor]].value];
      recoveredClosers.set(closer, (recoveredClosers.get(closer) || 0) + 1);
    }
    const openIndex = stack[match];
    matches.set(openIndex, index);
    matches.set(index, openIndex);
    stack.length = match;
  }

  return matches;
}

function statementStart(tokens, index) {
  let cursor = index - 1;
  while (cursor >= 0 && !STATEMENT_BOUNDARIES.has(tokens[cursor].value)) {
    cursor -= 1;
  }
  return cursor + 1;
}

function findGenericEnd(tokens, start) {
  let depth = 0;

  for (let index = start; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.type !== 'punctuation') {
      continue;
    }
    for (const character of token.value) {
      if (character === '<') {
        depth += 1;
      } else if (character === '>') {
        depth -= 1;
        if (depth === 0) {
          return index;
        }
      }
    }
  }

  return -1;
}

function findTerminator(tokens, matches, from) {
  for (let index = from; index < tokens.length; index += 1) {
    const value = tokens[index].value;

    if (
      index > from &&
      tokens[index].type === 'keyword' &&
      TERMINATOR_STOPS.has(value)
    ) {
      return { open: -1, close: -1, end: Math.max(from - 1, index - 1) };
    }

    if (value === '{') {
      const close = matches.get(index);
      return {
        open: index,
        close: close === undefined ? tokens.length - 1 : close,
        end: close === undefined ? tokens.length - 1 : close
      };
    }

    if (value === ';') {
      return { open: -1, close: -1, end: index };
    }

    if (value === '}') {
      return { open: -1, close: -1, end: Math.max(from - 1, index - 1) };
    }
  }

  return { open: -1, close: -1, end: tokens.length - 1 };
}

function renderTokens(tokens) {
  return tokens
    .map((token) => token.value)
    .join(' ')
    .replace(/\s+/g, ' ')
    .replace(/\s*([<>,.\[\]()])\s*/g, '$1')
    .trim();
}

function makeSymbol(name, kind, startToken, endToken, selectionStart, selectionEnd) {
  return {
    name,
    kind,
    detail: kind,
    startOffset: startToken.start,
    endOffset: endToken.end,
    selectionOffset: selectionStart.start,
    selectionEndOffset: selectionEnd.end,
    start: { line: startToken.line, character: startToken.column },
    end: { line: endToken.endLine, character: endToken.endColumn },
    selection: {
      start: { line: selectionStart.line, character: selectionStart.column },
      end: { line: selectionEnd.endLine, character: selectionEnd.endColumn }
    },
    startLine: startToken.line,
    endLine: endToken.endLine,
    selectionLine: selectionStart.line,
    selectionCharacter: selectionStart.column,
    children: []
  };
}

function parseModule(tokens, index, start) {
  const nameToken = tokens[index + 1];
  if (!nameToken || nameToken.type !== 'identifier') {
    return undefined;
  }

  let end = index + 1;
  let cursor = index + 2;
  while (cursor < tokens.length && tokens[cursor].value !== ';' && tokens[cursor].value !== '}') {
    cursor += 1;
  }
  if (cursor < tokens.length && tokens[cursor].value === ';') {
    end = cursor;
  } else {
    end = Math.max(index + 1, cursor - 1);
  }

  return makeSymbol(nameToken.value, 'module', tokens[start], tokens[end], nameToken, nameToken);
}

function parseTypeDeclaration(tokens, matches, index, start, keyword, boundaries) {
  const nameToken = tokens[index + 1];
  if (!nameToken || nameToken.type !== 'identifier') {
    return undefined;
  }

  if (keyword === 'type') {
    let end = nameToken;
    let cursor = index + 2;
    while (cursor < tokens.length && tokens[cursor].value !== ';' && tokens[cursor].value !== '}') {
      end = tokens[cursor];
      cursor += 1;
    }
    if (cursor < tokens.length && tokens[cursor].value === ';') {
      end = tokens[cursor];
    }
    const symbol = makeSymbol(nameToken.value, 'type', tokens[start], end, nameToken, nameToken);
    return symbol;
  }

  const terminator = findTerminator(tokens, matches, index + 2);
  const symbol = makeSymbol(
    nameToken.value,
    keyword,
    tokens[start],
    tokens[Math.max(index + 1, terminator.end)],
    nameToken,
    nameToken
  );
  if (keyword !== 'interface') {
    boundaries.set(symbol, { open: terminator.open, close: terminator.close });
  }
  return symbol;
}

function parseImpl(tokens, matches, index, start) {
  let cursor = index + 1;

  if (tokens[cursor] && tokens[cursor].value === '<') {
    const genericEnd = findGenericEnd(tokens, cursor);
    if (genericEnd !== -1) {
      cursor = genericEnd + 1;
    }
  }

  let forIndex = -1;
  for (let scan = cursor; scan < tokens.length; scan += 1) {
    const value = tokens[scan].value;
    if (value === 'for') {
      forIndex = scan;
      break;
    }
    if (value === '{' || value === ';' || value === '}') {
      break;
    }
  }

  if (forIndex === -1 || forIndex <= cursor) {
    return undefined;
  }

  const terminator = findTerminator(tokens, matches, forIndex + 1);
  let targetEndIndex = terminator.open === -1 ? terminator.end : terminator.open - 1;
  if (terminator.open === -1 && tokens[targetEndIndex] && tokens[targetEndIndex].value === ';') {
    targetEndIndex -= 1;
  }

  if (targetEndIndex <= forIndex) {
    return undefined;
  }

  const interfaceTokens = tokens.slice(cursor, forIndex);
  const targetTokens = tokens.slice(forIndex + 1, targetEndIndex + 1);
  if (interfaceTokens.length === 0 || targetTokens.length === 0) {
    return undefined;
  }

  const name = `${renderTokens(interfaceTokens)} for ${renderTokens(targetTokens)}`;
  const endToken = tokens[Math.max(forIndex + 1, terminator.end)];
  return makeSymbol(
    name,
    'impl',
    tokens[start],
    endToken,
    interfaceTokens[0],
    targetTokens[targetTokens.length - 1]
  );
}

function parseFunction(tokens, matches, index, start) {
  const nameToken = tokens[index + 1];
  if (!nameToken || nameToken.type !== 'identifier') {
    return undefined;
  }

  let paramsOpen = -1;
  for (let scan = index + 2; scan < tokens.length; scan += 1) {
    const value = tokens[scan].value;
    if (value === '(') {
      paramsOpen = scan;
      break;
    }
    if (value === '{' || value === ';' || value === '}') {
      break;
    }
  }

  let searchFrom = index + 2;
  if (paramsOpen !== -1) {
    const paramsClose = matches.get(paramsOpen);
    searchFrom = paramsClose === undefined ? tokens.length : paramsClose + 1;
  }

  const terminator = findTerminator(tokens, matches, searchFrom);
  return makeSymbol(
    nameToken.value,
    'function',
    tokens[start],
    tokens[Math.max(index + 1, terminator.end)],
    nameToken,
    nameToken
  );
}

function parseDeclarations(tokens, matches, boundaries) {
  const declarations = [];

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.type !== 'keyword') {
      continue;
    }

    const start = statementStart(tokens, index);
    let symbol;

    if (token.value === 'module') {
      symbol = parseModule(tokens, index, start);
    } else if (TYPE_DECLARATIONS.has(token.value)) {
      symbol = parseTypeDeclaration(tokens, matches, index, start, token.value, boundaries);
    } else if (token.value === 'impl') {
      symbol = parseImpl(tokens, matches, index, start);
    } else if (token.value === 'function') {
      symbol = parseFunction(tokens, matches, index, start);
    }

    if (symbol) {
      declarations.push(symbol);
    }
  }

  return declarations;
}

function contains(parent, child) {
  return (
    parent.startOffset <= child.startOffset &&
    parent.endOffset >= child.endOffset &&
    (parent.startOffset < child.startOffset || parent.endOffset > child.endOffset)
  );
}

function buildHierarchy(declarations) {
  const sorted = declarations
    .slice()
    .sort((left, right) => left.startOffset - right.startOffset || right.endOffset - left.endOffset);

  const roots = [];
  const stack = [];

  for (const symbol of sorted) {
    while (stack.length && !contains(stack[stack.length - 1], symbol)) {
      stack.pop();
    }

    const parent = stack[stack.length - 1];
    if (parent && contains(parent, symbol)) {
      if (
        symbol.kind === 'function' &&
        ['class', 'struct', 'interface', 'impl'].includes(parent.kind)
      ) {
        symbol.kind = 'method';
        symbol.detail = 'method';
      }
      parent.children.push(symbol);
    } else {
      roots.push(symbol);
    }

    stack.push(symbol);
  }

  return roots;
}

function addFieldMember(container, statement, semicolon) {
  if (statement.length < 2) {
    return;
  }

  const last = statement[statement.length - 1];
  if (last.type !== 'identifier') {
    return;
  }

  const values = statement.map((token) => token.value);
  if (values.includes('function') || values.includes('=')) {
    return;
  }
  if (values.includes('(') && !values.includes('fn')) {
    return;
  }

  container.children.push(
    makeSymbol(last.value, 'field', statement[0], semicolon, last, last)
  );
}

function addStructMembers(container, tokens, matches, open, close) {
  let depth = 0;
  let statementStartIndex = open + 1;

  for (let index = open + 1; index <= close; index += 1) {
    const token = tokens[index];

    if (token.value === '{') {
      if (depth === 0) {
        const matchedClose = matches.get(index);
        if (matchedClose !== undefined && matchedClose > index && matchedClose <= close) {
          index = matchedClose;
          statementStartIndex = matchedClose + 1;
          continue;
        }
      }
      depth += 1;
      continue;
    }

    if (token.value === '}' && depth > 0) {
      depth -= 1;
      if (depth === 0) {
        statementStartIndex = index + 1;
      }
      continue;
    }

    if (depth !== 0) {
      continue;
    }

    if (token.value === ';') {
      addFieldMember(
        container,
        tokens.slice(statementStartIndex, index),
        token
      );
      statementStartIndex = index + 1;
    }
  }
}

function addEnumMembers(container, tokens, matches, open, close) {
  let index = open + 1;

  while (index <= close) {
    const token = tokens[index];

    if (token.value === '}' || token.value === ';') {
      index += 1;
      continue;
    }

    if (token.type === 'identifier' && /^[A-Z]/.test(token.value)) {
      let endToken = token;
      let next = index + 1;

      if (tokens[next] && tokens[next].value === '(') {
        const payloadClose = matches.get(next);
        if (payloadClose === undefined) {
          break;
        }
        endToken = tokens[payloadClose];
        next = payloadClose + 1;
      }

      container.children.push(makeSymbol(token.value, 'variant', token, endToken, token, token));
      index = next;
      continue;
    }

    index += 1;
  }
}

function sortSymbols(symbols) {
  const stack = [symbols];
  while (stack.length > 0) {
    const list = stack.pop();
    list.sort(
      (left, right) => left.startOffset - right.startOffset || left.selection.start.character - right.selection.start.character
    );
    for (const symbol of list) {
      if (symbol.children.length > 0) {
        stack.push(symbol.children);
      }
    }
  }
  return symbols;
}

function parseTokens(allTokens) {
  const tokens = allTokens.filter((token) => token.type !== 'comment');
  const matches = matchBrackets(tokens);
  const boundaries = new Map();

  const declarations = parseDeclarations(tokens, matches, boundaries);
  const roots = buildHierarchy(declarations);

  const containers = [];
  const stack = [];
  for (let index = roots.length - 1; index >= 0; index -= 1) {
    stack.push(roots[index]);
  }
  while (stack.length > 0) {
    const symbol = stack.pop();
    if (CONTAINER_KINDS.has(symbol.kind)) {
      containers.push(symbol);
    }
    for (let index = symbol.children.length - 1; index >= 0; index -= 1) {
      stack.push(symbol.children[index]);
    }
  }

  for (const container of containers) {
    if (!MEMBER_CONTAINER_KINDS.has(container.kind)) {
      continue;
    }
    const boundary = boundaries.get(container);
    if (!boundary || boundary.open === -1) {
      continue;
    }

    if (container.kind === 'enum') {
      addEnumMembers(container, tokens, matches, boundary.open, boundary.close);
    } else {
      addStructMembers(container, tokens, matches, boundary.open, boundary.close);
    }
  }

  sortSymbols(roots);
  return { tokens: allTokens, codeTokens: tokens, symbols: roots, bracketMatches: matches };
}

function parseDocument(text) {
  return parseTokens(tokenize(text));
}

function parseSymbols(text) {
  return parseDocument(text).symbols;
}

function maskSource(text) {
  const characters = text.split('');
  for (const token of tokenize(text)) {
    if (token.type !== 'comment' && token.type !== 'string' && token.type !== 'char') {
      continue;
    }
    for (let index = token.start; index < token.end; index += 1) {
      if (characters[index] !== '\n') {
        characters[index] = ' ';
      }
    }
  }
  return characters.join('');
}

module.exports = {
  tokenize,
  parseDocument,
  parseSymbols,
  collectSymbols: parseSymbols,
  maskSource
};
