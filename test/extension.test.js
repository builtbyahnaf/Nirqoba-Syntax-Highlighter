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

class Position {
  constructor(line, character) {
    this.line = line;
    this.character = character;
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
  Position,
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
      if (!(position instanceof Position)) {
        throw new Error('Invalid argument');
      }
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
      if (!(position instanceof Position)) {
        throw new Error('Invalid argument');
      }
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

const EDITOR_FIXTURE_DIR = path.join(__dirname, 'fixtures', 'editor');
const SHOWCASE_TEXT = fs.readFileSync(path.join(EDITOR_FIXTURE_DIR, 'editor_showcase.nrqba'), 'utf8');

test('semantic tokens provider encodes cached analysis and respects the enable setting', () => {
  const registration = registrations.find((entry) => entry.type === 'semanticTokens');
  assert.ok(registration);
  assert.deepEqual(registration.legend, {
    tokenTypes: [
      'namespace',
      'type',
      'class',
      'enum',
      'interface',
      'struct',
      'typeParameter',
      'parameter',
      'variable',
      'property',
      'enumMember',
      'function',
      'method'
    ],
    tokenModifiers: ['declaration', 'readonly', 'static', 'defaultLibrary']
  });
  const provider = registration.provider;
  const emitter = provider.emitter;
  assert.equal(provider.onDidChangeDocumentSemanticTokens, emitter.event);

  const document = makeDocument(SHOWCASE_TEXT, {
    uri: { scheme: 'file', fsPath: 'file:///semantic-showcase.nrqba' }
  });
  const tokens = provider.provideDocumentSemanticTokens(document);
  assert.ok(tokens instanceof SemanticTokens);
  assert.ok(tokens.data instanceof Uint32Array);
  assert.equal(tokens.data.length, 46 * 5);
  assert.equal(hasCachedDocument(document), true);

  configurationValues['semanticHighlighting.enabled'] = false;
  try {
    const disabled = makeDocument(SHOWCASE_TEXT, {
      uri: { scheme: 'file', fsPath: 'file:///semantic-disabled.nrqba' }
    });
    const plain = makeDocument(SHOWCASE_TEXT, {
      languageId: 'plaintext',
      uri: { scheme: 'file', fsPath: 'file:///semantic-disabled.txt' }
    });
    const before = emitter.fireCount;

    assert.equal(provider.provideDocumentSemanticTokens(disabled), undefined);
    assert.equal(provider.provideDocumentSemanticTokens(plain), undefined);
    assert.equal(hasCachedDocument(disabled), false);
    assert.equal(hasCachedDocument(plain), false);
    assert.equal(peekDocumentAnalysis(disabled), undefined);

    fireConfigurationChange('nirqoba.semanticHighlighting.enabled');
    assert.equal(emitter.fireCount, before + 1);

    workspaceHandlers.change({ document: disabled });
    workspaceHandlers.change({ document: plain });
    assert.equal(emitter.fireCount, before + 1);
    workspaceHandlers.close(disabled);
  } finally {
    configurationValues['semanticHighlighting.enabled'] = true;
  }
  assert.equal(hasCachedDocument(document), true);
});

test('semantic token changes fire for Nirqoba edits and drop stale results after close', () => {
  const provider = registrations.find((entry) => entry.type === 'semanticTokens').provider;
  const emitter = provider.emitter;
  const uri = { scheme: 'file', fsPath: 'file:///semantic-rapid.nrqba' };
  const document = makeVersionedDocument(SHOWCASE_TEXT, { uri });

  try {
    workspaceHandlers.open(document);
    const before = emitter.fireCount;
    workspaceHandlers.change({ document });
    assert.equal(emitter.fireCount, before + 1);

    const fullTokens = provider.provideDocumentSemanticTokens(document);
    assert.equal(fullTokens.data.length, 46 * 5);

    const tiny = 'module tiny;\n';
    document.replaceText(tiny);
    workspaceHandlers.change({ document });
    assert.equal(emitter.fireCount, before + 2);

    const tinyTokens = provider.provideDocumentSemanticTokens(document);
    assert.ok(tinyTokens.data.length > 0);
    assert.ok(tinyTokens.data.length < fullTokens.data.length);

    const plain = makeDocument('module other;\n', {
      languageId: 'plaintext',
      uri: { scheme: 'file', fsPath: 'file:///semantic-rapid.txt' }
    });
    workspaceHandlers.change({ document: plain });
    assert.equal(emitter.fireCount, before + 2);
  } finally {
    workspaceHandlers.close(document);
  }
  assert.equal(hasCachedDocument(document), false);
  assert.equal(peekDocumentAnalysis(document), undefined);
});

test('formatting provider honors the fixture snapshot, EOL and live settings', () => {
  const provider = registrations.find((entry) => entry.type === 'formatting').provider;
  const source = fs.readFileSync(path.join(EDITOR_FIXTURE_DIR, 'editor_formatting.nrqba'), 'utf8');
  const expected = fs.readFileSync(
    path.join(EDITOR_FIXTURE_DIR, 'editor_formatting.expected.nrqba'),
    'utf8'
  );
  const document = makeDocument(source, {
    uri: { scheme: 'file', fsPath: 'file:///formatting.nrqba' }
  });

  const edits = provider.provideDocumentFormattingEdits(document, { insertSpaces: true, tabSize: 4 }, {});
  assert.equal(edits.length, 1);
  assert.deepEqual(edits[0].range.start, { line: 0, character: 0 });
  assert.equal(edits[0].range.end.line, source.split(/\r?\n/).length - 1);
  assert.equal(edits[0].newText, expected);
  assert.equal(applyWorkspaceEdits(source, edits), expected);

  assert.deepEqual(
    provider.provideDocumentFormattingEdits(makeDocument(expected), {}, {}),
    []
  );
  assert.deepEqual(
    provider.provideDocumentFormattingEdits(
      makeDocument(source, { languageId: 'plaintext' }),
      {},
      {}
    ),
    []
  );

  const unsafe = 'module m;\nint function f() {\n    return 1;\n';
  assert.deepEqual(provider.provideDocumentFormattingEdits(makeDocument(unsafe), {}, {}), []);

  const crlf = 'module m;\r\nint function f(){\r\nreturn 1;\r\n}\r\n';
  const crlfEdits = provider.provideDocumentFormattingEdits(makeDocument(crlf), {}, {});
  assert.equal(crlfEdits.length, 1);
  assert.equal(crlfEdits[0].newText, 'module m;\r\nint function f() {\r\n    return 1;\r\n}\r\n');
  assert.equal(crlfEdits[0].newText.replace(/\r\n/g, '').includes('\n'), false);

  const simple = 'int function f(){\nreturn 1;\n}';
  try {
    configurationValues['format.indentWidth'] = 99;
    const wide = provider.provideDocumentFormattingEdits(makeDocument(simple), {}, {});
    assert.equal(wide[0].newText, 'int function f() {\n        return 1;\n}');

    configurationValues['format.indentWidth'] = 2;
    const narrow = provider.provideDocumentFormattingEdits(makeDocument(simple), {}, {});
    assert.equal(narrow[0].newText, 'int function f() {\n  return 1;\n}');

    configurationValues['format.indentWidth'] = 4;
    configurationValues['format.useTabs'] = true;
    const tabs = provider.provideDocumentFormattingEdits(makeDocument(simple), {}, {});
    assert.equal(tabs[0].newText, 'int function f() {\n\treturn 1;\n}');
  } finally {
    configurationValues['format.indentWidth'] = 4;
    configurationValues['format.useTabs'] = false;
  }
});

test('range formatting provider edits only requested lines and preserves safety', () => {
  const provider = registrations.find((entry) => entry.type === 'rangeFormatting').provider;
  const lines = [
    'module m;',
    'int function a(){',
    'return 1;',
    '}',
    'int function b(){',
    'if(true){',
    'return 2;',
    '  }',
    'return 3;',
    '}',
    'int function c(){',
    'return 4;',
    '}'
  ];
  const text = lines.join('\n');
  const document = makeDocument(text, {
    uri: { scheme: 'file', fsPath: 'file:///range.nrqba' }
  });

  const edits = provider.provideDocumentRangeFormattingEdits(document, new Range(4, 0, 7, 0), {}, {});
  assert.deepEqual(edits.map((edit) => edit.range.start.line), [4, 5, 6]);
  assert.deepEqual(edits.map((edit) => edit.newText), [
    'int function b() {',
    '    if (true) {',
    '        return 2;'
  ]);
  for (const edit of edits) {
    const line = edit.range.start.line;
    assert.equal(edit.range.start.character, 0);
    assert.equal(edit.range.end.character, lines[line].length);
  }
  const applied = applyWorkspaceEdits(text, edits).split('\n');
  assert.equal(applied[4], 'int function b() {');
  assert.equal(applied[5], '    if (true) {');
  assert.equal(applied[6], '        return 2;');
  for (const line of [0, 1, 2, 3, 7, 8, 9, 10, 11, 12]) {
    assert.equal(applied[line], lines[line], `line ${line} stays untouched`);
  }

  const exclusive = provider.provideDocumentRangeFormattingEdits(
    document,
    new Range(4, 0, 6, 0),
    {},
    {}
  );
  assert.deepEqual(exclusive.map((edit) => edit.range.start.line), [4, 5]);

  assert.deepEqual(
    provider.provideDocumentRangeFormattingEdits(document, undefined, {}, {}),
    []
  );
  assert.deepEqual(
    provider.provideDocumentRangeFormattingEdits(document, new Range(90, 0, 95, 0), {}, {}),
    []
  );
  assert.deepEqual(
    provider.provideDocumentRangeFormattingEdits(
      makeDocument(text, { languageId: 'plaintext' }),
      new Range(4, 0, 7, 0),
      {},
      {}
    ),
    []
  );
  const unsafe = 'module m;\nint function f(){\nreturn 1;\n';
  assert.deepEqual(
    provider.provideDocumentRangeFormattingEdits(makeDocument(unsafe), new Range(0, 0, 2, 0), {}, {}),
    []
  );
});

test('on-type formatting provider reacts to braces and newlines only', () => {
  const registration = registrations.find((entry) => entry.type === 'onTypeFormatting');
  assert.deepEqual(registration.triggerCharacters, ['}', '\n']);
  const provider = registration.provider;
  const text = 'int function f() {\n    if (true) {\nreturn 1;\n}\n}';
  const document = makeDocument(text, {
    uri: { scheme: 'file', fsPath: 'file:///on-type.nrqba' }
  });

  const brace = provider.provideOnTypeFormattingEdits(document, { line: 3, character: 0 }, '}', {}, {});
  assert.deepEqual(brace, [
    { range: new Range(3, 0, 3, 1), newText: '    }' }
  ]);
  const newline = provider.provideOnTypeFormattingEdits(document, { line: 3, character: 0 }, '\n', {}, {});
  assert.deepEqual(newline, brace);

  const inner = provider.provideOnTypeFormattingEdits(document, { line: 2, character: 0 }, '}', {}, {});
  assert.equal(inner.length, 1);
  assert.deepEqual(inner[0].range, new Range(2, 0, 2, 9));
  assert.equal(inner[0].newText, '        return 1;');

  assert.deepEqual(
    provider.provideOnTypeFormattingEdits(document, { line: 3, character: 0 }, ';', {}, {}),
    []
  );
  assert.deepEqual(
    provider.provideOnTypeFormattingEdits(document, { line: 3, character: 0 }, 'x', {}, {}),
    []
  );
  assert.deepEqual(
    provider.provideOnTypeFormattingEdits(
      makeDocument(text, { languageId: 'plaintext' }),
      { line: 3, character: 0 },
      '}',
      {},
      {}
    ),
    []
  );
  assert.deepEqual(
    provider.provideOnTypeFormattingEdits(
      makeDocument('module m;\nint function f() {\nreturn 1;\n'),
      { line: 2, character: 0 },
      '\n',
      {},
      {}
    ),
    []
  );

  try {
    configurationValues['format.useTabs'] = true;
    assert.deepEqual(
      provider.provideOnTypeFormattingEdits(document, { line: 3, character: 0 }, '}', {}, {}),
      [{ range: new Range(3, 0, 3, 1), newText: '\t}' }]
    );
  } finally {
    configurationValues['format.useTabs'] = false;
  }
});

test('signature help provider returns verified signatures and honors boundaries', () => {
  const registration = registrations.find((entry) => entry.type === 'signatureHelp');
  assert.deepEqual(registration.metadata, {
    triggerCharacters: ['(', ','],
    retriggerCharacters: [',']
  });
  const provider = registration.provider;
  const lines = SHOWCASE_TEXT.split('\n');
  const document = makeDocument(SHOWCASE_TEXT, {
    uri: { scheme: 'file', fsPath: 'file:///signature.nrqba' }
  });

  const combineLine = 34;
  const combineCharacter = lines[combineLine].indexOf('combine(10, ') + 'combine(10, '.length;
  const help = provider.provideSignatureHelp(document, {
    line: combineLine,
    character: combineCharacter
  });
  assert.ok(help instanceof SignatureHelp);
  assert.equal(help.activeSignature, 0);
  assert.equal(help.activeParameter, 1);
  assert.equal(help.signatures.length, 1);
  assert.ok(help.signatures[0] instanceof SignatureInformation);
  assert.equal(help.signatures[0].label, 'int function combine(int left, int right)');
  assert.equal(help.signatures[0].documentation, undefined);
  assert.ok(help.signatures[0].parameters.every((parameter) => parameter instanceof ParameterInformation));
  assert.deepEqual(
    help.signatures[0].parameters.map((parameter) => parameter.label),
    ['int left', 'int right']
  );

  const itemLine = 35;
  const itemCharacter = lines[itemLine].indexOf('item.current(') + 'item.current('.length;
  const itemHelp = provider.provideSignatureHelp(document, {
    line: itemLine,
    character: itemCharacter
  });
  assert.ok(itemHelp instanceof SignatureHelp);
  assert.equal(itemHelp.signatures[0].label, 'public int function current()');
  assert.deepEqual(itemHelp.signatures[0].parameters, []);

  const printText = 'module p;\nint function main() {\n    let int n = print(\n}\n';
  const printLine = printText.split('\n')[2];
  const printHelp = provider.provideSignatureHelp(
    makeDocument(printText),
    { line: 2, character: printLine.indexOf('print(') + 'print('.length }
  );
  assert.ok(printHelp);
  assert.equal(printHelp.signatures[0].label, 'print(value);');
  assert.equal(
    printHelp.signatures[0].documentation,
    'Built-in output function for scalars, booleans, characters and strings.'
  );
  assert.equal(printHelp.activeParameter, 0);

  assert.equal(
    provider.provideSignatureHelp(
      makeDocument('let int x = print(\n', { languageId: 'plaintext' }),
      { line: 0, character: 17 }
    ),
    undefined
  );
  assert.equal(
    provider.provideSignatureHelp(document, { line: 0, character: 0 }),
    undefined
  );
});

test('folding and selection range providers follow real structure and invalidate on edits', () => {
  const foldingProvider = registrations.find((entry) => entry.type === 'folding').provider;
  const selectionProvider = registrations.find((entry) => entry.type === 'selectionRanges').provider;
  const { buildSymbolIndex } = require('../src/symbolIndex');
  const { chainForOffset } = require('../src/selectionRanges');
  const document = makeDocument(SHOWCASE_TEXT, {
    uri: { scheme: 'file', fsPath: 'file:///structure-ranges.nrqba' }
  });

  const ranges = foldingProvider.provideFoldingRanges(document);
  assert.equal(ranges.length, 7);
  assert.ok(ranges.every((range) => range instanceof FoldingRange));
  assert.deepEqual(
    ranges.map((range) => ({ start: range.start, end: range.end })),
    [
      { start: 2, end: 3 },
      { start: 6, end: 18 },
      { start: 10, end: 13 },
      { start: 15, end: 17 },
      { start: 20, end: 21 },
      { start: 22, end: 30 },
      { start: 32, end: 36 }
    ]
  );
  assert.deepEqual(
    foldingProvider.provideFoldingRanges(makeDocument(SHOWCASE_TEXT, { languageId: 'plaintext' })),
    []
  );

  const lines = SHOWCASE_TEXT.split('\n');
  const positions = [{ line: 0, character: 2 }, { line: 32, character: 4 }];
  const selection = selectionProvider.provideSelectionRanges(document, positions);
  assert.equal(selection.length, 2);
  assert.ok(selection.every((node) => node instanceof SelectionRange));

  const index = buildSymbolIndex(SHOWCASE_TEXT);
  const chainToRanges = (node) => {
    const collected = [];
    for (let cursor = node; cursor; cursor = cursor.parent) {
      assert.ok(cursor.range instanceof Range);
      collected.push({
        start: { line: cursor.range.start.line, character: cursor.range.start.character },
        end: { line: cursor.range.end.line, character: cursor.range.end.character }
      });
    }
    return collected;
  };
  const offsets = [0, 0];
  for (const position of positions) {
    let offset = 0;
    for (let line = 0; line < position.line; line += 1) {
      offset += lines[line].length + 1;
    }
    offset += position.character;
    offsets[position === positions[0] ? 0 : 1] = offset;
  }
  assert.deepEqual(chainToRanges(selection[0]), chainForOffset(index, offsets[0]));
  assert.deepEqual(chainToRanges(selection[1]), chainForOffset(index, offsets[1]));
  assert.deepEqual(chainToRanges(selection[1]).at(-1), {
    start: { line: 0, character: 0 },
    end: { line: lines.length - 1, character: lines[lines.length - 1].length }
  });

  assert.deepEqual(selectionProvider.provideSelectionRanges(document, []), []);
  assert.deepEqual(
    selectionProvider.provideSelectionRanges(makeDocument(SHOWCASE_TEXT, { languageId: 'plaintext' }), positions),
    []
  );
  assert.deepEqual(selectionProvider.provideSelectionRanges(document, undefined), []);

  const malformed = fs.readFileSync(path.join(EDITOR_FIXTURE_DIR, 'editor_malformed.nrqba'), 'utf8');
  const malformedDoc = makeDocument(malformed);
  const malformedFolding = foldingProvider.provideFoldingRanges(malformedDoc);
  const malformedLineCount = malformed.split('\n').length;
  for (const range of malformedFolding) {
    assert.ok(range.start >= 0 && range.end > range.start && range.end < malformedLineCount);
  }
  const malformedSelection = selectionProvider.provideSelectionRanges(malformedDoc, [
    { line: 0, character: 0 },
    { line: malformedLineCount - 1, character: 0 }
  ]);
  assert.equal(malformedSelection.length, 2);
  assert.ok(malformedSelection.every((node) => node instanceof SelectionRange));

  const uri = { scheme: 'file', fsPath: 'file:///structure-ranges-versioned.nrqba' };
  const versioned = makeVersionedDocument(SHOWCASE_TEXT, { uri });
  try {
    workspaceHandlers.open(versioned);
    assert.equal(foldingProvider.provideFoldingRanges(versioned).length, 7);
    versioned.replaceText('module m;\nint function f() {\n    return 1;\n}\n');
    workspaceHandlers.change({ document: versioned });
    assert.deepEqual(
      foldingProvider.provideFoldingRanges(versioned).map((range) => ({ start: range.start, end: range.end })),
      [{ start: 1, end: 3 }]
    );
    const changedSelection = selectionProvider.provideSelectionRanges(versioned, [
      { line: 2, character: 5 }
    ]);
    assert.equal(changedSelection.length, 1);
    assert.deepEqual(chainToRanges(changedSelection[0]).at(-1), {
      start: { line: 0, character: 0 },
      end: { line: 4, character: 0 }
    });
  } finally {
    workspaceHandlers.close(versioned);
  }
  assert.equal(hasCachedDocument(versioned), false);
});

test('completion provider offers scope-aware locals, generics, self and type members', () => {
  const provider = registrations.find((entry) => entry.type === 'completion').provider;
  const lines = [
    'module completion_scope;',
    'struct Box<T> {',
    '    public T value;',
    '    public T function get() {',
    '        let T copy = self.value;',
    '        return copy;',
    '    }',
    '}',
    'int function main() {',
    '    let Box<int> box = Box { value: 1 };',
    '    let '
  ];
  const text = lines.join('\n');
  const document = makeDocument(text);

  const typeItems = provider.provideCompletionItems(document, { line: 10, character: 8 });
  const typeLabels = typeItems.map((item) => item.label);
  assert.ok(typeLabels.includes('Box'));
  assert.ok(typeLabels.includes('int'));
  assert.ok(!typeLabels.includes('function'));
  assert.equal(typeItems.find((item) => item.label === 'Box').kind, CompletionItemKind.TypeParameter);
  assert.ok(!typeLabels.includes('T'), 'generic parameter is out of scope in main');
  assert.equal(new Set(typeLabels).size, typeLabels.length);

  const genericItems = provider.provideCompletionItems(document, {
    line: 4,
    character: '        let '.length
  });
  const genericT = genericItems.find((item) => item.label === 'T');
  assert.ok(genericT);
  assert.equal(genericT.kind, CompletionItemKind.TypeParameter);
  assert.equal(genericT.detail, 'generic parameter');
  assert.ok(genericItems.some((item) => item.label === 'Box'));
  assert.ok(!genericItems.some((item) => item.label === 'function'));

  const selfItems = provider.provideCompletionItems(document, {
    line: 4,
    character: lines[4].indexOf('self.') + 'self.'.length
  });
  const valueItem = selfItems.find((item) => item.label === 'value');
  const getItem = selfItems.find((item) => item.label === 'get');
  assert.ok(valueItem);
  assert.ok(getItem);
  assert.equal(valueItem.kind, CompletionItemKind.Field);
  assert.equal(getItem.kind, CompletionItemKind.Method);

  const localItems = provider.provideCompletionItems(document, {
    line: 5,
    character: '        return '.length
  });
  const localLabels = localItems.map((item) => item.label);
  assert.ok(localLabels.includes('copy'));
  assert.ok(localLabels.includes('T'));
  assert.ok(localLabels.includes('value'));
  assert.equal(localItems.find((item) => item.label === 'copy').kind, CompletionItemKind.Variable);
  assert.equal(new Set(localLabels).size, localLabels.length);

  const qualifiedLines = lines.slice();
  qualifiedLines[10] = '    let Box<int> item = Box.';
  const qualifiedText = qualifiedLines.join('\n');
  const qualifiedDoc = makeDocument(qualifiedText);
  const qualifiedLine = qualifiedLines[10];
  const qualifiedItems = provider.provideCompletionItems(qualifiedDoc, {
    line: 10,
    character: qualifiedLine.length
  });
  assert.deepEqual(qualifiedItems.map((item) => item.label).sort(), ['get', 'value']);
  assert.equal(qualifiedItems.find((item) => item.label === 'value').kind, CompletionItemKind.Field);
  assert.equal(qualifiedItems.find((item) => item.label === 'get').kind, CompletionItemKind.Method);
});

test('hover and definition providers resolve local, generic, parameter and self names', () => {
  const hoverProvider = registrations.find((entry) => entry.type === 'hover').provider;
  const definitionProvider = registrations.find((entry) => entry.type === 'definition').provider;
  const lines = [
    'module completion_scope;',
    'struct Box<T> {',
    '    public T value;',
    '    public T function get() {',
    '        let T copy = self.value;',
    '        return copy;',
    '    }',
    '}'
  ];
  const text = lines.join('\n');
  const document = makeDocument(text, {
    uri: { scheme: 'file', fsPath: 'file:///local-navigation.nrqba' }
  });

  const copyCharacter = lines[5].indexOf('copy') + 1;
  const copyHover = hoverProvider.provideHover(document, { line: 5, character: copyCharacter });
  assert.ok(copyHover);
  assert.match(copyHover.contents.value, /^\*\*copy\*\* - `let` binding/);
  assert.match(copyHover.contents.value, /```\nlet\n```/);
  assert.deepEqual(copyHover.range, new Range(5, 15, 5, 19));
  assert.equal(copyHover.contents.value.includes('\u2014'), false);

  const genericHover = hoverProvider.provideHover(document, {
    line: 2,
    character: lines[2].indexOf('T')
  });
  assert.ok(genericHover);
  assert.equal(genericHover.contents.value, '**T** - type parameter');
  assert.deepEqual(genericHover.range, new Range(2, 11, 2, 12));

  const valueCharacter = lines[4].indexOf('self.') + 'self.'.length + 1;
  const valueHover = hoverProvider.provideHover(document, { line: 4, character: valueCharacter });
  assert.ok(valueHover);
  assert.match(valueHover.contents.value, /^\*\*value\*\* - field of `Box`/);
  assert.match(valueHover.contents.value, /```\npublic T value\n```/);
  assert.deepEqual(valueHover.range, new Range(4, 26, 4, 31));

  const copyDefinition = definitionProvider.provideDefinition(document, {
    line: 5,
    character: copyCharacter
  });
  assert.ok(copyDefinition);
  assert.equal(copyDefinition.uri, document.uri);
  assert.deepEqual(copyDefinition.range, new Range(4, 14, 4, 18));

  const genericDefinition = definitionProvider.provideDefinition(document, {
    line: 2,
    character: lines[2].indexOf('T')
  });
  assert.ok(genericDefinition);
  assert.equal(genericDefinition.uri, document.uri);
  assert.deepEqual(genericDefinition.range, new Range(1, 11, 1, 12));

  const valueDefinition = definitionProvider.provideDefinition(document, {
    line: 4,
    character: valueCharacter
  });
  assert.ok(valueDefinition);
  assert.deepEqual(valueDefinition.range, new Range(2, 13, 2, 18));

  const paramText = 'module p;\nint function add(int a, int b) { return a + b; }';
  const paramLines = paramText.split('\n');
  const paramDocument = makeDocument(paramText, {
    uri: { scheme: 'file', fsPath: 'file:///param-navigation.nrqba' }
  });
  const paramCharacter = paramLines[1].indexOf('return a') + 'return '.length;
  const paramHover = hoverProvider.provideHover(paramDocument, { line: 1, character: paramCharacter });
  assert.ok(paramHover);
  assert.match(paramHover.contents.value, /^\*\*a\*\* - parameter/);
  assert.match(paramHover.contents.value, /```\nint a\n```/);
  assert.deepEqual(paramHover.range, new Range(1, 40, 1, 41));

  const paramDefinition = definitionProvider.provideDefinition(paramDocument, {
    line: 1,
    character: paramCharacter
  });
  assert.ok(paramDefinition);
  assert.deepEqual(paramDefinition.range, new Range(1, 21, 1, 22));

  assert.equal(
    hoverProvider.provideHover(makeDocument('zzz;'), { line: 0, character: 1 }),
    undefined
  );
  assert.equal(
    definitionProvider.provideDefinition(document, { line: 0, character: 0 }),
    undefined
  );
  assert.equal(
    definitionProvider.provideDefinition(document, { line: 5, character: lines[5].length - 1 }),
    undefined
  );
  assert.equal(
    hoverProvider.provideHover(
      makeDocument(text, { languageId: 'plaintext' }),
      { line: 5, character: copyCharacter }
    ),
    undefined
  );
  assert.equal(
    definitionProvider.provideDefinition(
      makeDocument(text, { languageId: 'plaintext' }),
      { line: 5, character: copyCharacter }
    ),
    undefined
  );
});

test('providers pass real Position instances into strict TextDocument.offsetAt', () => {
  const text = [
    'module positions;',
    'int function add(int left, int right) {',
    '    return left + right;',
    '}',
    'int function main() {',
    '    return add(1, 2);',
    '}'
  ].join('\n');
  const document = makeDocument(text, {
    uri: { scheme: 'file', fsPath: 'file:///strict-position.nrqba' }
  });
  assert.throws(() => document.offsetAt({ line: 0, character: 0 }), /Invalid argument/);
  assert.equal(document.offsetAt(new Position(0, 0)), 0);

  const providers = {
    hover: registrations.find((entry) => entry.type === 'hover').provider,
    definition: registrations.find((entry) => entry.type === 'definition').provider,
    references: registrations.find((entry) => entry.type === 'references').provider,
    rename: registrations.find((entry) => entry.type === 'rename').provider,
    completion: registrations.find((entry) => entry.type === 'completion').provider,
    signature: registrations.find((entry) => entry.type === 'signatureHelp').provider,
    selection: registrations.find((entry) => entry.type === 'selectionRanges').provider
  };
  const lines = text.split('\n');
  const target = {
    line: 5,
    character: lines[5].indexOf('add') + 1
  };

  assert.ok(providers.hover.provideHover(document, target));
  assert.ok(providers.definition.provideDefinition(document, target));
  assert.ok(
    providers.references.provideReferences(document, target, { includeDeclaration: true }).length > 0
  );
  assert.ok(providers.rename.prepareRename(document, target));
  assert.ok(providers.completion.provideCompletionItems(document, target).length > 0);
  assert.ok(Array.isArray(providers.selection.provideSelectionRanges(document, [target])));
  const callPosition = { line: 5, character: lines[5].indexOf('add(') + 'add('.length };
  assert.ok(providers.signature.provideSignatureHelp(document, callPosition, {}));
  assert.equal(
    providers.hover.provideHover(makeDocument(text, { languageId: 'plaintext' }), target),
    undefined
  );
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
