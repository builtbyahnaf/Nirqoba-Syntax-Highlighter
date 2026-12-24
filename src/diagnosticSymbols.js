'use strict';

const { scopeAt } = require('./symbolIndex');
const {
  DECLARATION_KEYWORDS,
  NAVIGABLE_KINDS,
  SELF_CONTAINER_KINDS,
  CALLABLE_KINDS,
  rangeOfToken,
  makeDiagnostic,
  related,
  isAngleCloseRun,
  getTokenFacts
} = require('./diagnosticShared');
const { diagnoseDeclarationRules } = require('./diagnosticDeclarations');

function buildDuplicateGroups(index) {
  const groups = new Map();

  for (const record of index.records) {
    if (!NAVIGABLE_KINDS.has(record.kind)) {
      continue;
    }
    const key = `${record.parent ? record.parent.id : 'root'}|${record.name}`;
    const group = groups.get(key);
    if (group) {
      group.push(record);
    } else {
      groups.set(key, [record]);
    }
  }

  return groups;
}

function diagnoseDuplicates(index) {
  const diagnostics = [];
  const groups = index.duplicateGroups || buildDuplicateGroups(index);

  for (const rawGroup of groups.values()) {
    const group = rawGroup.filter((record) => record.kind !== 'module');
    if (group.length < 2) {
      continue;
    }
    const first = group[0];
    const second = group[1];
    const count = group.length > 2 ? ` (${group.length} declarations)` : '';
    diagnostics.push(
      makeDiagnostic(
        'NRQ2001',
        second.selection.range,
        `Duplicate declaration of '${second.name}' in the same scope${count}.`,
        [related('First declaration is here.', first.selection.range)]
      )
    );
  }

  return diagnostics;
}

function findHeaderEnd(index, start) {
  let angleDepth = 0;
  for (let cursor = start + 1; cursor < index.codeTokens.length; cursor += 1) {
    const value = index.codeTokens[cursor].value;
    if (value === '<') {
      angleDepth += 1;
    } else if (isAngleCloseRun(value)) {
      angleDepth -= value.length;
      if (angleDepth < 0) {
        angleDepth = 0;
      }
    } else if (angleDepth === 0 && (value === '{' || value === ';')) {
      return cursor;
    }
  }
  return -1;
}

function diagnoseImpls(index) {
  const diagnostics = [];

  for (const cursor of getTokenFacts(index).implKeywords) {
    const end = findHeaderEnd(index, cursor);
    if (end === -1) {
      continue;
    }

    let forIndex = -1;
    let angleDepth = 0;
    for (let scan = cursor + 1; scan < end; scan += 1) {
      const value = index.codeTokens[scan].value;
      if (value === '<') {
        angleDepth += 1;
      } else if (isAngleCloseRun(value)) {
        angleDepth -= value.length;
      } else if (value === 'for' && angleDepth <= 0) {
        forIndex = scan;
        break;
      }
    }

    const implToken = index.codeTokens[cursor];
    if (forIndex === -1) {
      diagnostics.push(
        makeDiagnostic(
          'NRQ2002',
          rangeOfToken(implToken),
          "Impl declaration requires 'for' between the interface and target type."
        )
      );
      continue;
    }

    let interfaceStart = cursor + 1;
    if (index.codeTokens[interfaceStart] && index.codeTokens[interfaceStart].value === '<') {
      let depth = 0;
      for (let scan = interfaceStart; scan < forIndex; scan += 1) {
        const value = index.codeTokens[scan].value;
        if (value === '<') {
          depth += 1;
        } else if (isAngleCloseRun(value)) {
          depth -= value.length;
          if (depth <= 0) {
            interfaceStart = scan + 1;
            break;
          }
        }
      }
    }

    const hasIdentifier = (start, limit) => {
      for (let scan = start; scan < limit; scan += 1) {
        if (index.codeTokens[scan].type === 'identifier') {
          return true;
        }
      }
      return false;
    };

    if (!hasIdentifier(interfaceStart, forIndex)) {
      diagnostics.push(
        makeDiagnostic(
          'NRQ2002',
          rangeOfToken(implToken),
          "Impl declaration requires an interface before 'for'."
        )
      );
      continue;
    }

    if (!hasIdentifier(forIndex + 1, end)) {
      diagnostics.push(
        makeDiagnostic(
          'NRQ2002',
          rangeOfToken(implToken),
          "Impl declaration requires a target type after 'for'."
        )
      );
    }
  }

  return diagnostics;
}

function diagnoseTypeAliases(index) {
  const diagnostics = [];

  for (const record of index.records) {
    if (record.kind !== 'type') {
      continue;
    }
    const nameIndex = index.tokenIndexByStart.get(record.selection.startOffset);
    if (nameIndex === undefined) {
      continue;
    }

    let foundEquals = false;
    let terminated = false;
    let depth = 0;
    for (let cursor = nameIndex + 1; cursor < index.codeTokens.length; cursor += 1) {
      const value = index.codeTokens[cursor].value;
      if (depth === 0 && value === '=') {
        foundEquals = true;
        break;
      }
      if (depth === 0 && value === ';') {
        terminated = true;
        break;
      }
      if (depth === 0 && value === '}') {
        break;
      }
      if (depth === 0 && DECLARATION_KEYWORDS.has(value)) {
        break;
      }
      if (value === '(' || value === '[' || value === '{' || value === '<') {
        depth += 1;
      } else if (value === ')' || value === ']' || value === '}') {
        depth = Math.max(0, depth - 1);
      } else if (isAngleCloseRun(value)) {
        depth = Math.max(0, depth - value.length);
      }
    }

    if (terminated && !foundEquals) {
      diagnostics.push(
        makeDiagnostic(
          'NRQ2003',
          record.selection.range,
          `Type alias '${record.name}' requires '='.`
        )
      );
    }
  }

  return diagnostics;
}

function selfScopeIsInMethod(scope) {
  let inCallable = false;

  while (scope) {
    if (CALLABLE_KINDS.has(scope.kind)) {
      inCallable = true;
    }
    if (inCallable && SELF_CONTAINER_KINDS.has(scope.kind)) {
      return true;
    }
    scope = scope.parent;
  }

  return false;
}

function diagnoseSelf(index) {
  const diagnostics = [];
  const reportedScopes = new Set();

  for (const cursor of getTokenFacts(index).selfKeywords) {
    const token = index.codeTokens[cursor];
    const scope = scopeAt(index, token.start);
    if (selfScopeIsInMethod(scope)) {
      continue;
    }

    const key = scope ? scope.id : 'root';
    if (reportedScopes.has(key)) {
      continue;
    }
    reportedScopes.add(key);
    diagnostics.push(
      makeDiagnostic(
        'NRQ3001',
        rangeOfToken(token),
        '`self` is only available inside a type or impl method.'
      )
    );
  }

  return diagnostics;
}

function diagnoseSymbols(index) {
  return [
    ...diagnoseDuplicates(index),
    ...diagnoseImpls(index),
    ...diagnoseTypeAliases(index),
    ...diagnoseDeclarationRules(index),
    ...diagnoseSelf(index)
  ];
}

module.exports = {
  diagnoseSymbols,
  diagnoseDuplicates,
  diagnoseImpls,
  diagnoseTypeAliases,
  diagnoseSelf
};
