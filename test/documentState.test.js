'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  documentId,
  peekDocumentAnalysis,
  getDocumentAnalysis,
  getDocumentDiagnostics,
  invalidateDocument,
  hasCachedDocument
} = require('../src/documentState');
const { analyze } = require('../src/diagnostics');

function makeVersionedDocument(text, uri = 'file:///versioned.nrqba') {
  let current = text;
  let version = 1;
  return {
    languageId: 'nirqoba',
    uri: { scheme: 'file', fsPath: uri },
    get version() {
      return version;
    },
    getText: () => current,
    replaceText(next) {
      current = next;
      version += 1;
    }
  };
}

function makeUnversionedDocument(text) {
  let current = text;
  return {
    languageId: 'nirqoba',
    uri: { scheme: 'file', fsPath: 'file:///unversioned.nrqba' },
    getText: () => current,
    replaceText(next) {
      current = next;
    }
  };
}

test('document analysis is reused by identity and document version', () => {
  const document = makeVersionedDocument('module cache;\nint function first() { return 1; }');
  const first = getDocumentAnalysis(document);

  assert.equal(first.index.documentId, 'file:///versioned.nrqba');
  assert.equal(getDocumentAnalysis(document), first);
  assert.equal(peekDocumentAnalysis(document), first);
  assert.equal(hasCachedDocument(document), true);

  document.replaceText('module cache;\nint function second() { return 2; }');
  assert.equal(hasCachedDocument(document), false);
  assert.equal(peekDocumentAnalysis(document), undefined);

  const second = getDocumentAnalysis(document);
  assert.notEqual(second, first);
  assert.equal(second.version, 2);
  assert.equal(second.index.records.some((record) => record.name === 'first'), false);
  assert.equal(second.index.records.some((record) => record.name === 'second'), true);
});

test('unversioned documents still detect text changes and reuse unchanged text', () => {
  const document = makeUnversionedDocument('module plain;\nint function alpha() { return 1; }');
  const first = getDocumentAnalysis(document);
  assert.equal(getDocumentAnalysis(document), first);

  document.replaceText('module plain;\nint function beta() { return 2; }');
  assert.equal(peekDocumentAnalysis(document), undefined);
  assert.equal(hasCachedDocument(document), false);
  const second = getDocumentAnalysis(document);
  assert.notEqual(second, first);
  assert.equal(second.index.records.some((record) => record.name === 'beta'), true);
});

test('diagnostics share the cached index and match a fresh analysis', () => {
  const text = 'module cache;\nint function duplicate() { return 1; }\nint function duplicate() { return 2; }';
  const document = makeVersionedDocument(text);
  const diagnostics = getDocumentDiagnostics(document);

  assert.deepEqual(diagnostics, analyze(text, { documentId: documentId(document) }));
  assert.equal(getDocumentDiagnostics(document), diagnostics);
  assert.equal(getDocumentAnalysis(document).diagnostics, diagnostics);

  document.replaceText('module cache;\nstruct Broken {');
  const changed = getDocumentDiagnostics(document);
  assert.notEqual(changed, diagnostics);
  assert.deepEqual(changed.map((entry) => entry.code), ['NRQ1001']);

  invalidateDocument(document);
  assert.equal(hasCachedDocument(document), false);
  assert.equal(peekDocumentAnalysis(document), undefined);
  assert.deepEqual(getDocumentDiagnostics(document).map((entry) => entry.code), ['NRQ1001']);
});

test('separate document identities never share state', () => {
  const text = 'module separate;\nint function target() { return 1; }';
  const first = makeVersionedDocument(text, 'file:///one.nrqba');
  const second = makeVersionedDocument(text, 'file:///two.nrqba');
  const firstState = getDocumentAnalysis(first);
  const secondState = getDocumentAnalysis(second);

  assert.notEqual(firstState, secondState);
  assert.equal(firstState.index.documentId, 'file:///one.nrqba');
  assert.equal(secondState.index.documentId, 'file:///two.nrqba');

  invalidateDocument(first);
  assert.equal(hasCachedDocument(first), false);
  assert.equal(hasCachedDocument(second), true);
  assert.equal(getDocumentAnalysis(second), secondState);
});

test('invalidating a closed document releases its state before reopen', () => {
  const document = makeVersionedDocument('module closed;\nint function old() { return 1; }');
  getDocumentDiagnostics(document);
  assert.equal(hasCachedDocument(document), true);

  invalidateDocument(document);
  assert.equal(hasCachedDocument(document), false);
  assert.equal(peekDocumentAnalysis(document), undefined);

  document.replaceText('module closed;\nint function fresh() { return 2; }');
  const reopened = getDocumentAnalysis(document);
  assert.equal(reopened.index.records.some((record) => record.name === 'old'), false);
  assert.equal(reopened.index.records.some((record) => record.name === 'fresh'), true);
});
