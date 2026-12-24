'use strict';

const {
  rangeOfToken,
  makeDiagnostic,
  related,
  isAngleCloseRun,
  statementBounds,
  collectVisibilityContext
} = require('./diagnosticShared');

const TOP_LEVEL_DECLARATION_KEYWORDS = new Set([
  'function', 'struct', 'class', 'enum', 'interface', 'impl', 'type', 'let', 'var', 'const'
]);
const DECLARATION_STOPS = new Set([
  'module', 'import', 'function', 'struct', 'class', 'interface', 'enum', 'impl',
  'type', 'let', 'var', 'const'
]);

function visibilityMisuseMessage(reason, token) {
  if (reason === 'binding') {
    return 'Visibility modifiers are not allowed on let, var or const declarations.';
  }
  if (reason === 'enum') {
    return 'Visibility modifiers are not allowed on enum variants.';
  }
  if (reason === 'interface') {
    return 'Visibility modifiers are not allowed on interface methods.';
  }
  if (reason === 'impl') {
    return 'Visibility modifiers are not allowed on impl declarations.';
  }
  return `Visibility modifier '${token.value}' is not allowed here.`;
}

function diagnoseVisibilityMisuse(index) {
  const diagnostics = [];
  const reportedSegments = new Set();

  for (const context of collectVisibilityContext(index)) {
    if (context.allowed) {
      continue;
    }
    const bounds = statementBounds(index, context.tokenIndex);
    if (reportedSegments.has(bounds.start)) {
      continue;
    }
    reportedSegments.add(bounds.start);
    diagnostics.push(
      makeDiagnostic(
        'NRQ2014',
        rangeOfToken(context.token),
        visibilityMisuseMessage(context.reason, context.token)
      )
    );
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
        return cursor;
      }
    } else if (depth > 0 && (value === '{' || value === ';' || value === '(' || value === ')')) {
      return undefined;
    }
  }
  return undefined;
}

function parameterCloseIndex(index, record) {
  const nameIndex = index.tokenIndexByStart.get(record.selection.startOffset);
  if (nameIndex === undefined) {
    return undefined;
  }
  let cursor = nameIndex + 1;
  const next = index.codeTokens[cursor];
  if (!next) {
    return undefined;
  }
  if (next.value === '<') {
    const close = scanAngleList(index, cursor);
    if (close === undefined) {
      return undefined;
    }
    cursor = close + 1;
  }
  if (!index.codeTokens[cursor] || index.codeTokens[cursor].value !== '(') {
    return undefined;
  }
  return index.bracketMatches.get(cursor);
}

function headerBodyOpenIndex(index, paramsClose) {
  for (let cursor = paramsClose + 1; cursor < index.codeTokens.length; cursor += 1) {
    const token = index.codeTokens[cursor];
    if (token.value === '{') {
      return cursor;
    }
    if (token.value === ';' || token.value === '}') {
      return undefined;
    }
    if (token.type === 'keyword' && DECLARATION_STOPS.has(token.value)) {
      return undefined;
    }
  }
  return undefined;
}

function diagnoseInterfaceMethodBodies(index) {
  const diagnostics = [];

  for (const record of index.records) {
    if (
      record.kind !== 'method' ||
      !record.parent ||
      record.parent.kind !== 'interface'
    ) {
      continue;
    }
    const paramsClose = parameterCloseIndex(index, record);
    if (paramsClose === undefined) {
      continue;
    }
    const bodyOpen = headerBodyOpenIndex(index, paramsClose);
    if (bodyOpen === undefined) {
      continue;
    }
    diagnostics.push(
      makeDiagnostic(
        'NRQ2015',
        rangeOfToken(index.codeTokens[bodyOpen]),
        `Interface method '${record.name}' must not have a body; end it with ';'.`
      )
    );
  }

  return diagnostics;
}

function methodHeaderHasExtern(index, record, paramsClose) {
  const start = index.tokenIndexByStart.get(record.declaration.startOffset);
  if (start === undefined) {
    return false;
  }
  for (let cursor = start; cursor <= paramsClose; cursor += 1) {
    if (index.codeTokens[cursor].value === 'extern') {
      return true;
    }
  }
  return false;
}

function diagnoseRequiredMethodBodies(index) {
  const diagnostics = [];

  for (const record of index.records) {
    if (
      record.kind !== 'method' ||
      !record.parent ||
      !['struct', 'class', 'impl'].includes(record.parent.kind)
    ) {
      continue;
    }
    const paramsClose = parameterCloseIndex(index, record);
    if (paramsClose === undefined) {
      continue;
    }
    if (methodHeaderHasExtern(index, record, paramsClose)) {
      continue;
    }

    for (let cursor = paramsClose + 1; cursor < index.codeTokens.length; cursor += 1) {
      const token = index.codeTokens[cursor];
      if (token.value === '{') {
        break;
      }
      if (token.value === ';') {
        diagnostics.push(
          makeDiagnostic(
            'NRQ2016',
            rangeOfToken(token),
            `Method '${record.name}' in ${record.parent.kind} requires a body.`
          )
        );
        break;
      }
      if (token.value === '}') {
        break;
      }
      if (token.type === 'keyword' && DECLARATION_STOPS.has(token.value)) {
        break;
      }
    }
  }

  return diagnostics;
}

function diagnoseModuleAndImports(index) {
  const diagnostics = [];
  let braceDepth = 0;
  let firstModuleToken;
  let firstDeclarationToken;

  for (const token of index.codeTokens) {
    if (token.value === '{') {
      braceDepth += 1;
      continue;
    }
    if (token.value === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
      continue;
    }
    if (token.type !== 'keyword') {
      continue;
    }
    if (token.value !== 'module' && token.value !== 'import') {
      if (braceDepth === 0 && TOP_LEVEL_DECLARATION_KEYWORDS.has(token.value)) {
        if (!firstDeclarationToken) {
          firstDeclarationToken = token;
        }
      }
      continue;
    }

    const tokenIndex = index.tokenIndexByStart.get(token.start);
    const previous = tokenIndex === undefined ? undefined : index.codeTokens[tokenIndex - 1];
    if (previous && (previous.value === '.' || previous.value === '::')) {
      continue;
    }

    if (token.value === 'module') {
      if (braceDepth > 0) {
        diagnostics.push(
          makeDiagnostic(
            'NRQ2017',
            rangeOfToken(token),
            '`module` declarations are only allowed at top level.'
          )
        );
        continue;
      }
      if (firstModuleToken) {
        diagnostics.push(
          makeDiagnostic(
            'NRQ2019',
            rangeOfToken(token),
            'Duplicate module declaration; only one top-level module declaration is allowed.',
            [related('First module declaration is here.', rangeOfToken(firstModuleToken))]
          )
        );
      } else {
        firstModuleToken = token;
      }
      continue;
    }

    if (braceDepth > 0) {
      diagnostics.push(
        makeDiagnostic(
          'NRQ2018',
          rangeOfToken(token),
          '`import` declarations are only allowed at top level.'
        )
      );
      continue;
    }
    if (firstDeclarationToken) {
      diagnostics.push(
        makeDiagnostic(
          'NRQ2020',
          rangeOfToken(token),
          'Imports must appear before top-level declarations.',
          [related('Top-level declarations start here.', rangeOfToken(firstDeclarationToken))]
        )
      );
    }
  }

  return diagnostics;
}

function diagnoseDeclarationRules(index) {
  return [
    ...diagnoseVisibilityMisuse(index),
    ...diagnoseInterfaceMethodBodies(index),
    ...diagnoseRequiredMethodBodies(index),
    ...diagnoseModuleAndImports(index)
  ];
}

module.exports = {
  diagnoseDeclarationRules,
  diagnoseVisibilityMisuse,
  diagnoseInterfaceMethodBodies,
  diagnoseRequiredMethodBodies,
  diagnoseModuleAndImports
};
