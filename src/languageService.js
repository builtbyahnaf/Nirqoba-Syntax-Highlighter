'use strict';

const { tokenize, parseSymbols, maskSource } = require('./parser');
const {
  completionEntries,
  entriesByKind,
  moduleEntries,
  findDocumentation,
  findMemberDocumentation,
  memberEntries
} = require('./languageData');

const CONTAINER_KINDS = new Set(['struct', 'class', 'interface', 'enum', 'impl']);

function findWordAt(lineText, character) {
  const pattern = /[A-Za-z_][A-Za-z0-9_]*/g;
  let match = pattern.exec(lineText);

  while (match) {
    if (character >= match.index && character <= match.index + match[0].length) {
      return { word: match[0], start: match.index, end: match.index + match[0].length };
    }
    if (match.index > character) {
      break;
    }
    match = pattern.exec(lineText);
  }

  return undefined;
}

function wordAt(lineText, character) {
  const span = findWordAt(lineText, character);
  return span ? span.word : '';
}

function offsetAtPosition(text, line, character) {
  let offset = 0;

  for (let current = 0; current < line; current += 1) {
    const newline = text.indexOf('\n', offset);
    if (newline === -1) {
      return text.length;
    }
    offset = newline + 1;
  }

  return Math.min(offset + Math.max(0, character), text.length);
}

function enclosingContainer(symbols, offset, best = undefined) {
  for (const symbol of symbols) {
    if (symbol.startOffset > offset || symbol.endOffset < offset) {
      continue;
    }
    if (CONTAINER_KINDS.has(symbol.kind)) {
      if (!best || symbol.startOffset >= best.startOffset) {
        best = symbol;
      }
    }
    best = enclosingContainer(symbol.children, offset, best);
  }
  return best;
}

function memberCompletionEntries(container) {
  return container.children
    .filter((child) => child.kind === 'field' || child.kind === 'method')
    .map((child) => ({
      label: child.name,
      kind: 'builtin',
      detail: `${container.name} ${child.kind}`,
      documentation: `${child.kind === 'field' ? 'Field' : 'Method'} of \`${container.name}\`.`,
      category: 'member',
      memberType: child.kind
    }));
}

function memberContext(receiver, text, offset) {
  if (receiver === 'self') {
    const container = enclosingContainer(parseSymbols(text), offset);
    return container
      ? { kind: 'members', members: memberCompletionEntries(container) }
      : { kind: 'none' };
  }

  if (memberEntries(receiver).length > 0) {
    return { kind: 'members', members: memberEntries(receiver) };
  }

  return { kind: 'none' };
}

function getCompletionContext(text, lineText, character, offset = offsetAtPosition(text, 0, character)) {
  const prefix = lineText.slice(0, character);

  const receiverMatch = /([A-Za-z_][A-Za-z0-9_]*)\s*\.\s*(?:[A-Za-z_][A-Za-z0-9_]*)?$/.exec(prefix);
  if (receiverMatch) {
    return memberContext(receiverMatch[1], text, offset);
  }

  if (/\.\s*(?:[A-Za-z_][A-Za-z0-9_]*)?$/.test(prefix)) {
    return { kind: 'none' };
  }

  if (/\bimport\s+(?:[A-Za-z_][A-Za-z0-9_]*)?$/.test(prefix)) {
    return { kind: 'modules' };
  }

  if (/\b(?:function|module|struct|class|enum|interface|type|impl)\s+$/.test(prefix)) {
    return { kind: 'none' };
  }

  if (/\bregister\s+$/.test(prefix)) {
    return { kind: 'types' };
  }

  const declarationMatch = /\b(?:let|var|const)\s+(.*)$/.exec(prefix);
  if (declarationMatch) {
    const raw = declarationMatch[1];
    const rest = raw.trim();
    if (rest.includes('=')) {
      return { kind: 'all' };
    }
    if (rest.length === 0) {
      return { kind: 'types' };
    }
    if (/\s$/.test(raw)) {
      return { kind: 'none' };
    }
    if (!/\s/.test(rest)) {
      return { kind: 'types' };
    }
    return { kind: 'none' };
  }

  if (
    /(?:^|\W)(?:as|ptr|owned|shared|managed|manual|borrow(?:\s+mut)?(?:\s+ptr)?|where\s+[A-Za-z_][A-Za-z0-9_]*\s*:|->)\s*$/.test(
      prefix
    )
  ) {
    return { kind: 'types' };
  }

  const lastOpen = prefix.lastIndexOf('<');
  const lastClose = prefix.lastIndexOf('>');
  if (lastOpen > lastClose && /\b[A-Za-z_][A-Za-z0-9_.]*<\s*[A-Za-z0-9_.,\s]*$/.test(prefix)) {
    return { kind: 'types' };
  }

  return { kind: 'all' };
}

function completionEntriesForContext(context) {
  if (context.kind === 'none') {
    return [];
  }
  if (context.kind === 'types') {
    return entriesByKind('type');
  }
  if (context.kind === 'modules') {
    return moduleEntries();
  }
  if (context.kind === 'members') {
    return context.members;
  }
  return completionEntries();
}

function findDocumentationForLine(lineText, character) {
  const span = findWordAt(lineText, character);
  if (!span) {
    return undefined;
  }

  const before = lineText.slice(0, span.start);
  const receiverMatch = /([A-Za-z_][A-Za-z0-9_]*)\s*\.\s*$/.exec(before);
  if (receiverMatch) {
    const member = findMemberDocumentation(receiverMatch[1], span.word);
    if (member) {
      return member;
    }
  }

  return findDocumentation(span.word);
}

module.exports = {
  collectSymbols: parseSymbols,
  parseSymbols,
  tokenize,
  maskSource,
  completionEntries,
  completionEntriesForContext,
  getCompletionContext,
  findDocumentation,
  findDocumentationForLine,
  findMemberDocumentation,
  memberEntries,
  wordAt,
  findWordAt,
  offsetAtPosition
};
