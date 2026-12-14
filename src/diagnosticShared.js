'use strict';

const { CATALOG } = require('./diagnosticCatalog');

const DECLARATION_KEYWORDS = new Set([
  'module', 'function', 'struct', 'class', 'enum', 'interface', 'type'
]);
const NAVIGABLE_KINDS = new Set([
  'module', 'function', 'method', 'struct', 'class', 'interface', 'enum', 'type', 'field', 'variant'
]);
const OPENER_FOR = { ')': '(', ']': '[', '}': '{' };
const CLOSER_FOR = { '(': ')', '[': ']', '{': '}' };
const SELF_CONTAINER_KINDS = new Set(['class', 'struct', 'interface', 'impl']);
const CALLABLE_KINDS = new Set(['function', 'method']);

function rangeOfToken(token) {
  return {
    start: { line: token.line, character: token.column },
    end: { line: token.endLine, character: token.endColumn }
  };
}

function makeDiagnostic(code, range, message, relatedInformation = []) {
  const definition = CATALOG[code];
  return {
    code,
    severity: definition.severity,
    category: definition.category,
    message,
    range,
    relatedInformation: relatedInformation.filter(Boolean)
  };
}

function related(message, range) {
  return { message, range };
}

module.exports = {
  DECLARATION_KEYWORDS,
  NAVIGABLE_KINDS,
  OPENER_FOR,
  CLOSER_FOR,
  SELF_CONTAINER_KINDS,
  CALLABLE_KINDS,
  rangeOfToken,
  makeDiagnostic,
  related
};
