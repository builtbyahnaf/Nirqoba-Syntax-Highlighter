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

test('document diagnostics cache is keyed by normalized diagnostic options', () => {
  const text = [
    'module cache;',
    'public public int function value() { return 1; }',
    'int function dup() { return 1; }',
    'int function dup() { return 2; }',
    'int function main(int argc) { return self.value; }',
    'struct Broken {'
  ].join('\n');
  const document = makeVersionedDocument(text);
  const defaultDiagnostics = getDocumentDiagnostics(document);
  const state = getDocumentAnalysis(document);
  assert.equal(state.diagnostics, defaultDiagnostics);

  const declarationOnlyOptions = { structural: false, reference: false };
  const declarationOnly = getDocumentDiagnostics(document, declarationOnlyOptions);
  assert.deepEqual(declarationOnly.map((entry) => entry.code), ['NRQ2001', 'NRQ2021']);
  assert.notEqual(declarationOnly, defaultDiagnostics);
  assert.equal(
    getDocumentDiagnostics(document, { structural: false, reference: false, bogus: true }),
    declarationOnly
  );
  assert.equal(getDocumentAnalysis(document), state);

  const withoutInformation = getDocumentDiagnostics(document, { showInformation: false });
  assert.deepEqual(
    withoutInformation.map((entry) => entry.code),
    ['NRQ2001', 'NRQ2021', 'NRQ3001', 'NRQ1001']
  );
  assert.deepEqual(getDocumentDiagnostics(document, { enabled: false }), []);
  assert.equal(getDocumentDiagnostics(document), defaultDiagnostics);
  assert.equal(getDocumentAnalysis(document), state);

  for (let mask = 0; mask < 64; mask += 1) {
    getDocumentDiagnostics(document, {
      enabled: Boolean(mask & 1),
      structural: Boolean(mask & 2),
      declaration: Boolean(mask & 4),
      reference: Boolean(mask & 8),
      showInformation: Boolean(mask & 16)
    });
  }
  assert.ok(state.diagnosticsByOptions.size <= 32);
  assert.equal(getDocumentAnalysis(document), state);

  document.replaceText('module cache;\nstruct Broken {');
  const changed = getDocumentDiagnostics(document);
  assert.notEqual(changed, defaultDiagnostics);
  assert.notEqual(getDocumentAnalysis(document), state);
  assert.deepEqual(changed.map((entry) => entry.code), ['NRQ1001']);
  assert.deepEqual(getDocumentDiagnostics(document, { structural: false, reference: false }), []);
});

test('separate documents keep independent diagnostic option caches', () => {
  const first = makeVersionedDocument(
    'module first;\nint function dup() { return 1; }\nint function dup() { return 2; }',
    'file:///first.nrqba'
  );
  const second = makeVersionedDocument('module second;\nstruct Broken {', 'file:///second.nrqba');

  const firstState = getDocumentAnalysis(first);
  const secondState = getDocumentAnalysis(second);
  const firstDeclaration = getDocumentDiagnostics(first, { structural: false });
  const secondDeclaration = getDocumentDiagnostics(second, { structural: false });

  assert.deepEqual(firstDeclaration.map((entry) => entry.code), ['NRQ2001']);
  assert.deepEqual(secondDeclaration, []);
  assert.deepEqual(getDocumentDiagnostics(first, { structural: false }), firstDeclaration);
  assert.equal(getDocumentDiagnostics(first), getDocumentDiagnostics(first));
  assert.deepEqual(getDocumentDiagnostics(first).map((entry) => entry.code), ['NRQ2001']);
  assert.deepEqual(getDocumentDiagnostics(second).map((entry) => entry.code), ['NRQ1001']);

  invalidateDocument(first);
  assert.equal(hasCachedDocument(first), false);
  assert.equal(hasCachedDocument(second), true);
  assert.ok(secondState.diagnosticsByOptions.size >= 1);
  assert.equal(getDocumentDiagnostics(second, { structural: false }), secondDeclaration);
  assert.notEqual(firstState, secondState);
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
