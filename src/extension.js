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
  prepareRename,
  resolveAtOffset,
  selfMemberAt
} = require('./symbolIndex');
const {
  getDocumentAnalysis,
  getDocumentDiagnostics,
  invalidateDocument
} = require('./documentState');
const { buildQuickFixes } = require('./quickFixes');
const { CATALOG } = require('./diagnosticCatalog');
const {
  structureOf,
  resolveLocalName,
  resolveGenericName,
  tokenAtOffset
} = require('./structure');
const {
  legend: semanticTokensLegend,
  computeSemanticTokens,
  encodeSemanticTokens
} = require('./semanticTokens');
const { getSignatureHelp } = require('./signatureHelp');
const {
  normalizeFormatOptions,
  formatDocument,
  formatRange,
  formatOnType
} = require('./formatter');
const { computeFoldingRanges } = require('./foldingRanges');
const { chainForOffset } = require('./selectionRanges');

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

function readFormatOptions(document) {
  const configuration = vscode.workspace.getConfiguration(
    'nirqoba',
    document ? document.uri : undefined
  );
  return normalizeFormatOptions({
    indentWidth: configuration.get('format.indentWidth'),
    useTabs: configuration.get('format.useTabs')
  });
}

function readSemanticHighlightingEnabled(document) {
  const configuration = vscode.workspace.getConfiguration(
    'nirqoba',
    document ? document.uri : undefined
  );
  const value = configuration.get('semanticHighlighting.enabled');
  return typeof value === 'boolean' ? value : true;
}

function normalizeEol(text) {
  return text.replace(/\r\n/g, '\n');
}

function documentEol(text) {
  return text.includes('\r\n') ? '\r\n' : '\n';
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
    const resolved =
      position instanceof vscode.Position
        ? position
        : new vscode.Position(position.line, position.character);
    return document.offsetAt(resolved);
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
  if (entry.category === 'localBinding' || entry.kind === 'variable') {
    return vscode.CompletionItemKind.Variable;
  }
  if (entry.kind === 'keyword') {
    return vscode.CompletionItemKind.Keyword;
  }
  if (entry.kind === 'type') {
    return vscode.CompletionItemKind.TypeParameter;
  }
  return vscode.CompletionItemKind.Function;
}

function completionSortText(entry) {
  let group = '6';
  if (entry.category === 'localBinding' || entry.category === 'member') {
    group = '0';
  } else if (entry.category === 'genericParameter') {
    group = '1';
  } else if (entry.category === 'localType') {
    group = '2';
  } else if (entry.category === 'localFunction') {
    group = '3';
  } else if (entry.category === 'module') {
    group = '4';
  } else if (entry.kind === 'type') {
    group = '5';
  }
  return `${group}_${entry.label}`;
}

function toCompletionItem(entry) {
  const item = new vscode.CompletionItem(entry.label, completionKind(entry));
  item.detail =
    entry.receiverType && entry.provenance
      ? `${entry.detail} - ${entry.receiverType} (${entry.provenance})`
      : entry.detail;
  item.documentation = entry.documentation;
  item.sortText = completionSortText(entry);
  return item;
}

class NirqobaCompletionProvider {
  provideCompletionItems(document, position) {
    if (!document || !position) {
      return completionEntries().map(toCompletionItem);
    }
    if (!isNirqobaDocument(document)) {
      return [];
    }

    const lineText = document.lineAt(position.line).text;
    const index = getDocumentAnalysis(document).index;
    const hasOffsetAt = typeof document.offsetAt === 'function';
    const text = hasOffsetAt ? '' : document.getText();
    const offset = positionOffset(document, position);
    const context = getCompletionContext(text, lineText, position.character, offset, index);

    return completionEntriesForContext(context, text, index, offset).map(toCompletionItem);
  }
}

class NirqobaDefinitionProvider {
  provideDefinition(document, position) {
    if (!isNirqobaDocument(document)) {
      return undefined;
    }
    const index = getDocumentAnalysis(document).index;
    const offset = positionOffset(document, position);
    const result = getDefinition(index, offset);
    if (result) {
      return new vscode.Location(document.uri, toRange(result.range));
    }
    const token = tokenAtOffset(index, offset);
    if (!token || token.type !== 'identifier') {
      return undefined;
    }
    const local =
      resolveLocalName(index, token.value, token.start) ||
      resolveGenericName(index, token.value, token.start);
    if (!local || !local.range) {
      return undefined;
    }
    return new vscode.Location(document.uri, toRange(local.range));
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
  markdown.appendMarkdown(`**${doc.label}** - ${doc.detail}\n\n${doc.summary}`);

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

function renderLocalHover(name, detail, summary, signature) {
  const markdown = new vscode.MarkdownString();
  markdown.appendMarkdown(`**${name}** - ${detail}`);
  if (summary) {
    markdown.appendMarkdown(`\n\n${summary}`);
  }
  if (signature) {
    markdown.appendMarkdown('\n\n');
    markdown.appendCodeblock(signature, 'nirqoba');
  }
  return markdown;
}

function localHover(document, lineText, position, span) {
  const index = getDocumentAnalysis(document).index;
  const lineOffset = positionOffset(document, { line: position.line, character: span.start });
  const local = resolveLocalName(index, span.word, lineOffset);
  if (local) {
    const detail = local.kind === 'parameter' ? 'parameter' : `\`${local.keyword}\` binding`;
    const signature = local.kind === 'parameter' ? local.text : local.keyword;
    return renderLocalHover(span.word, detail, undefined, signature);
  }
  const generic = resolveGenericName(index, span.word, lineOffset);
  if (generic) {
    const detail = generic.kind === 'const' ? 'const type parameter' : 'type parameter';
    return renderLocalHover(span.word, detail, undefined, undefined);
  }
  const linePrefix = lineText.slice(0, span.start);
  if (/self\s*\.\s*$/.test(linePrefix)) {
    const member = selfMemberAt(index, lineOffset, span.word);
    if (member) {
      const structure = structureOf(index, member);
      return renderLocalHover(
        span.word,
        `${member.kind} of \`${member.parent ? member.parent.name : 'self'}\``,
        undefined,
        structure ? structure.signature : undefined
      );
    }
  }
  const resolved = resolveAtOffset(index, lineOffset);
  if (resolved && resolved.record && resolved.record.name === span.word) {
    const structure = structureOf(index, resolved.record);
    return renderLocalHover(
      span.word,
      `${resolved.record.kind} in this document`,
      undefined,
      structure ? structure.signature : undefined
    );
  }
  return undefined;
}

class NirqobaHoverProvider {
  provideHover(document, position) {
    if (!isNirqobaDocument(document)) {
      return undefined;
    }
    const lineText = document.lineAt(position.line).text;
    const span = findWordAt(lineText, position.character);
    if (!span) {
      return undefined;
    }

    const local = localHover(document, lineText, position, span);
    if (local) {
      return new vscode.Hover(
        local,
        new vscode.Range(position.line, span.start, position.line, span.end)
      );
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

class NirqobaSemanticTokensProvider {
  constructor(emitter) {
    this.emitter = emitter;
  }

  get onDidChangeDocumentSemanticTokens() {
    return this.emitter.event;
  }

  provideDocumentSemanticTokens(document) {
    if (!isNirqobaDocument(document)) {
      return undefined;
    }
    if (!readSemanticHighlightingEnabled(document)) {
      return undefined;
    }
    const analysis = getDocumentAnalysis(document);
    const tokens = computeSemanticTokens(analysis.index);
    return new vscode.SemanticTokens(encodeSemanticTokens(tokens));
  }
}

function documentEndPosition(text) {
  const lines = normalizeEol(text).split('\n');
  return { line: lines.length - 1, character: lines[lines.length - 1].length };
}

class NirqobaDocumentFormattingProvider {
  provideDocumentFormattingEdits(document, options, token) {
    if (!isNirqobaDocument(document)) {
      return [];
    }
    const original = document.getText();
    const source = normalizeEol(original);
    const formatted = formatDocument(source, readFormatOptions(document));
    if (formatted === source) {
      return [];
    }
    const eol = documentEol(original);
    const newText = eol === '\r\n' ? formatted.replace(/\n/g, '\r\n') : formatted;
    const end = documentEndPosition(original);
    return [
      vscode.TextEdit.replace(
        new vscode.Range(0, 0, end.line, end.character),
        newText
      )
    ];
  }
}

class NirqobaRangeFormattingProvider {
  provideDocumentRangeFormattingEdits(document, range, options, token) {
    if (!isNirqobaDocument(document) || !range) {
      return [];
    }
    const source = normalizeEol(document.getText());
    const sourceLines = source.split('\n');
    const startLine = range.start.line;
    let endLine = range.end.line;
    if (range.end.character === 0 && endLine > startLine) {
      endLine -= 1;
    }
    if (startLine < 0 || startLine >= sourceLines.length) {
      return [];
    }
    const formatted = formatRange(source, range, readFormatOptions(document));
    if (formatted === source) {
      return [];
    }
    const outLines = formatted.split('\n');
    const edits = [];
    for (
      let line = startLine;
      line <= endLine && line < sourceLines.length;
      line += 1
    ) {
      if (outLines[line] !== sourceLines[line]) {
        edits.push(
          vscode.TextEdit.replace(
            new vscode.Range(line, 0, line, sourceLines[line].length),
            outLines[line]
          )
        );
      }
    }
    return edits;
  }
}

class NirqobaOnTypeFormattingProvider {
  provideOnTypeFormattingEdits(document, position, character, options, token) {
    if (!isNirqobaDocument(document)) {
      return [];
    }
    const sourceLines = normalizeEol(document.getText()).split('\n');
    const edits = formatOnType(
      normalizeEol(document.getText()),
      position,
      character,
      readFormatOptions(document)
    );
    const result = [];
    for (const edit of edits) {
      const line = edit.range.start.line;
      if (line < 0 || line >= sourceLines.length) {
        continue;
      }
      result.push(
        vscode.TextEdit.replace(
          new vscode.Range(line, 0, line, sourceLines[line].length),
          edit.newText
        )
      );
    }
    return result;
  }
}

class NirqobaSignatureHelpProvider {
  provideSignatureHelp(document, position) {
    if (!isNirqobaDocument(document)) {
      return undefined;
    }
    const result = getSignatureHelp(
      getDocumentAnalysis(document).index,
      positionOffset(document, position)
    );
    if (!result) {
      return undefined;
    }
    const help = new vscode.SignatureHelp();
    help.activeSignature = result.activeSignature;
    help.activeParameter = result.activeParameter;
    help.signatures = result.signatures.map((signature) => {
      const information = new vscode.SignatureInformation(
        signature.label,
        signature.documentation
      );
      information.parameters = signature.parameters.map(
        (parameter) => new vscode.ParameterInformation(parameter.label, parameter.documentation)
      );
      return information;
    });
    return help;
  }
}

class NirqobaFoldingRangeProvider {
  provideFoldingRanges(document) {
    if (!isNirqobaDocument(document)) {
      return [];
    }
    return computeFoldingRanges(getDocumentAnalysis(document).index).map(
      (range) => new vscode.FoldingRange(range.start, range.end)
    );
  }
}

class NirqobaSelectionRangeProvider {
  provideSelectionRanges(document, positions) {
    if (!isNirqobaDocument(document) || !Array.isArray(positions)) {
      return [];
    }
    const index = getDocumentAnalysis(document).index;
    return positions.map((position) => {
      const chain = chainForOffset(index, positionOffset(document, position));
      let node;
      for (let cursor = chain.length - 1; cursor >= 0; cursor -= 1) {
        const current = new vscode.SelectionRange(toRange(chain[cursor]));
        current.parent = node;
        node = current;
      }
      return node;
    });
  }
}

function activate(context) {
  const selector = { language: 'nirqoba' };
  const collection = vscode.languages.createDiagnosticCollection('nirqoba');
  const semanticEmitter = new vscode.EventEmitter();
  const refreshSemanticTokens = (document) => {
    if (document && !isNirqobaDocument(document)) {
      return;
    }
    if (document && !readSemanticHighlightingEnabled(document)) {
      return;
    }
    semanticEmitter.fire();
  };

  context.subscriptions.push(
    collection,
    vscode.workspace.onDidOpenTextDocument((document) => refreshDiagnostics(collection, document)),
    vscode.workspace.onDidChangeTextDocument((event) => {
      invalidateDocument(event.document);
      refreshDiagnostics(collection, event.document);
      refreshSemanticTokens(event.document);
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
      const affectsSemanticTokens =
        event.affectsConfiguration('nirqoba.semanticHighlighting') ||
        event.affectsConfiguration('nirqoba.semanticHighlighting.enabled');
      if (affectsSemanticTokens) {
        semanticEmitter.fire();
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
    ),
    vscode.languages.registerDocumentSemanticTokensProvider(
      selector,
      new NirqobaSemanticTokensProvider(semanticEmitter),
      semanticTokensLegend()
    ),
    vscode.languages.registerDocumentFormattingEditProvider(
      selector,
      new NirqobaDocumentFormattingProvider()
    ),
    vscode.languages.registerDocumentRangeFormattingEditProvider(
      selector,
      new NirqobaRangeFormattingProvider()
    ),
    vscode.languages.registerOnTypeFormattingEditProvider(
      selector,
      new NirqobaOnTypeFormattingProvider(),
      '}',
      '\n'
    ),
    vscode.languages.registerSignatureHelpProvider(
      selector,
      new NirqobaSignatureHelpProvider(),
      { triggerCharacters: ['(', ','], retriggerCharacters: [','] }
    ),
    vscode.languages.registerFoldingRangeProvider(
      selector,
      new NirqobaFoldingRangeProvider()
    ),
    vscode.languages.registerSelectionRangeProvider(
      selector,
      new NirqobaSelectionRangeProvider()
    ),
    semanticEmitter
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
