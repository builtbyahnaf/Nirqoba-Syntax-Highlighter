'use strict';

const vscode = require('vscode');
const {
  completionEntries,
  completionEntriesForContext,
  getCompletionContext,
  findDocumentationForLine,
  findWordAt,
  offsetAtPosition
} = require('./languageService');
const {
  getDefinition,
  getReferences,
  getRenameRanges,
  prepareRename
} = require('./symbolIndex');
const {
  peekDocumentAnalysis,
  getDocumentAnalysis,
  getDocumentDiagnostics,
  invalidateDocument
} = require('./documentState');
const { buildQuickFixes } = require('./quickFixes');
const { CATALOG } = require('./diagnosticCatalog');

const DIAGNOSTIC_SEVERITY = {
  error: vscode.DiagnosticSeverity.Error,
  warning: vscode.DiagnosticSeverity.Warning,
  information: vscode.DiagnosticSeverity.Information
};

const DIAGNOSTIC_SETTING_KEYS = [
  'enabled',
  'structural',
  'declaration',
  'reference',
  'showInformation'
];

const SYMBOL_KINDS = {
  module: vscode.SymbolKind.Module,
  struct: vscode.SymbolKind.Struct,
  class: vscode.SymbolKind.Class,
  interface: vscode.SymbolKind.Interface,
  enum: vscode.SymbolKind.Enum,
  type: vscode.SymbolKind.Struct,
  impl: vscode.SymbolKind.Object,
  function: vscode.SymbolKind.Function,
  method: vscode.SymbolKind.Method,
  field: vscode.SymbolKind.Field,
  variant: vscode.SymbolKind.EnumMember
};

function toRange(range) {
  return new vscode.Range(
    range.start.line,
    range.start.character,
    range.end.line,
    range.end.character
  );
}

function isNirqobaDocument(document) {
  return Boolean(document && document.languageId === 'nirqoba');
}

function toDiagnostic(document, diagnostic) {
  const result = new vscode.Diagnostic(
    toRange(diagnostic.range),
    diagnostic.message,
    DIAGNOSTIC_SEVERITY[diagnostic.severity]
  );
  result.code = diagnostic.code;
  result.source = 'Nirqoba';

  if (diagnostic.relatedInformation.length > 0) {
    result.relatedInformation = diagnostic.relatedInformation.map(
      (info) => new vscode.DiagnosticRelatedInformation(
        new vscode.Location(document.uri, toRange(info.range)),
        info.message
      )
    );
  }

  return result;
}

function readDiagnosticOptions(document) {
  const configuration = vscode.workspace.getConfiguration(
    'nirqoba',
    document ? document.uri : undefined
  );
  const options = {};
  for (const key of DIAGNOSTIC_SETTING_KEYS) {
    const value = configuration.get(`diagnostics.${key}`);
    if (typeof value === 'boolean') {
      options[key] = value;
    }
  }
  return options;
}

function refreshDiagnostics(collection, document) {
  if (!isNirqobaDocument(document)) {
    return;
  }
  const options = readDiagnosticOptions(document);
  if (options.enabled === false) {
    collection.delete(document.uri);
    return;
  }
  const diagnostics = getDocumentDiagnostics(document, options);
  collection.set(document.uri, diagnostics.map((diagnostic) => toDiagnostic(document, diagnostic)));
}

function refreshAllDiagnostics(collection) {
  for (const document of vscode.workspace.textDocuments || []) {
    refreshDiagnostics(collection, document);
  }
}

function clearDiagnostics(collection, document) {
  if (isNirqobaDocument(document)) {
    collection.delete(document.uri);
  }
}

function positionOffset(document, position) {
  if (typeof document.offsetAt === 'function') {
    return document.offsetAt(position);
  }
  return offsetAtPosition(document.getText(), position.line, position.character);
}


function createDocumentSymbol(symbol) {
  const range = new vscode.Range(
    symbol.start.line,
    symbol.start.character,
    symbol.end.line,
    symbol.end.character
  );
  const selectionRange = new vscode.Range(
    symbol.selection.start.line,
    symbol.selection.start.character,
    symbol.selection.end.line,
    symbol.selection.end.character
  );

  return new vscode.DocumentSymbol(
    symbol.name,
    symbol.detail,
    SYMBOL_KINDS[symbol.kind] || vscode.SymbolKind.Variable,
    range,
    selectionRange
  );
}

function toDocumentSymbol(symbol) {
  const root = createDocumentSymbol(symbol);
  const stack = [{ symbol, item: root }];
  while (stack.length > 0) {
    const entry = stack.pop();
    if (entry.symbol.children.length === 0) {
      continue;
    }
    const children = [];
    for (const child of entry.symbol.children) {
      const childItem = createDocumentSymbol(child);
      children.push(childItem);
      stack.push({ symbol: child, item: childItem });
    }
    entry.item.children = children;
  }
  return root;
}

class NirqobaDocumentSymbolProvider {
  provideDocumentSymbols(document) {
    return getDocumentAnalysis(document).index.symbols.map(toDocumentSymbol);
  }
}

function completionKind(entry) {
  if (entry.category === 'module') {
    return vscode.CompletionItemKind.Module;
  }
  if (entry.category === 'member') {
    if (entry.memberType === 'method') {
      return vscode.CompletionItemKind.Method;
    }
    if (entry.memberType === 'field') {
      return vscode.CompletionItemKind.Field;
    }
    return vscode.CompletionItemKind.Function;
  }
  if (entry.kind === 'keyword') {
    return vscode.CompletionItemKind.Keyword;
  }
  if (entry.kind === 'type') {
    return vscode.CompletionItemKind.TypeParameter;
  }
  return vscode.CompletionItemKind.Function;
}

function toCompletionItem(entry) {
  const item = new vscode.CompletionItem(entry.label, completionKind(entry));
  item.detail = entry.detail;
  item.documentation = entry.documentation;
  return item;
}

class NirqobaCompletionProvider {
  provideCompletionItems(document, position) {
    if (!document || !position) {
      return completionEntries().map(toCompletionItem);
    }

    const lineText = document.lineAt(position.line).text;
    const cached = peekDocumentAnalysis(document);
    const hasOffsetAt = typeof document.offsetAt === 'function';
    const text = cached && hasOffsetAt ? '' : document.getText();
    const offset = hasOffsetAt
      ? document.offsetAt(position)
      : offsetAtPosition(text, position.line, position.character);
    const index = cached ? cached.index : undefined;
    const context = getCompletionContext(text, lineText, position.character, offset, index);

    return completionEntriesForContext(context, text, index).map(toCompletionItem);
  }
}

class NirqobaDefinitionProvider {
  provideDefinition(document, position) {
    const result = getDefinition(
      getDocumentAnalysis(document).index,
      positionOffset(document, position)
    );
    if (!result) {
      return undefined;
    }
    return new vscode.Location(document.uri, toRange(result.range));
  }
}

class NirqobaReferenceProvider {
  provideReferences(document, position, context) {
    const result = getReferences(
      getDocumentAnalysis(document).index,
      positionOffset(document, position),
      Boolean(context && context.includeDeclaration)
    );
    return result.ranges.map((range) => new vscode.Location(document.uri, toRange(range)));
  }
}

class NirqobaRenameProvider {
  prepareRename(document, position) {
    const result = prepareRename(
      getDocumentAnalysis(document).index,
      positionOffset(document, position)
    );
    if (!result) {
      return undefined;
    }
    return {
      range: toRange(result.range),
      placeholder: result.record.name
    };
  }

  provideRenameEdits(document, position, newName) {
    const result = getRenameRanges(
      getDocumentAnalysis(document).index,
      positionOffset(document, position),
      newName
    );
    const edit = new vscode.WorkspaceEdit();
    for (const range of result.ranges) {
      edit.replace(document.uri, toRange(range), newName);
    }
    return edit;
  }
}

function comparePositions(left, right) {
  return left.line - right.line || left.character - right.character;
}

function rangesOverlap(left, right) {
  return (
    comparePositions(left.start, right.end) <= 0 &&
    comparePositions(right.start, left.end) <= 0
  );
}

function diagnosticAllowedByOptions(diagnostic, options) {
  const code =
    typeof diagnostic.code === 'string'
      ? diagnostic.code
      : diagnostic.code && typeof diagnostic.code.value === 'string'
        ? diagnostic.code.value
        : undefined;
  const entry = code ? CATALOG[code] : undefined;
  if (!entry) {
    return false;
  }
  if (options[entry.category] === false) {
    return false;
  }
  if (entry.severity === 'information' && options.showInformation === false) {
    return false;
  }
  return true;
}

class NirqobaCodeActionProvider {
  provideCodeActions(document, range, context) {
    if (!isNirqobaDocument(document)) {
      return [];
    }
    const options = readDiagnosticOptions(document);
    if (options.enabled === false) {
      return [];
    }

    const contextDiagnostics =
      context && Array.isArray(context.diagnostics) ? context.diagnostics : [];
    let diagnostics = contextDiagnostics.filter(
      (diagnostic) =>
        diagnosticAllowedByOptions(diagnostic, options) &&
        (!range || rangesOverlap(diagnostic.range, range))
    );
    let fromContext = diagnostics.length > 0;
    if (diagnostics.length === 0 && contextDiagnostics.length === 0) {
      const cached = getDocumentDiagnostics(document, options);
      diagnostics = range
        ? cached.filter((diagnostic) => rangesOverlap(diagnostic.range, range))
        : cached;
    }

    const state = getDocumentAnalysis(document);
    return buildQuickFixes(state.index, diagnostics).map((fix) => {
      const action = new vscode.CodeAction(fix.title, vscode.CodeActionKind.QuickFix);
      const edit = new vscode.WorkspaceEdit();
      for (const item of fix.edits) {
        edit.replace(document.uri, toRange(item.range), item.newText);
      }
      action.edit = edit;
      if (fromContext && fix.diagnostic) {
        action.diagnostics = [fix.diagnostic];
      }
      return action;
    });
  }
}

function renderDocumentation(doc) {
  const markdown = new vscode.MarkdownString();
  markdown.appendMarkdown(`**${doc.label}** — ${doc.detail}\n\n${doc.summary}`);

  if (doc.signature) {
    markdown.appendMarkdown('\n\n');
    markdown.appendCodeblock(doc.signature, 'nirqoba');
  }

  if (doc.example) {
    markdown.appendMarkdown('\n\n**Example**\n\n');
    markdown.appendCodeblock(doc.example, 'nirqoba');
  }

  if (doc.notes) {
    markdown.appendMarkdown(`\n\n${doc.notes}`);
  }

  return markdown;
}

class NirqobaHoverProvider {
  provideHover(document, position) {
    const lineText = document.lineAt(position.line).text;
    const span = findWordAt(lineText, position.character);
    if (!span) {
      return undefined;
    }

    const doc = findDocumentationForLine(lineText, position.character);
    if (!doc) {
      return undefined;
    }

    return new vscode.Hover(
      renderDocumentation(doc),
      new vscode.Range(position.line, span.start, position.line, span.end)
    );
  }
}

function activate(context) {
  const selector = { language: 'nirqoba' };
  const collection = vscode.languages.createDiagnosticCollection('nirqoba');

  context.subscriptions.push(
    collection,
    vscode.workspace.onDidOpenTextDocument((document) => refreshDiagnostics(collection, document)),
    vscode.workspace.onDidChangeTextDocument((event) => {
      invalidateDocument(event.document);
      refreshDiagnostics(collection, event.document);
    }),
    vscode.workspace.onDidSaveTextDocument((document) => refreshDiagnostics(collection, document)),
    vscode.workspace.onDidCloseTextDocument((document) => {
      invalidateDocument(document);
      clearDiagnostics(collection, document);
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event || typeof event.affectsConfiguration !== 'function') {
        return;
      }
      const affectsDiagnostics =
        event.affectsConfiguration('nirqoba.diagnostics') ||
        DIAGNOSTIC_SETTING_KEYS.some((key) =>
          event.affectsConfiguration(`nirqoba.diagnostics.${key}`)
        );
      if (affectsDiagnostics) {
        refreshAllDiagnostics(collection);
      }
    }),

    vscode.languages.registerDocumentSymbolProvider(
      selector,
      new NirqobaDocumentSymbolProvider(),
      { label: 'Nirqoba outline' }
    ),
    vscode.languages.registerCompletionItemProvider(
      selector,
      new NirqobaCompletionProvider()
    ),
    vscode.languages.registerHoverProvider(
      selector,
      new NirqobaHoverProvider()
    ),
    vscode.languages.registerDefinitionProvider(
      selector,
      new NirqobaDefinitionProvider()
    ),
    vscode.languages.registerReferenceProvider(
      selector,
      new NirqobaReferenceProvider()
    ),
    vscode.languages.registerRenameProvider(
      selector,
      new NirqobaRenameProvider()
    ),
    vscode.languages.registerCodeActionsProvider(
      selector,
      new NirqobaCodeActionProvider(),
      { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }
    )
  );

  for (const document of vscode.workspace.textDocuments || []) {
    refreshDiagnostics(collection, document);
  }
}

function deactivate() {}

module.exports = {
  activate,
  deactivate
};
