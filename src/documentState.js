'use strict';

const { buildSymbolIndex } = require('./symbolIndex');
const { diagnoseIndex } = require('./diagnostics');

const states = new WeakMap();

function documentId(document) {
  if (
    document.uri &&
    typeof document.uri.toString === 'function' &&
    document.uri.toString !== Object.prototype.toString
  ) {
    return document.uri.toString();
  }
  if (document.uri && document.uri.fsPath) {
    return document.uri.fsPath;
  }
  return '<document>';
}

function versionOf(document) {
  return typeof document.version === 'number' ? document.version : undefined;
}

function cachedState(document) {
  const state = states.get(document);
  if (!state) {
    return undefined;
  }
  const version = versionOf(document);
  if (version !== undefined) {
    return state.version === version ? state : undefined;
  }
  if (state.version !== undefined) {
    return undefined;
  }
  if (typeof document.getText !== 'function') {
    return undefined;
  }
  return state.text === document.getText() ? state : undefined;
}

function peekDocumentAnalysis(document) {
  if (!document) {
    return undefined;
  }
  return cachedState(document);
}

function getDocumentAnalysis(document) {
  const cached = cachedState(document);
  if (cached) {
    return cached;
  }

  const text = document.getText();
  const state = {
    version: versionOf(document),
    text,
    index: buildSymbolIndex(text, { documentId: documentId(document) }),
    diagnostics: undefined
  };
  states.set(document, state);
  return state;
}

function getDocumentDiagnostics(document) {
  const state = getDocumentAnalysis(document);
  if (!state.diagnostics) {
    state.diagnostics = diagnoseIndex(state.index);
  }
  return state.diagnostics;
}

function invalidateDocument(document) {
  states.delete(document);
}

function hasCachedDocument(document) {
  return cachedState(document) !== undefined;
}

module.exports = {
  documentId,
  peekDocumentAnalysis,
  getDocumentAnalysis,
  getDocumentDiagnostics,
  invalidateDocument,
  hasCachedDocument
};
