'use strict';

const { buildSymbolIndex } = require('./symbolIndex');
const { CATALOG } = require('./diagnosticCatalog');
const {
  diagnoseStructural,
  diagnoseDelimiters,
  diagnoseLiterals,
  diagnoseDeclarations,
  diagnoseGenerics
} = require('./diagnosticStructural');
const {
  diagnoseSymbols,
  diagnoseDuplicates,
  diagnoseImpls,
  diagnoseTypeAliases,
  diagnoseSelf
} = require('./diagnosticSymbols');

function diagnosticKey(diagnostic) {
  const { start, end } = diagnostic.range;
  return `${diagnostic.code}|${start.line}|${start.character}|${end.line}|${end.character}|${diagnostic.message}`;
}

function deduplicate(diagnostics) {
  const seen = new Set();
  const unique = [];

  for (const diagnostic of diagnostics) {
    const key = diagnosticKey(diagnostic);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    unique.push(diagnostic);
  }

  unique.sort((left, right) => {
    return (
      left.range.start.line - right.range.start.line ||
      left.range.start.character - right.range.start.character ||
      left.code.localeCompare(right.code) ||
      left.message.localeCompare(right.message)
    );
  });

  return unique;
}

function diagnoseIndex(index) {
  return deduplicate([
    ...diagnoseStructural(index),
    ...diagnoseSymbols(index)
  ]);
}

function analyze(text, options = {}) {
  return diagnoseIndex(buildSymbolIndex(text, { documentId: options.documentId }));
}

module.exports = {
  CATALOG,
  analyze,
  diagnoseIndex,
  diagnoseStructural,
  diagnoseDelimiters,
  diagnoseLiterals,
  diagnoseDeclarations,
  diagnoseGenerics,
  diagnoseSymbols,
  diagnoseDuplicates,
  diagnoseImpls,
  diagnoseTypeAliases,
  diagnoseSelf
};
