'use strict';

const { structureOf } = require('./structure');

const FOLDABLE_KINDS = new Set([
  'struct', 'class', 'interface', 'enum', 'impl', 'function', 'method', 'type'
]);

function computeFoldingRanges(index) {
  if (index.foldingRanges) {
    return index.foldingRanges;
  }

  const tokens = index.codeTokens;
  const ranges = [];
  const seen = new Set();

  function add(startLine, endLine) {
    if (!Number.isFinite(startLine) || !Number.isFinite(endLine)) {
      return;
    }
    if (endLine <= startLine) {
      return;
    }
    const key = `${startLine}|${endLine}`;
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    ranges.push({ start: startLine, end: endLine });
  }

  for (const record of index.records) {
    if (!FOLDABLE_KINDS.has(record.kind)) {
      continue;
    }
    const structure = structureOf(index, record);
    const header = structure.header;
    if (!header) {
      continue;
    }
    const startToken = tokens[header.startIndex];
    if (!startToken) {
      continue;
    }
    if (header.openIndex >= 0 && header.closeIndex > header.openIndex) {
      const closeToken = tokens[header.closeIndex];
      if (closeToken) {
        add(startToken.line, closeToken.line);
      }
      continue;
    }
    if (header.terminatorIndex !== undefined && header.terminatorIndex > header.startIndex) {
      const endToken = tokens[header.terminatorIndex];
      if (endToken) {
        add(startToken.line, endToken.endLine);
      }
    }
  }

  for (const token of index.tokens) {
    if (token.type !== 'comment') {
      continue;
    }
    if (token.value.startsWith('/*') && token.endLine > token.line) {
      add(token.line, token.endLine);
    }
  }

  for (const group of importGroups(index)) {
    add(group.startLine, group.endLine);
  }

  ranges.sort((left, right) => left.start - right.start || right.end - left.end);
  index.foldingRanges = ranges;
  return ranges;
}

function importGroups(index) {
  const tokens = index.codeTokens;
  const depths = depthsOf(index);
  const imports = [];

  for (let position = 0; position < tokens.length; position += 1) {
    const token = tokens[position];
    if (token.value !== 'import' || token.type !== 'keyword' || depths[position] !== 0) {
      continue;
    }
    let end = token;
    for (let cursor = position + 1; cursor < tokens.length; cursor += 1) {
      if (tokens[cursor].value === ';') {
        end = tokens[cursor];
        break;
      }
      if (tokens[cursor].value === '}' || tokens[cursor].value === '{') {
        break;
      }
      end = tokens[cursor];
    }
    imports.push({ startLine: token.line, endLine: end.endLine });
  }

  const groups = [];
  let current;
  for (const entry of imports) {
    if (current && entry.startLine <= current.endLine + 1) {
      current.endLine = Math.max(current.endLine, entry.endLine);
    } else {
      current = { startLine: entry.startLine, endLine: entry.endLine };
      groups.push(current);
    }
  }
  return groups;
}

function depthsOf(index) {
  if (index.tokenDepths) {
    return index.tokenDepths;
  }
  const tokens = index.codeTokens;
  const depths = new Array(tokens.length);
  let depth = 0;
  for (let position = 0; position < tokens.length; position += 1) {
    const value = tokens[position].value;
    if (value === '}') {
      depth = Math.max(0, depth - 1);
    }
    depths[position] = depth;
    if (value === '{') {
      depth += 1;
    }
  }
  index.tokenDepths = depths;
  return depths;
}

module.exports = {
  computeFoldingRanges
};
