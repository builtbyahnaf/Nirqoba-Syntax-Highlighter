'use strict';

const { buildSymbolIndex } = require('./symbolIndex');
const { CATALOG } = require('./diagnosticCatalog');
const {
  diagnoseStructural,
  diagnoseComments,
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
const {
  diagnoseDeclarationRules,
  diagnoseVisibilityMisuse,
  diagnoseInterfaceMethodBodies,
  diagnoseRequiredMethodBodies,
  diagnoseModuleAndImports,
  diagnoseMainSignature
} = require('./diagnosticDeclarations');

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

const DEFAULT_DIAGNOSTIC_OPTIONS = Object.freeze({
  enabled: true,
  structural: true,
  declaration: true,
  reference: true,
  showInformation: true
});

const DIAGNOSTIC_OPTION_KEYS = Object.keys(DEFAULT_DIAGNOSTIC_OPTIONS);

function normalizeDiagnosticOptions(options) {
  const source = options && typeof options === 'object' ? options : {};
  const normalized = {};
  for (const key of DIAGNOSTIC_OPTION_KEYS) {
    normalized[key] = typeof source[key] === 'boolean'
      ? source[key]
      : DEFAULT_DIAGNOSTIC_OPTIONS[key];
  }
  return normalized;
}

function diagnosticOptionsKey(options) {
  const normalized = normalizeDiagnosticOptions(options);
  return DIAGNOSTIC_OPTION_KEYS.map((key) => (normalized[key] ? '1' : '0')).join('');
}

function diagnoseIndex(index, options) {
  const normalized = normalizeDiagnosticOptions(options);
  if (!normalized.enabled) {
    return [];
  }

  const diagnostics = [];
  if (normalized.structural) {
    diagnostics.push(...diagnoseStructural(index));
  }
  if (normalized.declaration) {
    diagnostics.push(
      ...diagnoseDuplicates(index),
      ...diagnoseImpls(index),
      ...diagnoseTypeAliases(index),
      ...diagnoseDeclarationRules(index)
    );
  }
  if (normalized.reference) {
    diagnostics.push(...diagnoseSelf(index));
  }

  const filtered = normalized.showInformation
    ? diagnostics
    : diagnostics.filter((diagnostic) => diagnostic.severity !== 'information');
  return deduplicate(filtered);
}

function analyze(text, options = {}) {
  return diagnoseIndex(buildSymbolIndex(text, { documentId: options.documentId }), options);
}

module.exports = {
  CATALOG,
  DEFAULT_DIAGNOSTIC_OPTIONS,
  normalizeDiagnosticOptions,
  diagnosticOptionsKey,
  analyze,
  diagnoseIndex,
  diagnoseStructural,
  diagnoseComments,
  diagnoseDelimiters,
  diagnoseLiterals,
  diagnoseDeclarations,
  diagnoseGenerics,
  diagnoseSymbols,
  diagnoseDuplicates,
  diagnoseImpls,
  diagnoseTypeAliases,
  diagnoseSelf,
  diagnoseDeclarationRules,
  diagnoseVisibilityMisuse,
  diagnoseInterfaceMethodBodies,
  diagnoseRequiredMethodBodies,
  diagnoseModuleAndImports,
  diagnoseMainSignature
};
