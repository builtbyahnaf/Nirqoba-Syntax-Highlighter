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
  buildSymbolIndex,
  getDefinition,
  getReferences,
  getRenameRanges,
  prepareRename
} = require('./symbolIndex');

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

function documentId(document) {
  if (document.uri && typeof document.uri.toString === 'function') {
    return document.uri.toString();
  }
  if (document.uri && document.uri.fsPath) {
    return document.uri.fsPath;
  }
  return '<document>';
}

function positionOffset(document, position) {
  if (typeof document.offsetAt === 'function') {
    return document.offsetAt(position);
  }
  return offsetAtPosition(document.getText(), position.line, position.character);
}

function indexFor(document) {
  return buildSymbolIndex(document.getText(), { documentId: documentId(document) });
}

function toDocumentSymbol(symbol) {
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

  const item = new vscode.DocumentSymbol(
    symbol.name,
    symbol.detail,
    SYMBOL_KINDS[symbol.kind] || vscode.SymbolKind.Variable,
    range,
    selectionRange
  );

  item.children = symbol.children.map((child) => toDocumentSymbol(child));
  return item;
}

class NirqobaDocumentSymbolProvider {
  provideDocumentSymbols(document) {
    return require('./languageService').collectSymbols(document.getText()).map(toDocumentSymbol);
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

    const text = document.getText();
    const lineText = document.lineAt(position.line).text;
    const offset = typeof document.offsetAt === 'function'
      ? document.offsetAt(position)
      : offsetAtPosition(text, position.line, position.character);
    const context = getCompletionContext(text, lineText, position.character, offset);

    return completionEntriesForContext(context, text).map(toCompletionItem);
  }
}

class NirqobaDefinitionProvider {
  provideDefinition(document, position) {
    const result = getDefinition(indexFor(document), positionOffset(document, position));
    if (!result) {
      return undefined;
    }
    return new vscode.Location(document.uri, toRange(result.range));
  }
}

class NirqobaReferenceProvider {
  provideReferences(document, position, context) {
    const result = getReferences(
      indexFor(document),
      positionOffset(document, position),
      Boolean(context && context.includeDeclaration)
    );
    return result.ranges.map((range) => new vscode.Location(document.uri, toRange(range)));
  }
}

class NirqobaRenameProvider {
  prepareRename(document, position) {
    const result = prepareRename(indexFor(document), positionOffset(document, position));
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
      indexFor(document),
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

  context.subscriptions.push(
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
    )
  );
}

function deactivate() {}

module.exports = {
  activate,
  deactivate
};
