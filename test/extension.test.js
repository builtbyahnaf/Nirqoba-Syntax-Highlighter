'use strict';

const test = require('node:test');
const after = require('node:test').after;
const assert = require('node:assert/strict');
const Module = require('node:module');
const fs = require('node:fs');
const path = require('node:path');
const {
  hasCachedDocument,
  peekDocumentAnalysis,
  getDocumentAnalysis
} = require('../src/documentState');

const FORBIDDEN_MODULES = new Set([
  'child_process',
  'cluster',
  'dgram',
  'dns',
  'http',
  'https',
  'net',
  'tls',
  'worker_threads'
]);

const registrations = [];
const workspaceHandlers = {};
const diagnosticCalls = [];
const workspaceDocuments = [];
const configurationValues = {
  'diagnostics.enabled': true,
  'diagnostics.structural': true,
  'diagnostics.declaration': true,
  'diagnostics.reference': true,
  'diagnostics.showInformation': true,
  'semanticHighlighting.enabled': true,
  'format.indentWidth': 4,
  'format.useTabs': false
};
let diagnosticCollection;

function fireConfigurationChange(changedKey) {
  const handler = workspaceHandlers.configuration;
  if (!handler) {
    return;
  }
  handler({
    affectsConfiguration(section) {
      return (
        changedKey === section ||
        changedKey.startsWith(`${section}.`) ||
        section.startsWith(`${changedKey}.`)
      );
    }
  });
}

function setDiagnosticSetting(key, value) {
  configurationValues[`diagnostics.${key}`] = value;
  fireConfigurationChange(`nirqoba.diagnostics.${key}`);
}

function resetDiagnosticSettings() {
  for (const key of ['enabled', 'structural', 'declaration', 'reference', 'showInformation']) {
    configurationValues[`diagnostics.${key}`] = true;
  }
}

class Range {
  constructor(startLine, startCharacter, endLine, endCharacter) {
    this.start = { line: startLine, character: startCharacter };
    this.end = { line: endLine, character: endCharacter };
  }
}

class DocumentSymbol {
  constructor(name, detail, kind, range, selectionRange) {
    this.name = name;
    this.detail = detail;
    this.kind = kind;
    this.range = range;
    this.selectionRange = selectionRange;
    this.children = [];
  }
}

class CompletionItem {
  constructor(label, kind) {
    this.label = label;
    this.kind = kind;
  }
}

class MarkdownString {
  constructor(value = '') {
    this.value = value;
  }

  appendMarkdown(value) {
    this.value += value;
    return this;
  }

  appendCodeblock(value) {
    this.value += `\n\n\`\`\`\n${value}\n\`\`\``;
    return this;
  }
}

class Hover {
  constructor(contents, range) {
    this.contents = contents;
    this.range = range;
  }
}

class Diagnostic {
  constructor(range, message, severity) {
    this.range = range;
    this.message = message;
    this.severity = severity;
  }
}

class DiagnosticRelatedInformation {
  constructor(location, message) {
    this.location = location;
    this.message = message;
  }
}

class Location {
  constructor(uri, range) {
    this.uri = uri;
    this.range = range;
  }
}

class WorkspaceEdit {
  constructor() {
    this.edits = [];
  }

  replace(uri, range, newText) {
    this.edits.push({ uri, range, newText });
  }
}

class CodeAction {
  constructor(title, kind) {
    this.title = title;
    this.kind = kind;
    this.edit = undefined;
    this.diagnostics = undefined;
  }
}

class SemanticTokens {
  constructor(data) {
    this.data = data;
  }
}

class EventEmitter {
  constructor() {
    this.listeners = [];
    this.event = (listener) => {
      this.listeners.push(listener);
      return { dispose() {} };
    };
    this.fireCount = 0;
    this.disposed = false;
  }

  fire(value) {
    this.fireCount += 1;
    for (const listener of this.listeners) {
      listener(value);
    }
  }

  dispose() {
    this.disposed = true;
  }
}

class FoldingRange {
  constructor(start, end, kind) {
    this.start = start;
    this.end = end;
    this.kind = kind;
  }
}

class SelectionRange {
  constructor(range, parent) {
    this.range = range;
    this.parent = parent;
  }
}

class SignatureHelp {
  constructor() {
    this.signatures = [];
    this.activeSignature = 0;
    this.activeParameter = 0;
  }
}

class SignatureInformation {
  constructor(label, documentation) {
    this.label = label;
    this.documentation = documentation;
    this.parameters = [];
  }
}

class ParameterInformation {
  constructor(label, documentation) {
    this.label = label;
    this.documentation = documentation;
  }
}

const TextEdit = {
  replace(range, newText) {
    return { range, newText };
  },
  insert(position, newText) {
    return { position, newText };
  }
};

const CodeActionKind = {
  QuickFix: { value: 'quickfix' }
};

const SymbolKind = {
  Module: 1,
  Object: 2,
  Class: 3,
  Method: 4,
  Field: 5,
  Enum: 6,
  Interface: 7,
  Struct: 8,
  Function: 9,
  EnumMember: 10,
  Variable: 11
};

const CompletionItemKind = {
  Keyword: 1,
  TypeParameter: 2,
  Function: 3,
  Module: 4,
  Method: 5,
  Field: 6,
  Variable: 7
};

const DiagnosticSeverity = {
  Error: 0,
  Warning: 1,
  Information: 2,
  Hint: 3
};

const fakeVscode = {
  Range,
  DocumentSymbol,
  CompletionItem,
  MarkdownString,
  Hover,
  Location,
  WorkspaceEdit,
  CodeAction,
  CodeActionKind,
  SymbolKind,
  CompletionItemKind,
  Diagnostic,
  DiagnosticRelatedInformation,
  DiagnosticSeverity,
  SemanticTokens,
  EventEmitter,
  FoldingRange,
  SelectionRange,
  SignatureHelp,
  SignatureInformation,
  ParameterInformation,
  TextEdit,
  languages: {
    createDiagnosticCollection(name) {
      const states = new Map();
      diagnosticCollection = {
        name,
        states,
        set(uri, diagnostics) {
          states.set(uri, diagnostics);
          diagnosticCalls.push({ type: 'set', uri, diagnostics });
        },
        delete(uri) {
          states.delete(uri);
          diagnosticCalls.push({ type: 'delete', uri });
        },
        dispose() {
          diagnosticCalls.push({ type: 'dispose' });
        }
      };
      return diagnosticCollection;
    },
    registerDocumentSymbolProvider(selector, provider, metadata) {
      registrations.push({ type: 'symbols', selector, provider, metadata });
      return { dispose() {} };
    },
    registerCompletionItemProvider(selector, provider) {
      registrations.push({ type: 'completion', selector, provider });
      return { dispose() {} };
    },
    registerHoverProvider(selector, provider) {
      registrations.push({ type: 'hover', selector, provider });
      return { dispose() {} };
    },
    registerDefinitionProvider(selector, provider) {
      registrations.push({ type: 'definition', selector, provider });
      return { dispose() {} };
    },
    registerReferenceProvider(selector, provider) {
      registrations.push({ type: 'references', selector, provider });
      return { dispose() {} };
    },
    registerRenameProvider(selector, provider) {
      registrations.push({ type: 'rename', selector, provider });
      return { dispose() {} };
    },
    registerCodeActionsProvider(selector, provider, metadata) {
      registrations.push({ type: 'codeActions', selector, provider, metadata });
      return { dispose() {} };
    },
    registerDocumentSemanticTokensProvider(selector, provider, legend) {
      registrations.push({ type: 'semanticTokens', selector, provider, legend });
      return { dispose() {} };
    },
    registerDocumentFormattingEditProvider(selector, provider) {
      registrations.push({ type: 'formatting', selector, provider });
      return { dispose() {} };
    },
    registerDocumentRangeFormattingEditProvider(selector, provider) {
      registrations.push({ type: 'rangeFormatting', selector, provider });
      return { dispose() {} };
    },
    registerOnTypeFormattingEditProvider(selector, provider, firstTrigger, ...moreTriggers) {
      registrations.push({
        type: 'onTypeFormatting',
        selector,
        provider,
        triggerCharacters: [firstTrigger, ...moreTriggers]
      });
      return { dispose() {} };
    },
    registerSignatureHelpProvider(selector, provider, metadata) {
      registrations.push({ type: 'signatureHelp', selector, provider, metadata });
      return { dispose() {} };
    },
    registerFoldingRangeProvider(selector, provider) {
      registrations.push({ type: 'folding', selector, provider });
      return { dispose() {} };
    },
    registerSelectionRangeProvider(selector, provider) {
      registrations.push({ type: 'selectionRanges', selector, provider });
      return { dispose() {} };
    }
  },
  workspace: {
    textDocuments: workspaceDocuments,
    getConfiguration(section) {
      assert.equal(section, 'nirqoba');
      return {
        get(key) {
          return configurationValues[key];
        }
      };
    },
    onDidOpenTextDocument(handler) {
      workspaceHandlers.open = handler;
      return { dispose() {} };
    },
    onDidChangeTextDocument(handler) {
      workspaceHandlers.change = handler;
      return { dispose() {} };
    },
    onDidSaveTextDocument(handler) {
      workspaceHandlers.save = handler;
      return { dispose() {} };
    },
    onDidCloseTextDocument(handler) {
      workspaceHandlers.close = handler;
      return { dispose() {} };
    },
    onDidChangeConfiguration(handler) {
      workspaceHandlers.configuration = handler;
      return { dispose() {} };
    }
  }
};

const originalLoad = Module._load;
Module._load = function load(request, parent, isMain) {
  if (request === 'vscode') {
    return fakeVscode;
  }
  if (
    FORBIDDEN_MODULES.has(request) ||
    request.startsWith('vscode-languageserver') ||
    request.startsWith('vscode-languageclient')
  ) {
    throw new Error(`offline violation: ${request}`);
  }
  return originalLoad.call(this, request, parent, isMain);
};

const extension = require('../src/extension');

after(() => {
  Module._load = originalLoad;
});

function makeDocument(text, options = {}) {
  const lines = text.split(/\r?\n/);
  return {
    languageId: options.languageId || 'nirqoba',
    uri: options.uri || { scheme: 'file', fsPath: 'file:///example.nrqba' },
    lineCount: lines.length,
    getText: () => text,
    lineAt(line) {
      return { text: lines[line] || '' };
    },
    offsetAt(position) {
      let offset = 0;
      for (let index = 0; index < position.line; index += 1) {
        offset += lines[index].length + 1;
      }
      return offset + position.character;
    }
  };
}

function makeVersionedDocument(initialText, options = {}) {
  let text = initialText;
  let version = 1;
  const uri = options.uri || { scheme: 'file', fsPath: 'file:///versioned.nrqba' };
  return {
    languageId: options.languageId || 'nirqoba',
    uri,
    get version() {
      return version;
    },
    getText: () => text,
    replaceText(next) {
      text = next;
      version += 1;
    },
    lineAt(line) {
      return { text: text.split(/\r?\n/)[line] || '' };
    },
    offsetAt(position) {
      const lines = text.split(/\r?\n/);
      let offset = 0;
      for (let index = 0; index < position.line; index += 1) {
        offset += lines[index].length + 1;
      }
      return offset + position.character;
    }
  };
}

test('activation registers local providers without network or child processes', () => {
  const existing = makeDocument('module app;\nstruct Existing {', {
    uri: { scheme: 'file', fsPath: 'file:///existing.nrqba' }
  });
  workspaceDocuments.push(existing);
  const context = { subscriptions: [] };
  extension.activate(context);
  workspaceDocuments.length = 0;

  assert.equal(context.subscriptions.length, 21);
  assert.deepEqual(
    diagnosticCalls.filter((call) => call.type === 'set').map((call) => call.diagnostics.map((item) => item.code)),
    [['NRQ1001']]
  );
  assert.ok(diagnosticCollection);
  assert.ok(context.subscriptions.includes(diagnosticCollection));
  assert.equal(diagnosticCollection.name, 'nirqoba');
  assert.deepEqual(
    Object.keys(workspaceHandlers).sort(),
    ['change', 'close', 'configuration', 'open', 'save']
  );
  assert.deepEqual(
    registrations.map((entry) => entry.type),
    [
      'symbols',
      'completion',
      'hover',
      'definition',
      'references',
      'rename',
      'codeActions',
      'semanticTokens',
      'formatting',
      'rangeFormatting',
      'onTypeFormatting',
      'signatureHelp',
      'folding',
      'selectionRanges'
    ]
  );
  const codeActionsRegistration = registrations.find((entry) => entry.type === 'codeActions');
  assert.deepEqual(codeActionsRegistration.metadata, {
    providedCodeActionKinds: [CodeActionKind.QuickFix]
  });

  for (const registration of registrations) {
    assert.deepEqual(registration.selector, { language: 'nirqoba' });
  }

  assert.equal(typeof extension.deactivate, 'function');
  extension.deactivate();
});

test('diagnostics follow open, change, save and close for Nirqoba documents', () => {
  const uri = { scheme: 'file', fsPath: 'file:///lifecycle.nrqba' };
  const valid = makeDocument('module app;\nint function main() { return 0; }', { uri });
  const broken = makeDocument('module app;\nstruct Record {', { uri });
  const start = diagnosticCalls.length;

  workspaceHandlers.open(valid);
  assert.equal(diagnosticCalls.length, start + 1);
  assert.equal(diagnosticCalls.at(-1).type, 'set');
  assert.deepEqual(diagnosticCalls.at(-1).diagnostics, []);

  workspaceHandlers.change({ document: broken });
  const changed = diagnosticCalls.at(-1);
  assert.equal(changed.type, 'set');
  assert.equal(changed.uri, uri);
  assert.deepEqual(changed.diagnostics.map((diagnostic) => diagnostic.code), ['NRQ1001']);
  assert.equal(changed.diagnostics[0].source, 'Nirqoba');
  assert.equal(changed.diagnostics[0].severity, DiagnosticSeverity.Error);
  assert.deepEqual(changed.diagnostics[0].range.start, { line: 1, character: 14 });

  workspaceHandlers.save(broken);
  assert.equal(diagnosticCalls.at(-1).type, 'set');
  assert.deepEqual(diagnosticCalls.at(-1).diagnostics.map((diagnostic) => diagnostic.code), ['NRQ1001']);

  workspaceHandlers.close(broken);
  assert.equal(diagnosticCalls.at(-1).type, 'delete');
  assert.equal(diagnosticCalls.at(-1).uri, uri);
  assert.ok(!diagnosticCollection.states.has(uri));
});

test('diagnostics ignore non-Nirqoba documents and carry related locations', () => {
  const otherUri = { scheme: 'file', fsPath: 'file:///notes.txt' };
  const other = makeDocument('module app;\nstruct Record {', { languageId: 'plaintext', uri: otherUri });
  const before = diagnosticCalls.length;

  workspaceHandlers.open(other);
  workspaceHandlers.change({ document: other });
  workspaceHandlers.save(other);
  workspaceHandlers.close(other);
  assert.equal(diagnosticCalls.length, before);

  const uri = { scheme: 'file', fsPath: 'file:///related.nrqba' };
  const duplicate = makeDocument(
    'module app;\nint function dup() { return 1; }\nint function dup() { return 2; }',
    { uri }
  );
  workspaceHandlers.open(duplicate);
  const diagnostic = diagnosticCalls.at(-1).diagnostics[0];
  assert.equal(diagnostic.code, 'NRQ2001');
  assert.equal(diagnostic.relatedInformation.length, 1);
  assert.equal(diagnostic.relatedInformation[0].message, 'First declaration is here.');
  assert.deepEqual(diagnostic.relatedInformation[0].location.range.start, { line: 1, character: 13 });
});

test('document symbol provider returns an outline from a real fixture', () => {
  const registration = registrations.find((entry) => entry.type === 'symbols');
  assert.ok(registration);

  const text = fs.readFileSync(path.join(__dirname, 'fixtures', 'declarations.nrqba'), 'utf8');
  const symbols = registration.provider.provideDocumentSymbols(makeDocument(text));
  const names = symbols.map((symbol) => symbol.name);

  assert.ok(names.includes('declarations'));
  assert.ok(names.includes('Counter'));
  assert.ok(names.includes('area'));

  const counter = symbols.find((symbol) => symbol.name === 'Counter');
  assert.equal(counter.kind, SymbolKind.Class);
  assert.ok(counter.children.some((child) => child.name === 'next'));
  assert.ok(counter.range.end.line > counter.range.start.line);
});

test('document symbols use exact parser ranges and selection ranges', () => {
  const registration = registrations.find((entry) => entry.type === 'symbols');
  const text = fs.readFileSync(path.join(__dirname, 'fixtures', 'declarations.nrqba'), 'utf8');
  const document = makeDocument(text);
  const symbols = registration.provider.provideDocumentSymbols(document);
  const point = symbols.find((symbol) => symbol.name === 'Point');
  const shape = symbols.find((symbol) => symbol.name === 'Shape');
  const counter = symbols.find((symbol) => symbol.name === 'Counter');
  const impl = symbols.find((symbol) => symbol.kind === SymbolKind.Object);

  assert.ok(point);
  assert.equal(point.kind, SymbolKind.Struct);
  assert.ok(point.range.start.line < point.selectionRange.start.line);
  assert.ok(point.range.end.line >= point.selectionRange.end.line);
  assert.ok(point.children.every((child) => child.kind === SymbolKind.Field));

  assert.ok(shape);
  assert.equal(shape.kind, SymbolKind.Enum);
  assert.ok(shape.children.every((child) => child.kind === SymbolKind.EnumMember));

  assert.ok(counter);
  assert.ok(counter.children.some((child) => child.name === 'next' && child.kind === SymbolKind.Method));

  assert.ok(impl);
  assert.ok(impl.children.some((child) => child.name === 'size' && child.kind === SymbolKind.Method));

  const all = [];
  const visit = (list) => {
    for (const symbol of list) {
      all.push(`${symbol.name}:${symbol.range.start.line}:${symbol.range.start.character}`);
      visit(symbol.children);
    }
  };
  visit(symbols);
  assert.equal(new Set(all).size, all.length);
});

test('completion provider applies syntactic context', () => {
  const registration = registrations.find((entry) => entry.type === 'completion');
  const provider = registration.provider;

  const importDoc = makeDocument('import ');
  const imports = provider.provideCompletionItems(importDoc, { line: 0, character: 7 });
  const importLabels = imports.map((item) => item.label);
  assert.ok(importLabels.includes('memory'));
  assert.ok(!importLabels.includes('function'));
  assert.equal(imports.find((item) => item.label === 'memory').kind, CompletionItemKind.Module);

  const memberDoc = makeDocument('memory.');
  const members = provider.provideCompletionItems(memberDoc, { line: 0, character: 7 });
  const memberLabels = members.map((item) => item.label);
  assert.ok(memberLabels.includes('allocate'));
  assert.ok(!memberLabels.includes('function'));

  const letDoc = makeDocument('let ');
  const types = provider.provideCompletionItems(letDoc, { line: 0, character: 4 });
  assert.ok(types.some((item) => item.label === 'int' && item.kind === CompletionItemKind.TypeParameter));
  assert.ok(!types.some((item) => item.label === 'function'));

  const declarationDoc = makeDocument('int function ');
  assert.deepEqual(
    provider.provideCompletionItems(declarationDoc, { line: 0, character: 13 }),
    []
  );
});

test('completion provider returns static keyword, type and built-in items', () => {
  const registration = registrations.find((entry) => entry.type === 'completion');
  assert.ok(registration);

  const items = registration.provider.provideCompletionItems();
  const labels = items.map((item) => item.label);

  assert.ok(labels.includes('function'));
  assert.ok(labels.includes('Result'));
  assert.ok(labels.includes('memory'));
  assert.ok(items.every((item) => typeof item.documentation === 'string'));
});

test('hover provider renders signatures and examples for members', () => {
  const registration = registrations.find((entry) => entry.type === 'hover');
  const document = makeDocument('memory.allocate<Cell>(4);');
  const hover = registration.provider.provideHover(document, { line: 0, character: 10 });

  assert.ok(hover);
  assert.match(hover.contents.value, /memory\.allocate/);
  assert.match(hover.contents.value, /Allocates memory/i);
  assert.match(hover.contents.value, /memory\.allocate<Cell>/);
  assert.equal(hover.range.start.character, 7);
  assert.equal(hover.range.end.character, 15);
});

test('definition and references stay inside the current document', () => {
  const provider = registrations.find((entry) => entry.type === 'definition').provider;
  const referenceProvider = registrations.find((entry) => entry.type === 'references').provider;
  const text = [
    'module demo;',
    'int function target() { return 1; }',
    'int function main() { return target(); }'
  ].join('\n');
  const document = makeDocument(text);
  const line = 2;
  const character = document.lineAt(line).text.indexOf('target') + 1;

  const definition = provider.provideDefinition(document, { line, character });
  assert.ok(definition);
  assert.equal(definition.range.start.line, 1);
  assert.equal(definition.range.start.character, 13);

  const references = referenceProvider.provideReferences(document, { line, character }, { includeDeclaration: false });
  assert.equal(references.length, 1);
  assert.equal(references[0].range.start.line, 2);

  const withDeclaration = referenceProvider.provideReferences(
    document,
    { line, character },
    { includeDeclaration: true }
  );
  assert.equal(withDeclaration.length, 2);
  assert.equal(withDeclaration[0].range.start.line, 1);

  assert.equal(provider.provideDefinition(makeDocument('unknown'), { line: 0, character: 2 }), undefined);
});

test('rename provider edits only the declaration and verified references', () => {
  const provider = registrations.find((entry) => entry.type === 'rename').provider;
  const text = [
    'module demo;',
    'int function target() { return 1; }',
    'int function main() { return target(); }'
  ].join('\n');
  const document = makeDocument(text);
  const line = 2;
  const character = document.lineAt(line).text.indexOf('target') + 1;

  const prepared = provider.prepareRename(document, { line, character });
  assert.ok(prepared);
  assert.equal(prepared.placeholder, 'target');

  const edit = provider.provideRenameEdits(document, { line, character }, 'compute');
  assert.equal(edit.edits.length, 2);
  assert.ok(edit.edits.every((entry) => entry.newText === 'compute'));
  assert.equal(edit.edits[0].range.start.line, 1);
  assert.equal(edit.edits[1].range.start.line, 2);

  assert.throws(
    () => provider.provideRenameEdits(document, { line, character }, 'int'),
    /reserved/i
  );
  assert.throws(
    () => provider.provideRenameEdits(document, { line, character }, 'not-valid'),
    /must start/i
  );
  assert.equal(provider.prepareRename(makeDocument('unknown'), { line: 0, character: 2 }), undefined);
});

test('hover provider uses bundled documentation only', () => {
  const registration = registrations.find((entry) => entry.type === 'hover');
  assert.ok(registration);

  const document = makeDocument('int function area(Shape s) {');
  const hover = registration.provider.provideHover(document, { line: 0, character: 6 });

  assert.ok(hover);
  assert.match(hover.contents.value, /function/);
  assert.match(hover.contents.value, /return type/i);
  assert.equal(hover.range.start.character, 4);
  assert.equal(hover.range.end.character, 12);

  assert.equal(
    registration.provider.provideHover(makeDocument('int unknown_word = 1;'), { line: 0, character: 6 }),
    undefined
  );
});

test('rapid edits invalidate cached analysis and never serve stale results', () => {
  const uri = { scheme: 'file', fsPath: 'file:///rapid.nrqba' };
  const document = makeVersionedDocument(
    ['module demo;', 'int function target() { return 1; }', 'int function main() { return target(); }'].join('\n'),
    { uri }
  );
  const definitionProvider = registrations.find((entry) => entry.type === 'definition').provider;
  const referenceProvider = registrations.find((entry) => entry.type === 'references').provider;
  const renameProvider = registrations.find((entry) => entry.type === 'rename').provider;

  workspaceHandlers.open(document);
  assert.equal(hasCachedDocument(document), true);
  const openedState = getDocumentAnalysis(document);
  assert.equal(peekDocumentAnalysis(document), openedState);

  for (let count = 1; count <= 8; count += 1) {
    const calls = Array.from({ length: count }, () => 'target()').join(' + ');
    const text = [
      'module demo;',
      'int function target() { return 1; }',
      'int function main() {',
      `    return ${calls};`,
      '}'
    ].join('\n');
    document.replaceText(text);
    workspaceHandlers.change({ document });

    const published = diagnosticCalls.at(-1);
    assert.equal(published.type, 'set');
    assert.equal(published.uri, uri);
    assert.deepEqual(published.diagnostics, []);

    const cached = getDocumentAnalysis(document);
    assert.notEqual(cached, openedState);
    assert.equal(cached.version, document.version);
    assert.equal(cached.index.text, text);

    const line = 3;
    const character = text.split('\n')[line].indexOf('target') + 1;
    const definition = definitionProvider.provideDefinition(document, { line, character });
    assert.ok(definition);
    assert.equal(definition.range.start.line, 1);
    assert.equal(definition.range.start.character, 13);
    assert.equal(getDocumentAnalysis(document), cached);

    const references = referenceProvider.provideReferences(
      document,
      { line, character },
      { includeDeclaration: true }
    );
    assert.equal(references.length, count + 1);
    assert.ok(references.every((location) => location.range.start.line === 1 || location.range.start.line === 3));
    assert.equal(getDocumentAnalysis(document), cached);

    const prepared = renameProvider.prepareRename(document, { line, character });
    assert.equal(prepared.placeholder, 'target');
    const edit = renameProvider.provideRenameEdits(document, { line, character }, 'renamed');
    assert.equal(edit.edits.length, count + 1);
    assert.ok(edit.edits.every((entry) => entry.newText === 'renamed'));
    assert.equal(getDocumentAnalysis(document), cached);
  }

  document.replaceText('module demo;\nstruct Broken {');
  workspaceHandlers.change({ document });
  assert.deepEqual(
    diagnosticCalls.at(-1).diagnostics.map((diagnostic) => diagnostic.code),
    ['NRQ1001']
  );
  const brokenState = getDocumentAnalysis(document);
  workspaceHandlers.save(document);
  assert.equal(getDocumentAnalysis(document), brokenState);
  assert.equal(diagnosticCalls.at(-1).type, 'set');
  assert.deepEqual(
    diagnosticCalls.at(-1).diagnostics.map((diagnostic) => diagnostic.code),
    ['NRQ1001']
  );
});

test('cached completion and outline reuse the current document analysis', () => {
  const uri = { scheme: 'file', fsPath: 'file:///cached-completion.nrqba' };
  const text = [
    'module completion_cache;',
    'import list;',
    'import "lib/std/math" as math_lib;',
    'struct Point { public int x; }',
    'class Counter { private int count; public int function next() { return self.count; } }',
    'int function main() {',
    '    let ',
    '}'
  ].join('\n');
  const document = makeVersionedDocument(text, { uri });
  const completionProvider = registrations.find((entry) => entry.type === 'completion').provider;
  const symbolProvider = registrations.find((entry) => entry.type === 'symbols').provider;

  workspaceHandlers.open(document);
  const cached = getDocumentAnalysis(document);

  const types = completionProvider.provideCompletionItems(document, { line: 6, character: 8 });
  const typeLabels = types.map((item) => item.label);
  assert.ok(typeLabels.includes('Point'));
  assert.ok(typeLabels.includes('Counter'));
  assert.ok(typeLabels.includes('int'));
  assert.equal(getDocumentAnalysis(document), cached);

  const imports = completionProvider.provideCompletionItems(document, { line: 1, character: 7 });
  const importLabels = imports.map((item) => item.label);
  assert.ok(importLabels.includes('memory'));
  assert.ok(importLabels.includes('list'));
  assert.ok(importLabels.includes('math_lib'));
  assert.equal(getDocumentAnalysis(document), cached);

  const selfLine = text.split('\n')[4];
  const selfCharacter = selfLine.indexOf('self.') + 'self.'.length;
  const members = completionProvider.provideCompletionItems(document, {
    line: 4,
    character: selfCharacter
  });
  const memberLabels = members.map((item) => item.label);
  assert.ok(memberLabels.includes('count'));
  assert.ok(memberLabels.includes('next'));
  assert.equal(getDocumentAnalysis(document), cached);

  const symbols = symbolProvider.provideDocumentSymbols(document);
  const names = symbols.map((symbol) => symbol.name);
  assert.ok(names.includes('Point'));
  assert.ok(names.includes('Counter'));
  assert.equal(getDocumentAnalysis(document), cached);
});

const MIXED_TEXT = [
  'module settings;',
  'public public int function value() { return 1; }',
  'int function dup() { return 1; }',
  'int function dup() { return 2; }',
  'int function main(int argc) { return self.value; }',
  'struct Broken {'
].join('\n');
const MIXED_CODES = ['NRQ1009', 'NRQ2001', 'NRQ2021', 'NRQ3001', 'NRQ1001'];

function withWorkspaceDocuments(documents, body) {
  workspaceDocuments.length = 0;
  workspaceDocuments.push(...documents);
  try {
    return body();
  } finally {
    workspaceDocuments.length = 0;
    resetDiagnosticSettings();
  }
}

test('diagnostic settings filter categories when opening and refreshing documents', () => {
  const openUri = { scheme: 'file', fsPath: 'file:///settings-open.nrqba' };
  const openDocument = makeDocument(MIXED_TEXT, { uri: openUri });
  const changeUri = { scheme: 'file', fsPath: 'file:///settings-change.nrqba' };
  const changeDocument = makeVersionedDocument(MIXED_TEXT, { uri: changeUri });

  withWorkspaceDocuments([], () => {
    try {
      configurationValues['diagnostics.structural'] = false;
      workspaceHandlers.open(openDocument);
      assert.deepEqual(
        diagnosticCalls.at(-1).diagnostics.map((diagnostic) => diagnostic.code),
        ['NRQ2001', 'NRQ2021', 'NRQ3001']
      );

      resetDiagnosticSettings();
      configurationValues['diagnostics.showInformation'] = false;
      workspaceHandlers.open(changeDocument);
      assert.deepEqual(
        diagnosticCalls.at(-1).diagnostics.map((diagnostic) => diagnostic.code),
        MIXED_CODES.filter((code) => code !== 'NRQ1009')
      );

      resetDiagnosticSettings();
      configurationValues['diagnostics.declaration'] = false;
      configurationValues['diagnostics.reference'] = false;
      workspaceHandlers.change({ document: changeDocument });
      assert.deepEqual(
        diagnosticCalls.at(-1).diagnostics.map((diagnostic) => diagnostic.code),
        ['NRQ1009', 'NRQ1001']
      );

      configurationValues['diagnostics.structural'] = false;
      workspaceHandlers.save(changeDocument);
      assert.deepEqual(diagnosticCalls.at(-1).diagnostics, []);
      assert.equal(diagnosticCalls.at(-1).type, 'set');
    } finally {
      workspaceHandlers.close(openDocument);
      workspaceHandlers.close(changeDocument);
    }
  });
});

test('disabled diagnostics delete stale problems without parsing or caching', () => {
  const uri = { scheme: 'file', fsPath: 'file:///settings-disabled.nrqba' };
  const document = makeVersionedDocument(MIXED_TEXT, { uri });

  withWorkspaceDocuments([document], () => {
    try {
      workspaceHandlers.open(document);
      assert.ok(diagnosticCollection.states.has(uri));
      assert.equal(hasCachedDocument(document), true);

      configurationValues['diagnostics.enabled'] = false;
      const before = diagnosticCalls.length;
      fireConfigurationChange('nirqoba.diagnostics.enabled');
      assert.equal(diagnosticCalls.length, before + 1);
      assert.equal(diagnosticCalls.at(-1).type, 'delete');
      assert.equal(diagnosticCalls.at(-1).uri, uri);
      assert.ok(!diagnosticCollection.states.has(uri));

      workspaceHandlers.close(document);
      document.replaceText(MIXED_TEXT);
      workspaceHandlers.open(document);
      assert.equal(diagnosticCalls.at(-1).type, 'delete');
      assert.equal(hasCachedDocument(document), false);
      assert.equal(peekDocumentAnalysis(document), undefined);

      configurationValues['diagnostics.enabled'] = true;
      fireConfigurationChange('nirqoba.diagnostics.enabled');
      assert.equal(diagnosticCalls.at(-1).type, 'set');
      assert.deepEqual(
        diagnosticCalls.at(-1).diagnostics.map((diagnostic) => diagnostic.code),
        MIXED_CODES
      );
      assert.equal(hasCachedDocument(document), true);
    } finally {
      workspaceHandlers.close(document);
    }
  });
});

test('configuration changes refresh open documents, reuse indexes and stay isolated', () => {
  const firstUri = { scheme: 'file', fsPath: 'file:///settings-first.nrqba' };
  const secondUri = { scheme: 'file', fsPath: 'file:///settings-second.nrqba' };
  const first = makeVersionedDocument(MIXED_TEXT, { uri: firstUri });
  const second = makeVersionedDocument('module second;\nstruct Broken {', { uri: secondUri });

  withWorkspaceDocuments([first, second], () => {
    try {
      workspaceHandlers.open(first);
      workspaceHandlers.open(second);
      const firstState = getDocumentAnalysis(first);
      const secondState = getDocumentAnalysis(second);
      assert.equal(diagnosticCollection.states.get(firstUri).length, 5);
      assert.deepEqual(
        diagnosticCollection.states.get(secondUri).map((diagnostic) => diagnostic.code),
        ['NRQ1001']
      );

      const beforeUnrelated = diagnosticCalls.length;
      fireConfigurationChange('editor.fontSize');
      fireConfigurationChange('nirqoba.otherSetting');
      assert.equal(diagnosticCalls.length, beforeUnrelated);
      assert.equal(getDocumentAnalysis(first), firstState);

      setDiagnosticSetting('structural', false);
      assert.equal(getDocumentAnalysis(first), firstState);
      assert.equal(getDocumentAnalysis(second), secondState);
      assert.deepEqual(
        diagnosticCollection.states.get(firstUri).map((diagnostic) => diagnostic.code),
        ['NRQ2001', 'NRQ2021', 'NRQ3001']
      );
      assert.deepEqual(diagnosticCollection.states.get(secondUri), []);

      setDiagnosticSetting('reference', false);
      assert.equal(getDocumentAnalysis(first), firstState);
      assert.deepEqual(
        diagnosticCollection.states.get(firstUri).map((diagnostic) => diagnostic.code),
        ['NRQ2001', 'NRQ2021']
      );
      assert.deepEqual(diagnosticCollection.states.get(secondUri), []);

      workspaceHandlers.close(first);
      assert.ok(!diagnosticCollection.states.has(firstUri));
      assert.equal(hasCachedDocument(first), false);
      assert.equal(hasCachedDocument(second), true);
      assert.equal(getDocumentAnalysis(second), secondState);

      setDiagnosticSetting('structural', true);
      setDiagnosticSetting('reference', true);
      assert.equal(getDocumentAnalysis(second), secondState);
      assert.deepEqual(
        diagnosticCollection.states.get(secondUri).map((diagnostic) => diagnostic.code),
        ['NRQ1001']
      );
    } finally {
      workspaceHandlers.close(first);
      workspaceHandlers.close(second);
    }
  });
});

function offsetInText(text, position) {
  let line = 0;
  let offset = 0;
  while (line < position.line && offset < text.length) {
    if (text.charCodeAt(offset) === 10) {
      line += 1;
    }
    offset += 1;
  }
  return Math.min(offset + position.character, text.length);
}

function applyWorkspaceEdits(text, edits) {
  const resolved = edits
    .map((edit) => ({
      start: offsetInText(text, edit.range.start),
      end: offsetInText(text, edit.range.end),
      newText: edit.newText
    }))
    .sort((left, right) => right.start - left.start);
  let result = text;
  for (const edit of resolved) {
    result = result.slice(0, edit.start) + edit.newText + result.slice(edit.end);
  }
  return result;
}

test('code action provider offers exact quick fixes linked to published diagnostics', () => {
  const provider = registrations.find((entry) => entry.type === 'codeActions').provider;
  const uri = { scheme: 'file', fsPath: 'file:///quickfix-linked.nrqba' };
  const text = 'module app;\npublic public int function value() { return 1; }';
  const document = makeDocument(text, { uri });

  workspaceHandlers.open(document);
  const published = diagnosticCollection.states.get(uri);
  assert.deepEqual(published.map((diagnostic) => diagnostic.code), ['NRQ1009']);

  const actions = provider.provideCodeActions(document, published[0].range, {
    diagnostics: published
  });
  assert.equal(actions.length, 1);
  assert.equal(actions[0].title, "Remove duplicate visibility modifier 'public'");
  assert.deepEqual(actions[0].kind, CodeActionKind.QuickFix);
  assert.deepEqual(actions[0].diagnostics, [published[0]]);
  assert.equal(actions[0].edit.edits.length, 1);
  assert.equal(actions[0].edit.edits[0].uri, uri);
  assert.equal(
    applyWorkspaceEdits(text, actions[0].edit.edits),
    'module app;\npublic int function value() { return 1; }'
  );
  workspaceHandlers.close(document);
});

test('code action provider returns actions for multiple diagnostics and falls back to cached ranges', () => {
  const provider = registrations.find((entry) => entry.type === 'codeActions').provider;
  const uri = { scheme: 'file', fsPath: 'file:///quickfix-multiple.nrqba' };
  const text = [
    'module app;',
    'public public int function value() { return 1; }',
    'owned shared ptr int p = nullptr;'
  ].join('\n');
  const document = makeDocument(text, { uri });

  workspaceHandlers.open(document);
  const published = diagnosticCollection.states.get(uri);
  assert.deepEqual(published.map((diagnostic) => diagnostic.code), ['NRQ1009', 'NRQ1017']);

  const range = new Range(0, 0, 2, 30);
  const actions = provider.provideCodeActions(document, range, { diagnostics: published });
  assert.deepEqual(actions.map((action) => action.title), [
    "Remove duplicate visibility modifier 'public'",
    "Remove conflicting ownership qualifier 'shared'"
  ]);
  assert.equal(
    applyWorkspaceEdits(text, actions[0].edit.edits),
    text.replace('public public', 'public')
  );
  assert.equal(
    applyWorkspaceEdits(text, actions[1].edit.edits),
    text.replace('shared ptr', 'ptr')
  );

  const fallback = provider.provideCodeActions(document, published[1].range, {
    diagnostics: []
  });
  assert.equal(fallback.length, 1);
  assert.equal(fallback[0].diagnostics, undefined);
  assert.equal(
    applyWorkspaceEdits(text, fallback[0].edit.edits),
    text.replace('shared ptr', 'ptr')
  );

  const none = provider.provideCodeActions(document, new Range(0, 0, 0, 5), {
    diagnostics: []
  });
  assert.deepEqual(none, []);
  workspaceHandlers.close(document);
});

test('code action provider filters context diagnostics to the requested range', () => {
  const provider = registrations.find((entry) => entry.type === 'codeActions').provider;
  const uri = { scheme: 'file', fsPath: 'file:///quickfix-range.nrqba' };
  const text = [
    'module app;',
    'public public int function value() { return 1; }',
    'owned shared ptr int p = nullptr;'
  ].join('\n');
  const document = makeDocument(text, { uri });

  workspaceHandlers.open(document);
  const published = diagnosticCollection.states.get(uri);
  assert.deepEqual(published.map((diagnostic) => diagnostic.code), ['NRQ1009', 'NRQ1017']);
  const [visibilityDiagnostic, ownershipDiagnostic] = published;
  assert.ok(visibilityDiagnostic.range.start.line !== ownershipDiagnostic.range.start.line);

  const firstOnly = provider.provideCodeActions(
    document,
    visibilityDiagnostic.range,
    { diagnostics: published }
  );
  assert.deepEqual(firstOnly.map((action) => action.title), [
    "Remove duplicate visibility modifier 'public'"
  ]);
  assert.deepEqual(firstOnly[0].diagnostics, [visibilityDiagnostic]);

  const secondOnly = provider.provideCodeActions(
    document,
    ownershipDiagnostic.range,
    { diagnostics: published }
  );
  assert.deepEqual(secondOnly.map((action) => action.title), [
    "Remove conflicting ownership qualifier 'shared'"
  ]);
  assert.deepEqual(secondOnly[0].diagnostics, [ownershipDiagnostic]);

  const outside = provider.provideCodeActions(document, new Range(0, 0, 0, 6), {
    diagnostics: published
  });
  assert.deepEqual(outside, []);

  const partial = provider.provideCodeActions(
    document,
    new Range(1, 0, 1, 10),
    { diagnostics: published }
  );
  assert.deepEqual(partial.map((action) => action.title), [
    "Remove duplicate visibility modifier 'public'"
  ]);

  workspaceHandlers.close(document);
});

test('code action provider skips non-Nirqoba, disabled and unsupported diagnostics', () => {
  const provider = registrations.find((entry) => entry.type === 'codeActions').provider;
  const other = makeDocument('module app;\npublic public int x = 1;', {
    languageId: 'plaintext',
    uri: { scheme: 'file', fsPath: 'file:///quickfix-other.txt' }
  });
  assert.deepEqual(provider.provideCodeActions(other, new Range(0, 0, 1, 20), { diagnostics: [] }), []);

  const uri = { scheme: 'file', fsPath: 'file:///quickfix-disabled.nrqba' };
  const text = 'module app;\nint function dup() { return 1; }\nint function dup() { return 2; }';
  const document = makeDocument(text, { uri });
  workspaceHandlers.open(document);
  const duplicateDiagnostic = diagnosticCollection.states.get(uri)[0];
  assert.equal(duplicateDiagnostic.code, 'NRQ2001');
  assert.deepEqual(
    provider.provideCodeActions(document, duplicateDiagnostic.range, {
      diagnostics: [duplicateDiagnostic]
    }),
    []
  );

  const visibilityText = 'module app;\npublic public int function value() { return 1; }';
  const visibilityUri = { scheme: 'file', fsPath: 'file:///quickfix-disabled-visible.nrqba' };
  const visibilityDocument = makeDocument(visibilityText, { uri: visibilityUri });
  workspaceHandlers.open(visibilityDocument);
  const visibilityDiagnostic = diagnosticCollection.states.get(visibilityUri)[0];
  try {
    configurationValues['diagnostics.enabled'] = false;
    assert.deepEqual(
      provider.provideCodeActions(visibilityDocument, visibilityDiagnostic.range, {
        diagnostics: [visibilityDiagnostic]
      }),
      []
    );
  } finally {
    configurationValues['diagnostics.enabled'] = true;
    workspaceHandlers.close(document);
    workspaceHandlers.close(visibilityDocument);
  }
});

test('quick fix availability refreshes after edits without stale actions', () => {
  const provider = registrations.find((entry) => entry.type === 'codeActions').provider;
  const uri = { scheme: 'file', fsPath: 'file:///quickfix-refresh.nrqba' };
  const broken = 'module app;\npublic public int function value() { return 1; }';
  const fixed = 'module app;\npublic int function value() { return 1; }';
  const document = makeVersionedDocument(broken, { uri });

  workspaceHandlers.open(document);
  const before = diagnosticCollection.states.get(uri)[0];
  const actionsBefore = provider.provideCodeActions(document, before.range, {
    diagnostics: [before]
  });
  assert.equal(actionsBefore.length, 1);

  document.replaceText(fixed);
  workspaceHandlers.change({ document });
  assert.deepEqual(diagnosticCollection.states.get(uri), []);
  assert.deepEqual(provider.provideCodeActions(document, before.range, { diagnostics: [] }), []);

  document.replaceText('module app;\nint function missing { return 1; }');
  workspaceHandlers.change({ document });
  const missing = diagnosticCollection.states.get(uri);
  assert.deepEqual(missing.map((diagnostic) => diagnostic.code), ['NRQ1012']);
  const actionsAfter = provider.provideCodeActions(document, missing[0].range, {
    diagnostics: missing
  });
  assert.equal(actionsAfter.length, 1);
  assert.equal(actionsAfter[0].title, "Add missing parameter list '()'");
  assert.equal(
    applyWorkspaceEdits(document.getText(), actionsAfter[0].edit.edits),
    'module app;\nint function missing() { return 1; }'
  );
  workspaceHandlers.close(document);
});

test('applying a code action edit refreshes diagnostics for that document only', () => {
  const provider = registrations.find((entry) => entry.type === 'codeActions').provider;
  const firstUri = { scheme: 'file', fsPath: 'file:///quickfix-apply-first.nrqba' };
  const secondUri = { scheme: 'file', fsPath: 'file:///quickfix-apply-second.nrqba' };
  const brokenText = [
    'module first;',
    'void function f() {',
    '    public let int hidden = 1;',
    '}'
  ].join('\n');
  const fixedText = [
    'module first;',
    'void function f() {',
    '    let int hidden = 1;',
    '}'
  ].join('\n');
  const secondText = [
    'module second;',
    'void function g() {',
    '    owned borrow;',
    '}'
  ].join('\n');
  const first = makeVersionedDocument(brokenText, { uri: firstUri });
  const second = makeVersionedDocument(secondText, { uri: secondUri });

  withWorkspaceDocuments([first, second], () => {
    try {
      workspaceHandlers.open(first);
      workspaceHandlers.open(second);
      const firstState = getDocumentAnalysis(first);
      const secondState = getDocumentAnalysis(second);
      const firstPublished = diagnosticCollection.states.get(firstUri);
      const secondPublished = diagnosticCollection.states.get(secondUri);
      assert.deepEqual(firstPublished.map((diagnostic) => diagnostic.code), ['NRQ2014']);
      assert.deepEqual(
        secondPublished.map((diagnostic) => diagnostic.code),
        ['NRQ1016', 'NRQ1017']
      );

      const firstActions = provider.provideCodeActions(first, firstPublished[0].range, {
        diagnostics: firstPublished
      });
      assert.equal(firstActions.length, 1);
      assert.equal(firstActions[0].title, "Remove visibility modifier 'public'");
      assert.equal(firstActions[0].edit.edits.length, 1);
      assert.equal(firstActions[0].edit.edits[0].uri, firstUri);
      const applied = applyWorkspaceEdits(brokenText, firstActions[0].edit.edits);
      assert.equal(applied, fixedText);

      first.replaceText(applied);
      workspaceHandlers.change({ document: first });
      assert.deepEqual(diagnosticCollection.states.get(firstUri), []);
      assert.notEqual(getDocumentAnalysis(first), firstState);
      assert.equal(getDocumentAnalysis(second), secondState);
      assert.equal(diagnosticCollection.states.get(secondUri), secondPublished);
      assert.deepEqual(
        provider.provideCodeActions(first, firstPublished[0].range, { diagnostics: [] }),
        []
      );
      assert.deepEqual(
        provider.provideCodeActions(first, firstPublished[0].range, {
          diagnostics: firstPublished
        }),
        []
      );

      const secondActions = provider.provideCodeActions(second, secondPublished[1].range, {
        diagnostics: secondPublished
      });
      assert.equal(secondActions.length, 1);
      assert.equal(secondActions[0].title, "Remove conflicting ownership qualifier 'borrow'");
      assert.equal(
        applyWorkspaceEdits(secondText, secondActions[0].edit.edits),
        'module second;\nvoid function g() {\n    owned;\n}'
      );
    } finally {
      workspaceHandlers.close(first);
      workspaceHandlers.close(second);
    }
  });
});

test('code actions follow live diagnostic setting changes without stale results', () => {
  const provider = registrations.find((entry) => entry.type === 'codeActions').provider;
  const uri = { scheme: 'file', fsPath: 'file:///quickfix-config.nrqba' };
  const text = [
    'module config;',
    'public public int function value() { return 1; }',
    'int function dup() { return 1; }',
    'int function dup() { return 2; }'
  ].join('\n');
  const document = makeVersionedDocument(text, { uri });

  withWorkspaceDocuments([document], () => {
    try {
      workspaceHandlers.open(document);
      const initial = diagnosticCollection.states.get(uri);
      assert.deepEqual(
        initial.map((diagnostic) => diagnostic.code),
        ['NRQ1009', 'NRQ2001']
      );
      const visibilityRange = initial.find((entry) => entry.code === 'NRQ1009').range;
      const duplicateRange = initial.find((entry) => entry.code === 'NRQ2001').range;
      const actionsFor = (diagnostics) =>
        provider
          .provideCodeActions(document, visibilityRange, { diagnostics })
          .map((action) => action.title);

      assert.deepEqual(actionsFor(initial), [
        "Remove duplicate visibility modifier 'public'"
      ]);
      assert.deepEqual(
        provider.provideCodeActions(document, duplicateRange, { diagnostics: initial }),
        []
      );

      setDiagnosticSetting('showInformation', false);
      assert.deepEqual(
        diagnosticCollection.states.get(uri).map((diagnostic) => diagnostic.code),
        ['NRQ2001']
      );
      assert.deepEqual(
        provider.provideCodeActions(document, visibilityRange, { diagnostics: [] }),
        []
      );
      assert.deepEqual(
        provider.provideCodeActions(document, visibilityRange, {
          diagnostics: [initial.find((entry) => entry.code === 'NRQ1009')]
        }),
        []
      );

      setDiagnosticSetting('showInformation', true);
      setDiagnosticSetting('structural', false);
      assert.deepEqual(
        diagnosticCollection.states.get(uri).map((diagnostic) => diagnostic.code),
        ['NRQ2001']
      );
      assert.deepEqual(actionsFor(diagnosticCollection.states.get(uri)), []);
      assert.deepEqual(
        provider.provideCodeActions(document, visibilityRange, {
          diagnostics: [initial.find((entry) => entry.code === 'NRQ1009')]
        }),
        []
      );

      setDiagnosticSetting('structural', true);
      assert.deepEqual(actionsFor(diagnosticCollection.states.get(uri)), [
        "Remove duplicate visibility modifier 'public'"
      ]);

      configurationValues['diagnostics.enabled'] = false;
      fireConfigurationChange('nirqoba.diagnostics.enabled');
      assert.deepEqual(
        provider.provideCodeActions(document, visibilityRange, {
          diagnostics: [initial.find((entry) => entry.code === 'NRQ1009')]
        }),
        []
      );
      assert.ok(!diagnosticCollection.states.has(uri));

      configurationValues['diagnostics.enabled'] = true;
      fireConfigurationChange('nirqoba.diagnostics.enabled');
      assert.deepEqual(actionsFor(diagnosticCollection.states.get(uri)), [
        "Remove duplicate visibility modifier 'public'"
      ]);
    } finally {
      resetDiagnosticSettings();
      workspaceHandlers.close(document);
    }
  });
});

test('closed documents release their cache state and reopen fresh', () => {
  const uri = { scheme: 'file', fsPath: 'file:///closed-cache.nrqba' };
  const document = makeVersionedDocument(
    'module demo;\nint function old_name() { return 1; }',
    { uri }
  );
  const definitionProvider = registrations.find((entry) => entry.type === 'definition').provider;

  workspaceHandlers.open(document);
  assert.equal(hasCachedDocument(document), true);
  const firstDefinition = definitionProvider.provideDefinition(document, {
    line: 1,
    character: 14
  });
  assert.equal(firstDefinition.range.start.line, 1);

  workspaceHandlers.close(document);
  assert.equal(hasCachedDocument(document), false);
  assert.equal(peekDocumentAnalysis(document), undefined);
  assert.ok(!diagnosticCollection.states.has(uri));

  document.replaceText([
    'module demo;',
    'int function fresh_name() { return 2; }',
    'int function main() { return fresh_name(); }'
  ].join('\n'));
  workspaceHandlers.open(document);
  assert.equal(hasCachedDocument(document), true);
  assert.deepEqual(diagnosticCalls.at(-1).diagnostics, []);
  const callLine = document.lineAt(2).text;
  const secondDefinition = definitionProvider.provideDefinition(document, {
    line: 2,
    character: callLine.indexOf('fresh_name') + 1
  });
  assert.ok(secondDefinition);
  assert.equal(secondDefinition.range.start.line, 1);
  assert.equal(secondDefinition.range.start.character, 13);
  assert.equal(
    definitionProvider.provideDefinition(document, { line: 1, character: 14 }).range.start.line,
    1
  );
});

test('document symbol provider handles deeply nested declarations iteratively', () => {
  const registration = registrations.find((entry) => entry.type === 'symbols');
  const depth = 2000;
  const lines = ['module deep;'];
  for (let level = 0; level < depth; level += 1) {
    lines.push(`struct S${level} {`);
  }
  lines.push('public int value;');
  for (let level = 0; level < depth; level += 1) {
    lines.push('}');
  }

  let symbols;
  assert.doesNotThrow(() => {
    symbols = registration.provider.provideDocumentSymbols(makeDocument(lines.join('\n')));
  });
  const root = symbols.find((symbol) => symbol.name === 'S0');
  assert.ok(root);
  let current = root;
  for (let level = 1; level < depth; level += 1) {
    current = current.children[0];
    assert.equal(current.name, `S${level}`);
  }
  assert.ok(current.children.some((child) => child.name === 'value'));
});
