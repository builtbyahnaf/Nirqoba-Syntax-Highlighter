'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vscode = require('vscode');

const documentState = require(path.resolve(__dirname, '..', '..', '..', 'src', 'documentState'));

const tests = [];

function test(name, fn) {
  tests.push({ name, fn });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(predicate, label, timeout = 8000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const value = predicate();
    if (value) {
      return value;
    }
    await delay(25);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

function positionAt(text, offset) {
  const before = text.slice(0, offset);
  const lines = before.split('\n');
  return new vscode.Position(lines.length - 1, lines[lines.length - 1].length);
}

function positionOf(text, needle, occurrence = 0) {
  let index = -1;
  let from = 0;
  for (let count = 0; count <= occurrence; count += 1) {
    index = text.indexOf(needle, from);
    assert.notEqual(index, -1, `missing text ${JSON.stringify(needle)}`);
    from = index + needle.length;
  }
  return positionAt(text, index);
}

async function openDocument(content, language = 'nirqoba') {
  const document = await vscode.workspace.openTextDocument({ language, content });
  await vscode.window.showTextDocument(document, { preview: false, viewColumn: vscode.ViewColumn.One });
  return document;
}

async function replaceDocument(document, newText) {
  const edit = new vscode.WorkspaceEdit();
  const lastPosition = positionAt(document.getText(), document.getText().length);
  edit.replace(document.uri, new vscode.Range(new vscode.Position(0, 0), lastPosition), newText);
  const applied = await vscode.workspace.applyEdit(edit);
  assert.equal(applied, true, 'workspace edit should apply');
  await waitFor(() => document.getText() === newText, 'document edit');
}

function tabsForDocument(document) {
  const uri = document.uri.toString();
  return vscode.window.tabGroups.all
    .flatMap((group) => group.tabs)
    .filter(
      (tab) =>
        tab.input instanceof vscode.TabInputText && tab.input.uri.toString() === uri
    );
}

async function closeDocument(document) {
  if (!document.isUntitled && document.isDirty) {
    await document.save();
  }
  for (const tab of tabsForDocument(document)) {
    await vscode.window.tabGroups.close(tab);
  }
  await waitFor(
    () => tabsForDocument(document).length === 0,
    `closing tabs for ${document.uri.toString()}`
  );
  if (document.isUntitled) {
    await waitFor(
      () => !vscode.workspace.textDocuments.includes(document),
      `closing ${document.uri.toString()}`
    );
  }
}

function labelsOf(result) {
  const items = Array.isArray(result) ? result : result.items || [];
  return items.map((item) => (typeof item.label === 'string' ? item.label : item.label.label));
}

test('extension activates and registers the nirqoba language', async () => {
  const extension = vscode.extensions.getExtension('nirqoba.nirqoba-syntax-highlighter');
  assert.ok(extension, 'extension should be discoverable by id');
  await extension.activate();
  assert.equal(extension.isActive, true);
  const languages = await vscode.languages.getLanguages();
  assert.ok(languages.includes('nirqoba'), 'nirqoba language should be registered');

  const document = await openDocument('module activation;\n');
  try {
    assert.equal(document.languageId, 'nirqoba');
  } finally {
    await closeDocument(document);
  }
});

test('completion provider returns contextual standard library items', async () => {
  const document = await openDocument('module completion;\nimport \nlet v = math3d.\n');
  try {
    const text = document.getText();
    const importPosition = positionAt(text, text.indexOf('import ') + 'import '.length);
    const importResult = await vscode.commands.executeCommand(
      'vscode.executeCompletionItemProvider',
      document.uri,
      importPosition
    );
    const importLabels = labelsOf(importResult);
    for (const moduleName of ['math3d', 'text_map', 'random', 'terminal']) {
      assert.ok(importLabels.includes(moduleName), `import completion should include ${moduleName}`);
    }

    const memberPosition = positionAt(text, text.indexOf('math3d.') + 'math3d.'.length);
    const memberResult = await vscode.commands.executeCommand(
      'vscode.executeCompletionItemProvider',
      document.uri,
      memberPosition
    );
    const memberLabels = labelsOf(memberResult);
    assert.ok(memberLabels.includes('vec3_cross'), 'math3d members should include vec3_cross');
    assert.ok(memberLabels.includes('Vec3'), 'math3d members should include Vec3');
  } finally {
    await closeDocument(document);
  }
});

test('hover provider shows bundled documentation for qualified members', async () => {
  const document = await openDocument('module hover;\nlet r = random.splitmix64(1);\n');
  try {
    const text = document.getText();
    const position = positionOf(text, 'splitmix64');
    const hovers = await vscode.commands.executeCommand('vscode.executeHoverProvider', document.uri, position);
    assert.ok(Array.isArray(hovers) && hovers.length > 0, 'hover should return a result');
    const contents = hovers
      .map((hover) => hover.contents)
      .flat()
      .map((content) => (typeof content === 'string' ? content : content.value || ''))
      .join('\n');
    assert.match(contents, /splitmix64/);
    assert.ok(hovers[0].range, 'hover should include a range');
  } finally {
    await closeDocument(document);
  }
});

test('definition, references and rename resolve verified symbols', async () => {
  const source = [
    'module nav;',
    '',
    'int function compute(int input) {',
    '    return input + 1;',
    '}',
    '',
    'int function main() {',
    '    return compute(41);',
    '}',
    ''
  ].join('\n');
  const document = await openDocument(source);
  try {
    const callPosition = positionOf(source, 'compute', 1);

    const definitions = await vscode.commands.executeCommand(
      'vscode.executeDefinitionProvider',
      document.uri,
      callPosition
    );
    assert.ok(Array.isArray(definitions) && definitions.length > 0, 'definition should resolve');
    const definitionUri = definitions[0].uri || definitions[0].targetUri;
    const definitionRange = definitions[0].range || definitions[0].targetRange;
    assert.equal(definitionUri.toString(), document.uri.toString());
    assert.equal(definitionRange.start.line, 2);

    const references = await vscode.commands.executeCommand(
      'vscode.executeReferenceProvider',
      document.uri,
      callPosition
    );
    assert.ok(Array.isArray(references) && references.length >= 2, 'references should include declaration and use');
    const referenceLines = references.map((location) => (location.range || location.targetRange).start.line);
    assert.ok(referenceLines.includes(2));
    assert.ok(referenceLines.includes(7));

    const edit = await vscode.commands.executeCommand(
      'vscode.executeDocumentRenameProvider',
      document.uri,
      callPosition,
      'calculate'
    );
    assert.ok(edit && typeof edit.entries === 'function', 'rename should return a WorkspaceEdit');
    const entries = edit.entries();
    const edits = entries.flatMap(([uri, textEdits]) => textEdits.map((textEdit) => ({ uri, textEdit })));
    assert.ok(edits.length >= 2, 'rename should update declaration and call');
    assert.ok(edits.every(({ textEdit }) => textEdit.newText === 'calculate'));
    const editedLines = edits.map(({ textEdit }) => textEdit.range.start.line);
    assert.ok(editedLines.includes(2));
    assert.ok(editedLines.includes(7));
  } finally {
    await closeDocument(document);
  }
});

test('document symbols provider returns the declaration outline', async () => {
  const source = [
    'module symbols;',
    'class Counter {',
    '    private int count;',
    '    public int function next() {',
    '        return self.count;',
    '    }',
    '}',
    ''
  ].join('\n');
  const document = await openDocument(source);
  try {
    const symbols = await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', document.uri);
    assert.ok(Array.isArray(symbols) && symbols.length > 0, 'symbols should be returned');
    const names = symbols.map((symbol) => symbol.name);
    assert.ok(names.includes('symbols'));
    const counter = symbols.find((symbol) => symbol.name === 'Counter');
    assert.ok(counter);
    assert.equal(counter.kind, vscode.SymbolKind.Class);
    const childNames = counter.children.map((child) => child.name);
    assert.ok(childNames.includes('count'));
    assert.ok(childNames.includes('next'));
  } finally {
    await closeDocument(document);
  }
});

test('snippet contributions expand through the editor snippet engine', async () => {
  const document = await openDocument('module snippets;\n');
  try {
    for (const [name, fragment] of [
      ['Closure with bars', '|x: int| -> int'],
      ['Generic function with where', 'where T: Describable'],
      ['Channel', 'channel.create<int>(4)']
    ]) {
      await vscode.commands.executeCommand('editor.action.insertSnippet', { langId: 'nirqoba', name });
      await waitFor(() => document.getText().includes(fragment), `snippet ${name} expansion`);
    }
  } finally {
    await closeDocument(document);
  }
});

test('diagnostics follow open, edit and close lifecycle', async () => {
  const broken = 'module diagnostics;\nstruct Broken {\n    public int value;\n';
  const fixed = 'module diagnostics;\nstruct Broken {\n    public int value;\n}\n';
  const document = await openDocument(broken);
  try {
    await waitFor(
      () => vscode.languages.getDiagnostics(document.uri).length > 0,
      'initial diagnostics'
    );
    let diagnostics = vscode.languages.getDiagnostics(document.uri);
    assert.ok(diagnostics.some((diagnostic) => diagnostic.code === 'NRQ1001'));
    assert.ok(diagnostics.every((diagnostic) => diagnostic.source === 'Nirqoba'));

    await replaceDocument(document, fixed);
    await waitFor(
      () => vscode.languages.getDiagnostics(document.uri).length === 0,
      'diagnostics cleared after fix'
    );

    const brokenAgain = broken;
    await replaceDocument(document, brokenAgain);
    await waitFor(
      () => vscode.languages.getDiagnostics(document.uri).length > 0,
      'diagnostics refreshed after regression'
    );

    await closeDocument(document);
    diagnostics = vscode.languages.getDiagnostics(document.uri);
    assert.deepEqual(diagnostics, [], 'closing document should clear diagnostics');
  } finally {
    if (vscode.workspace.textDocuments.includes(document)) {
      await closeDocument(document);
    }
  }
});

test('non-nirqoba documents receive no diagnostics', async () => {
  const document = await openDocument('struct Broken {', 'plaintext');
  try {
    assert.notEqual(document.languageId, 'nirqoba');
    await delay(100);
    assert.deepEqual(vscode.languages.getDiagnostics(document.uri), []);
  } finally {
    await closeDocument(document);
  }
});

test('analysis cache is shared, invalidated on edit and cleared on close', async () => {
  const source = [
    'module cache;',
    'struct Point {',
    '    public int x;',
    '}',
    'int function main() {',
    '    return 0;',
    '}',
    ''
  ].join('\n');
  const document = await openDocument(source);
  try {
    await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', document.uri);
    assert.equal(documentState.hasCachedDocument(document), true, 'symbols should populate the cache');
    const initial = documentState.peekDocumentAnalysis(document);
    assert.ok(initial);
    assert.equal(initial.version, document.version);
    assert.equal(initial.text, source);

    await vscode.commands.executeCommand(
      'vscode.executeCompletionItemProvider',
      document.uri,
      positionOf(source, 'return 0;')
    );
    assert.equal(documentState.peekDocumentAnalysis(document), initial, 'completion should reuse the same cache entry');

    const edited = source.replace(
      'module cache;\n',
      'module cache;\nstruct Added { public int y; }\n'
    );
    await replaceDocument(document, edited);
    await waitFor(
      () => {
        const state = documentState.peekDocumentAnalysis(document);
        return state && state.version === document.version && state.text === edited;
      },
      'cache refresh after edit'
    );
    assert.ok(
      documentState.peekDocumentAnalysis(document).index.symbols.some((symbol) => symbol.name === 'Added'),
      'rebuilt cache should include the added declaration'
    );

    await closeDocument(document);
    await waitFor(() => !documentState.hasCachedDocument(document), 'cache cleanup on close');
    assert.equal(documentState.peekDocumentAnalysis(document), undefined);
  } finally {
    if (vscode.workspace.textDocuments.includes(document)) {
      await closeDocument(document);
    }
  }
});

const DIAGNOSTIC_SETTING_KEYS = ['enabled', 'structural', 'declaration', 'reference', 'showInformation'];

async function setDiagnosticSetting(key, value) {
  const configuration = vscode.workspace.getConfiguration('nirqoba');
  await configuration.update(
    `diagnostics.${key}`,
    value,
    vscode.ConfigurationTarget.Workspace
  );
}

async function resetDiagnosticSettings() {
  const configuration = vscode.workspace.getConfiguration('nirqoba');
  for (const key of DIAGNOSTIC_SETTING_KEYS) {
    await configuration.update(
      `diagnostics.${key}`,
      undefined,
      vscode.ConfigurationTarget.Workspace
    );
  }
}

function diagnosticCodes(document) {
  return vscode.languages
    .getDiagnostics(document.uri)
    .map((diagnostic) => diagnostic.code)
    .sort();
}

const SETTINGS_SOURCE = [
  'module settings;',
  'public public int function value() { return 1; }',
  'int function dup() { return 1; }',
  'int function dup() { return 2; }',
  'int function main(int argc) { return self.value; }',
  'struct Broken {',
  ''
].join('\n');

test('diagnostic settings update live and refresh open documents', async () => {
  const document = await openDocument(SETTINGS_SOURCE);
  try {
    const all = ['NRQ1001', 'NRQ1009', 'NRQ2001', 'NRQ2021', 'NRQ3001'];
    await waitFor(() => diagnosticCodes(document).length === all.length, 'initial diagnostics');
    assert.deepEqual(diagnosticCodes(document), all);

    await setDiagnosticSetting('structural', false);
    await waitFor(
      () => !diagnosticCodes(document).includes('NRQ1001'),
      'structural diagnostics disabled'
    );
    assert.deepEqual(diagnosticCodes(document), ['NRQ2001', 'NRQ2021', 'NRQ3001']);

    await setDiagnosticSetting('declaration', false);
    await waitFor(
      () => diagnosticCodes(document).length === 1,
      'declaration diagnostics disabled'
    );
    assert.deepEqual(diagnosticCodes(document), ['NRQ3001']);

    await setDiagnosticSetting('reference', false);
    await waitFor(() => diagnosticCodes(document).length === 0, 'reference diagnostics disabled');

    await setDiagnosticSetting('reference', true);
    await setDiagnosticSetting('declaration', true);
    await setDiagnosticSetting('structural', true);
    await waitFor(() => diagnosticCodes(document).length === all.length, 'all categories restored');
    assert.deepEqual(diagnosticCodes(document), all);

    await setDiagnosticSetting('showInformation', false);
    await waitFor(
      () => !diagnosticCodes(document).includes('NRQ1009'),
      'information diagnostics hidden'
    );
    assert.deepEqual(diagnosticCodes(document), ['NRQ1001', 'NRQ2001', 'NRQ2021', 'NRQ3001']);

    await setDiagnosticSetting('showInformation', true);
    await setDiagnosticSetting('enabled', false);
    await waitFor(() => diagnosticCodes(document).length === 0, 'diagnostics disabled');
    assert.deepEqual(vscode.languages.getDiagnostics(document.uri), []);

    await replaceDocument(document, SETTINGS_SOURCE.replace('struct Broken {', 'struct Broken { }'));
    await delay(100);
    assert.deepEqual(vscode.languages.getDiagnostics(document.uri), []);

    await replaceDocument(document, SETTINGS_SOURCE);
    await setDiagnosticSetting('enabled', true);
    await waitFor(() => diagnosticCodes(document).length === all.length, 'diagnostics re-enabled');
    assert.deepEqual(diagnosticCodes(document), all);
  } finally {
    await resetDiagnosticSettings();
    if (vscode.workspace.textDocuments.includes(document)) {
      await closeDocument(document);
    }
  }
});

test('disabled diagnostics stay cleared across multiple isolated documents', async () => {
  await setDiagnosticSetting('enabled', false);
  const first = await openDocument(SETTINGS_SOURCE);
  const second = await openDocument('module second;\nstruct Broken {', 'nirqoba');
  try {
    await delay(150);
    assert.deepEqual(vscode.languages.getDiagnostics(first.uri), []);
    assert.deepEqual(vscode.languages.getDiagnostics(second.uri), []);

    await replaceDocument(first, SETTINGS_SOURCE.replace('struct Broken {', 'struct Other {'));
    await delay(100);
    assert.deepEqual(vscode.languages.getDiagnostics(first.uri), []);

    await setDiagnosticSetting('enabled', true);
    await waitFor(
      () => diagnosticCodes(first).includes('NRQ2001') && diagnosticCodes(second).includes('NRQ1001'),
      'diagnostics restored for all open documents'
    );
    assert.deepEqual(diagnosticCodes(first), ['NRQ1001', 'NRQ1009', 'NRQ2001', 'NRQ2021', 'NRQ3001']);
    assert.deepEqual(diagnosticCodes(second), ['NRQ1001']);

    await setDiagnosticSetting('declaration', false);
    await waitFor(
      () => !diagnosticCodes(first).includes('NRQ2001'),
      'declaration diagnostics disabled for first document'
    );
    assert.deepEqual(diagnosticCodes(first), ['NRQ1001', 'NRQ1009', 'NRQ3001']);
    assert.deepEqual(diagnosticCodes(second), ['NRQ1001']);

    await closeDocument(first);
    assert.deepEqual(vscode.languages.getDiagnostics(first.uri), []);
    assert.deepEqual(diagnosticCodes(second), ['NRQ1001']);
  } finally {
    await resetDiagnosticSettings();
    for (const document of [first, second]) {
      if (vscode.workspace.textDocuments.includes(document)) {
        await closeDocument(document);
      }
    }
  }
});

test('providers and navigation keep working while diagnostics are disabled', async () => {
  await setDiagnosticSetting('enabled', false);
  const source = [
    'module nav_settings;',
    '',
    'int function compute(int input) {',
    '    return input + 1;',
    '}',
    '',
    'int function main() {',
    '    return compute(41);',
    '}',
    ''
  ].join('\n');
  const document = await openDocument(source);
  try {
    const callPosition = positionOf(source, 'compute', 1);
    const definitions = await vscode.commands.executeCommand(
      'vscode.executeDefinitionProvider',
      document.uri,
      callPosition
    );
    assert.ok(Array.isArray(definitions) && definitions.length > 0, 'definition should still resolve');
    const definitionRange = definitions[0].range || definitions[0].targetRange;
    assert.equal(definitionRange.start.line, 2);

    const symbols = await vscode.commands.executeCommand(
      'vscode.executeDocumentSymbolProvider',
      document.uri
    );
    assert.ok(Array.isArray(symbols) && symbols.length > 0, 'outline should still be returned');
    assert.ok(symbols.some((symbol) => symbol.name === 'compute'));

    const completions = await vscode.commands.executeCommand(
      'vscode.executeCompletionItemProvider',
      document.uri,
      positionOf(source, 'return compute', 0)
    );
    assert.ok(labelsOf(completions).includes('function'), 'completion should still work');
    assert.deepEqual(vscode.languages.getDiagnostics(document.uri), []);

    await setDiagnosticSetting('enabled', true);
    await waitFor(
      () => diagnosticCodes(document).length === 0,
      'clean document has no diagnostics once enabled'
    );
    assert.deepEqual(vscode.languages.getDiagnostics(document.uri), []);
  } finally {
    await resetDiagnosticSettings();
    if (vscode.workspace.textDocuments.includes(document)) {
      await closeDocument(document);
    }
  }
});

async function codeActionsAt(document, range, kind = vscode.CodeActionKind.QuickFix) {
  const kindValue = kind ? String(kind.value || kind) : undefined;
  const actions = await vscode.commands.executeCommand(
    'vscode.executeCodeActionProvider',
    document.uri,
    range,
    kindValue
  );
  if (!kindValue) {
    return actions;
  }
  return actions.filter((action) => {
    const value = action.kind && String(action.kind.value || action.kind);
    return Boolean(action.edit) && value === kindValue;
  });
}

test('quick fix code actions apply edits and refresh diagnostics immediately', async () => {
  const source = [
    'module quickfix;',
    'public public int function value() { return 1; }',
    'owned shared ptr int p = nullptr;',
    ''
  ].join('\n');
  const otherSource = [
    'module quickfix_other;',
    'private public int function other() { return 2; }',
    ''
  ].join('\n');
  const document = await openDocument(source);
  const other = await openDocument(otherSource);
  try {
    await waitFor(
      () =>
        diagnosticCodes(document).includes('NRQ1009') &&
        diagnosticCodes(document).includes('NRQ1017') &&
        diagnosticCodes(other).includes('NRQ1008'),
      'quick fix diagnostics'
    );
    const visibilityDiagnostic = vscode.languages
      .getDiagnostics(document.uri)
      .find((diagnostic) => diagnostic.code === 'NRQ1009');
    const visibilityActions = await codeActionsAt(document, visibilityDiagnostic.range);
    assert.ok(Array.isArray(visibilityActions) && visibilityActions.length > 0);
    const visibilityAction = visibilityActions.find(
      (action) => action.title === "Remove duplicate visibility modifier 'public'"
    );
    assert.ok(visibilityAction, 'expected duplicate visibility quick fix');
    assert.ok(
      visibilityAction.kind && String(visibilityAction.kind.value || visibilityAction.kind).includes('quickfix'),
      'action should be a quick fix'
    );
    assert.ok(visibilityAction.edit, 'quick fix should carry a workspace edit');

    assert.equal(await vscode.workspace.applyEdit(visibilityAction.edit), true);
    await waitFor(
      () => !diagnosticCodes(document).includes('NRQ1009'),
      'NRQ1009 cleared immediately after quick fix'
    );
    assert.match(document.getText(), /public int function value\(\)/);
    assert.deepEqual(diagnosticCodes(document), ['NRQ1017']);
    assert.deepEqual(diagnosticCodes(other), ['NRQ1008']);

    const staleActions = await codeActionsAt(document, visibilityDiagnostic.range);
    assert.ok(
      !staleActions.some((action) => action.title.includes('Remove duplicate visibility')),
      'fixed diagnostic should no longer offer its quick fix'
    );
    const otherDiagnostic = vscode.languages
      .getDiagnostics(other.uri)
      .find((diagnostic) => diagnostic.code === 'NRQ1008');
    const otherActions = await codeActionsAt(other, otherDiagnostic.range);
    assert.ok(
      otherActions.some(
        (action) => action.title === "Remove conflicting visibility modifier 'public'"
      ),
      'other document should keep its own quick fix'
    );

    const ownershipDiagnostic = vscode.languages
      .getDiagnostics(document.uri)
      .find((diagnostic) => diagnostic.code === 'NRQ1017');
    const ownershipActions = await codeActionsAt(document, ownershipDiagnostic.range);
    const ownershipAction = ownershipActions.find(
      (action) => action.title === "Remove conflicting ownership qualifier 'shared'"
    );
    assert.ok(ownershipAction, 'expected conflicting ownership quick fix');
    assert.equal(await vscode.workspace.applyEdit(ownershipAction.edit), true);
    await waitFor(
      () => diagnosticCodes(document).length === 0,
      'ownership diagnostic cleared after quick fix'
    );
    assert.match(document.getText(), /owned ptr int p = nullptr;/);
    assert.deepEqual(diagnosticCodes(other), ['NRQ1008']);
  } finally {
    for (const item of [document, other]) {
      if (vscode.workspace.textDocuments.includes(item)) {
        await closeDocument(item);
      }
    }
  }
});

test('quick fix actions skip unsupported diagnostics and follow settings', async () => {
  const unsupported = await openDocument(
    [
      'module quickfix_unsupported;',
      'int function dup() { return 1; }',
      'int function dup() { return 2; }',
      ''
    ].join('\n')
  );
  try {
    await waitFor(() => diagnosticCodes(unsupported).includes('NRQ2001'), 'duplicate diagnostic');
    const duplicate = vscode.languages
      .getDiagnostics(unsupported.uri)
      .find((diagnostic) => diagnostic.code === 'NRQ2001');
    assert.deepEqual(await codeActionsAt(unsupported, duplicate.range), []);
  } finally {
    if (vscode.workspace.textDocuments.includes(unsupported)) {
      await closeDocument(unsupported);
    }
  }

  const source = [
    'module quickfix_settings;',
    'public public int function value() { return 1; }',
    ''
  ].join('\n');
  const document = await openDocument(source);
  try {
    await waitFor(() => diagnosticCodes(document).includes('NRQ1009'), 'quick fix setting diagnostic');
    const diagnostic = vscode.languages
      .getDiagnostics(document.uri)
      .find((entry) => entry.code === 'NRQ1009');
    const titles = async () =>
      (await codeActionsAt(document, diagnostic.range)).map((action) => action.title);
    assert.deepEqual(await titles(), ["Remove duplicate visibility modifier 'public'"]);

    await setDiagnosticSetting('showInformation', false);
    await waitFor(() => diagnosticCodes(document).length === 0, 'information hidden');
    assert.deepEqual(await titles(), []);

    await setDiagnosticSetting('showInformation', true);
    await waitFor(() => diagnosticCodes(document).includes('NRQ1009'), 'information restored');
    assert.deepEqual(await titles(), ["Remove duplicate visibility modifier 'public'"]);

    await setDiagnosticSetting('structural', false);
    await waitFor(() => diagnosticCodes(document).length === 0, 'structural disabled');
    assert.deepEqual(await titles(), []);

    await setDiagnosticSetting('structural', true);
    await waitFor(() => diagnosticCodes(document).includes('NRQ1009'), 'structural restored');
    assert.deepEqual(await titles(), ["Remove duplicate visibility modifier 'public'"]);

    await setDiagnosticSetting('enabled', false);
    await waitFor(() => diagnosticCodes(document).length === 0, 'diagnostics disabled');
    assert.deepEqual(await titles(), []);
  } finally {
    await resetDiagnosticSettings();
    if (vscode.workspace.textDocuments.includes(document)) {
      await closeDocument(document);
    }
  }
});

test('quick fix actions handle missing parameter lists and signature-only traits', async () => {
  const source = [
    'module quickfix_more;',
    'int function missing { return 1; }',
    'trait Drawable {',
    '    int function draw();',
    '}',
    ''
  ].join('\n');
  const document = await openDocument(source);
  try {
    await waitFor(
      () =>
        diagnosticCodes(document).includes('NRQ1012') &&
        diagnosticCodes(document).includes('NRQ1007'),
      'missing parameter and trait diagnostics'
    );
    const missing = vscode.languages
      .getDiagnostics(document.uri)
      .find((diagnostic) => diagnostic.code === 'NRQ1012');
    const missingActions = await codeActionsAt(document, missing.range);
    const missingAction = missingActions.find(
      (action) => action.title === "Add missing parameter list '()'"
    );
    assert.ok(missingAction, 'expected missing parameter quick fix');
    assert.equal(await vscode.workspace.applyEdit(missingAction.edit), true);
    await waitFor(
      () => !diagnosticCodes(document).includes('NRQ1012'),
      'NRQ1012 cleared after quick fix'
    );
    assert.match(document.getText(), /int function missing\(\) \{ return 1; \}/);

    const trait = vscode.languages
      .getDiagnostics(document.uri)
      .find((diagnostic) => diagnostic.code === 'NRQ1007');
    const traitActions = await codeActionsAt(document, trait.range);
    const traitAction = traitActions.find(
      (action) => action.title === "Replace 'trait' with 'interface'"
    );
    assert.ok(traitAction, 'expected signature-only trait quick fix');
    assert.equal(await vscode.workspace.applyEdit(traitAction.edit), true);
    await waitFor(
      () => diagnosticCodes(document).length === 0,
      'trait diagnostic cleared after quick fix'
    );
    assert.match(document.getText(), /interface Drawable \{/);
  } finally {
    if (vscode.workspace.textDocuments.includes(document)) {
      await closeDocument(document);
    }
  }
});

const SRC_DIR = path.resolve(__dirname, '..', '..', '..', 'src');
const EDITOR_FIXTURE_DIR = path.resolve(__dirname, '..', '..', 'fixtures', 'editor');
const EDITOR_FILES = {
  showcase: 'editor_showcase.nrqba',
  formatting: 'editor_formatting.nrqba',
  formattingExpected: 'editor_formatting.expected.nrqba',
  incomplete: 'editor_incomplete.nrqba',
  malformed: 'editor_malformed.nrqba'
};

function srcModule(name) {
  return require(path.join(SRC_DIR, name));
}

function editorFixture(name) {
  return fs.readFileSync(path.join(EDITOR_FIXTURE_DIR, name), 'utf8');
}

function textEol(text) {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

function normalizeLineEndings(text) {
  return text.replace(/\r\n/g, '\n');
}

function offsetAtPosition(text, position) {
  let offset = 0;
  for (let line = 0; line < position.line; line += 1) {
    const next = text.indexOf('\n', offset);
    if (next === -1) {
      return text.length;
    }
    offset = next + 1;
  }
  const lineEnd = text.indexOf('\n', offset);
  const lineLength = (lineEnd === -1 ? text.length : lineEnd) - offset;
  return offset + Math.min(position.character, lineLength);
}

function applyTextEdits(text, edits) {
  const sorted = (edits || [])
    .slice()
    .sort(
      (left, right) =>
        offsetAtPosition(text, right.range.start) - offsetAtPosition(text, left.range.start)
    );
  let result = text;
  for (const edit of sorted) {
    const start = offsetAtPosition(text, edit.range.start);
    const end = offsetAtPosition(text, edit.range.end);
    result = result.slice(0, start) + edit.newText + result.slice(end);
  }
  return result;
}

function plainRange(range) {
  return {
    start: { line: range.start.line, character: range.start.character },
    end: { line: range.end.line, character: range.end.character }
  };
}

function rangeContains(outer, inner) {
  const startsBefore =
    outer.start.line < inner.start.line ||
    (outer.start.line === inner.start.line && outer.start.character <= inner.start.character);
  const endsAfter =
    outer.end.line > inner.end.line ||
    (outer.end.line === inner.end.line && outer.end.character >= inner.end.character);
  return startsBefore && endsAfter;
}

function markdownText(value) {
  if (value === undefined || value === null) {
    return '';
  }
  if (typeof value === 'string') {
    return value;
  }
  return typeof value.value === 'string' ? value.value : '';
}

function hoverText(hovers) {
  return (hovers || [])
    .map((hover) => hover.contents)
    .flat()
    .map(markdownText)
    .join('\n');
}

function labelText(label, parentLabel) {
  if (typeof label === 'string') {
    return label;
  }
  if (Array.isArray(label) && typeof parentLabel === 'string') {
    return parentLabel.slice(label[0], label[1]);
  }
  return String(label);
}

function itemLabel(item) {
  return typeof item.label === 'string' ? item.label : item.label && item.label.label;
}

function locationUri(location) {
  return location.uri || location.targetUri;
}

function locationRange(location) {
  return location.range || location.targetRange;
}

function decodeSemanticTokens(data) {
  const decoded = [];
  let line = 0;
  let character = 0;
  for (let index = 0; index + 4 < data.length; index += 5) {
    const deltaLine = data[index];
    const deltaCharacter = data[index + 1];
    const length = data[index + 2];
    const tokenType = data[index + 3];
    const tokenModifiers = data[index + 4];
    line += deltaLine;
    character = deltaLine === 0 ? character + deltaCharacter : deltaCharacter;
    decoded.push({ line, character, length, tokenType, tokenModifiers });
  }
  return decoded;
}

const EDITOR_SETTING_KEYS = [
  'semanticHighlighting.enabled',
  'format.indentWidth',
  'format.useTabs'
];

async function setEditorSetting(key, value) {
  await vscode.workspace
    .getConfiguration('nirqoba')
    .update(key, value, vscode.ConfigurationTarget.Workspace);
}

async function resetEditorSettings() {
  const configuration = vscode.workspace.getConfiguration('nirqoba');
  for (const key of EDITOR_SETTING_KEYS) {
    await configuration.update(key, undefined, vscode.ConfigurationTarget.Workspace);
  }
}

async function waitForResult(probe, label, timeout = 8000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const value = await probe();
    if (value) {
      return value;
    }
    await delay(25);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

function workspaceDirectory() {
  return process.env.NIRQOBA_EXTENSION_HOST_WORKSPACE || os.tmpdir();
}

async function openFileDocument(filePath) {
  const document = await vscode.workspace.openTextDocument(filePath);
  await vscode.window.showTextDocument(document, {
    preview: false,
    viewColumn: vscode.ViewColumn.One
  });
  return document;
}

async function closeIfOpen(document) {
  if (document && vscode.workspace.textDocuments.includes(document)) {
    await closeDocument(document);
  }
}

test('manifest contributes theme-safe editor features and the Nirqoba file icon', async () => {
  const extension = vscode.extensions.getExtension('nirqoba.nirqoba-syntax-highlighter');
  assert.ok(extension, 'extension should be discoverable');
  await extension.activate();
  const manifest = extension.packageJSON;
  assert.equal(manifest.publisher, 'nirqoba');
  assert.equal(manifest.version, '0.10.0');

  const contributes = manifest.contributes;
  assert.equal(contributes.semanticTokenScopes, undefined);
  assert.equal(contributes.configurationDefaults, undefined);
  assert.equal(contributes.colors, undefined);
  assert.equal(contributes.themes, undefined);

  const language = contributes.languages.find((entry) => entry.id === 'nirqoba');
  assert.ok(language, 'nirqoba language contribution should exist');
  assert.deepEqual(language.extensions, ['.nrqba']);
  assert.deepEqual(language.icon, {
    light: './icons/nirqoba-file.png',
    dark: './icons/nirqoba-file.png'
  });
  const iconBytes = fs.readFileSync(
    path.join(extension.extensionPath, 'icons', 'nirqoba-file.png')
  );
  assert.equal(iconBytes.toString('hex', 0, 8), '89504e470d0a1a0a');
  assert.equal(iconBytes.readUInt32BE(16), 32);
  assert.equal(iconBytes.readUInt32BE(20), 32);

  const grammar = contributes.grammars.find((entry) => entry.language === 'nirqoba');
  assert.ok(grammar, 'nirqoba grammar contribution should exist');
  const grammarPath = path.join(extension.extensionPath, grammar.path);
  assert.equal(fs.existsSync(grammarPath), true);
  const grammarText = fs.readFileSync(grammarPath, 'utf8');
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(grammarText), false, 'grammar must not embed hex colors');
  for (const scope of [
    'entity.name.type.visibility.nirqoba',
    'variable.other.binding.nirqoba',
    'variable.other.ownership.nirqoba'
  ]) {
    assert.ok(grammarText.includes(scope), `grammar should declare ${scope}`);
  }

  const properties = contributes.configuration.properties;
  const semantic = properties['nirqoba.semanticHighlighting.enabled'];
  assert.equal(semantic.type, 'boolean');
  assert.equal(semantic.default, true);
  assert.equal(semantic.scope, 'resource');
  const indentWidth = properties['nirqoba.format.indentWidth'];
  assert.equal(indentWidth.type, 'integer');
  assert.equal(indentWidth.default, 4);
  assert.equal(indentWidth.minimum, 1);
  assert.equal(indentWidth.maximum, 8);
  assert.equal(indentWidth.scope, 'resource');
  const useTabs = properties['nirqoba.format.useTabs'];
  assert.equal(useTabs.type, 'boolean');
  assert.equal(useTabs.default, false);
  assert.equal(useTabs.scope, 'resource');

  const filePath = path.join(workspaceDirectory(), 'manifest_association.nrqba');
  fs.writeFileSync(filePath, 'module manifest_association;\n', 'utf8');
  let document;
  try {
    document = await openFileDocument(filePath);
    assert.equal(document.languageId, 'nirqoba');
  } finally {
    await closeIfOpen(document);
    fs.rmSync(filePath, { force: true });
  }
});

test('semantic tokens legend and data match the parser-derived model', async () => {
  const { computeSemanticTokens, encodeSemanticTokens, TOKEN_TYPES, TOKEN_MODIFIERS } =
    srcModule('semanticTokens');
  const { buildSymbolIndex } = srcModule('symbolIndex');
  const source = editorFixture(EDITOR_FILES.showcase);
  const document = await openDocument(source);
  const plain = await openDocument('module plain;\n', 'plaintext');
  try {
    const legend = await vscode.commands.executeCommand(
      'vscode.provideDocumentSemanticTokensLegend',
      document.uri
    );
    assert.ok(legend, 'legend should be returned');
    assert.deepEqual(legend.tokenTypes, [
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
    ]);
    assert.deepEqual(legend.tokenModifiers, [
      'declaration',
      'readonly',
      'static',
      'defaultLibrary'
    ]);
    assert.deepEqual(legend.tokenTypes, [...TOKEN_TYPES]);
    assert.deepEqual(legend.tokenModifiers, [...TOKEN_MODIFIERS]);

    const semantic = await vscode.commands.executeCommand(
      'vscode.provideDocumentSemanticTokens',
      document.uri
    );
    assert.ok(semantic, 'semantic tokens should be returned');
    assert.ok(semantic.data instanceof Uint32Array);
    assert.equal(semantic.data.length, 45 * 5);

    const index = buildSymbolIndex(normalizeLineEndings(document.getText()));
    const expected = Array.from(encodeSemanticTokens(computeSemanticTokens(index)));
    assert.deepEqual(Array.from(semantic.data), expected);

    const decoded = decodeSemanticTokens(semantic.data);
    assert.equal(decoded.length, 45);
    assert.deepEqual(decoded[0], {
      line: 0,
      character: 7,
      length: 15,
      tokenType: legend.tokenTypes.indexOf('namespace'),
      tokenModifiers: 1
    });
    for (const token of decoded) {
      assert.ok(token.tokenType >= 0 && token.tokenType < legend.tokenTypes.length);
      assert.ok(token.tokenModifiers >= 0 && token.tokenModifiers < 1 << legend.tokenModifiers.length);
      assert.ok(token.length > 0);
    }
    assert.equal(documentState.hasCachedDocument(document), true);

    const plainTokens = await vscode.commands.executeCommand(
      'vscode.provideDocumentSemanticTokens',
      plain.uri
    );
    assert.equal(plainTokens, undefined, 'non-Nirqoba documents receive no semantic tokens');
  } finally {
    await closeIfOpen(plain);
    await closeIfOpen(document);
  }
});

test('semantic highlighting setting toggles parser work live', async () => {
  await resetEditorSettings();
  await resetDiagnosticSettings();
  const showcase = await openDocument(editorFixture(EDITOR_FILES.showcase));
  let disabledDoc;
  try {
    const show = await vscode.commands.executeCommand(
      'vscode.provideDocumentSemanticTokens',
      showcase.uri
    );
    assert.ok(show && show.data.length === 45 * 5);

    await setDiagnosticSetting('enabled', false);
    await waitFor(() => diagnosticCodes(showcase).length === 0, 'diagnostics off');
    await setEditorSetting('semanticHighlighting.enabled', false);
    await waitForResult(async () => {
      const tokens = await vscode.commands.executeCommand(
        'vscode.provideDocumentSemanticTokens',
        showcase.uri
      );
      return tokens === undefined;
    }, 'semantic tokens disabled for open document');

    disabledDoc = await openDocument('module disabled_semantic;\n');
    assert.equal(documentState.hasCachedDocument(disabledDoc), false);
    assert.equal(
      await vscode.commands.executeCommand('vscode.provideDocumentSemanticTokens', disabledDoc.uri),
      undefined
    );
    assert.equal(documentState.hasCachedDocument(disabledDoc), false);
    assert.equal(documentState.peekDocumentAnalysis(disabledDoc), undefined);

    await resetEditorSettings();
    const restored = await waitForResult(async () => {
      const tokens = await vscode.commands.executeCommand(
        'vscode.provideDocumentSemanticTokens',
        disabledDoc.uri
      );
      return tokens && tokens.data.length > 0 ? tokens : undefined;
    }, 'semantic tokens restored on demand');
    assert.ok(restored.data.length > 0);
    assert.equal(documentState.hasCachedDocument(disabledDoc), true);
    assert.equal(documentState.hasCachedDocument(showcase), true);
  } finally {
    await resetEditorSettings();
    await resetDiagnosticSettings();
    await closeIfOpen(disabledDoc);
    await closeIfOpen(showcase);
  }
});

test('document formatting applies the fixture snapshot and respects live indentation settings', async () => {
  await resetEditorSettings();
  const source = editorFixture(EDITOR_FILES.formatting);
  const expectedLf = editorFixture(EDITOR_FILES.formattingExpected);
  const document = await openDocument(source);
  try {
    const original = document.getText();
    const eol = textEol(original);
    const expected = eol === '\r\n' ? expectedLf.replace(/\n/g, '\r\n') : expectedLf;
    assert.equal(normalizeLineEndings(original), source);

    const edits = await vscode.commands.executeCommand(
      'vscode.executeFormatDocumentProvider',
      document.uri,
      { tabSize: 4, insertSpaces: true }
    );
    assert.ok(Array.isArray(edits) && edits.length > 0, 'formatting should return edits');
    assert.equal(applyTextEdits(original, edits), expected);

    const formattedDocument = await openDocument(expected);
    try {
      const repeat = await vscode.commands.executeCommand(
        'vscode.executeFormatDocumentProvider',
        formattedDocument.uri,
        { tabSize: 4, insertSpaces: true }
      );
      assert.equal((repeat || []).length, 0, 'formatting formatted text should be a no-op');
    } finally {
      await closeIfOpen(formattedDocument);
    }

    const unsafeDocument = await openDocument('module unsafe;\nint function f() {\n    return 1;\n');
    try {
      const unsafeEdits = await vscode.commands.executeCommand(
        'vscode.executeFormatDocumentProvider',
        unsafeDocument.uri,
        { tabSize: 4, insertSpaces: true }
      );
      assert.equal((unsafeEdits || []).length, 0, 'unbalanced documents stay untouched');
    } finally {
      await closeIfOpen(unsafeDocument);
    }

    const crlfPath = path.join(workspaceDirectory(), 'format_crlf.nrqba');
    const crlfSource = ['module format_crlf;', 'int function f(){', 'return 1;', '}', ''].join(
      '\r\n'
    );
    fs.writeFileSync(crlfPath, crlfSource, 'utf8');
    let crlfDocument;
    try {
      crlfDocument = await openFileDocument(crlfPath);
      assert.equal(crlfDocument.getText().includes('\r\n'), true);
      const crlfEdits = await vscode.commands.executeCommand(
        'vscode.executeFormatDocumentProvider',
        crlfDocument.uri,
        { tabSize: 4, insertSpaces: true }
      );
      const crlfText = applyTextEdits(crlfDocument.getText(), crlfEdits);
      assert.equal(
        crlfText,
        ['module format_crlf;', 'int function f() {', '    return 1;', '}', ''].join('\r\n')
      );
      assert.equal(/(^|[^\r])\n/.test(crlfText), false, 'CRLF output should not contain bare LF');
    } finally {
      await closeIfOpen(crlfDocument);
      fs.rmSync(crlfPath, { force: true });
    }

    await replaceDocument(
      document,
      ['module settings;', 'int function f(){', 'return 1;', '}'].join(eol)
    );
    await setEditorSetting('format.indentWidth', 2);
    const widthTwo = await waitForResult(async () => {
      const current = await vscode.commands.executeCommand(
        'vscode.executeFormatDocumentProvider',
        document.uri,
        { tabSize: 4, insertSpaces: true }
      );
      return applyTextEdits(document.getText(), current);
    }, 'indent width 2 formatting');
    assert.equal(
      widthTwo,
      ['module settings;', 'int function f() {', '  return 1;', '}'].join(eol)
    );

    await setEditorSetting('format.useTabs', true);
    const tabbed = await waitForResult(async () => {
      const current = await vscode.commands.executeCommand(
        'vscode.executeFormatDocumentProvider',
        document.uri,
        { tabSize: 4, insertSpaces: true }
      );
      const text = applyTextEdits(document.getText(), current);
      return text.includes('\treturn 1;') ? text : undefined;
    }, 'tab formatting');
    assert.equal(
      tabbed,
      ['module settings;', 'int function f() {', '\treturn 1;', '}'].join(eol)
    );
  } finally {
    await resetEditorSettings();
    await closeIfOpen(document);
  }
});

test('range formatting edits only the requested lines', async () => {
  const lines = [
    'module range_format;',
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
  const document = await openDocument(lines.join('\n'));
  try {
    const original = document.getText();
    const eol = textEol(original);
    const sourceLines = original.split(eol);
    const edits = await vscode.commands.executeCommand(
      'vscode.executeFormatRangeProvider',
      document.uri,
      new vscode.Range(4, 0, 7, 0),
      { tabSize: 4, insertSpaces: true }
    );
    assert.ok(Array.isArray(edits) && edits.length > 0, 'range formatting should return edits');
    const formatted = applyTextEdits(original, edits).split(eol);
    assert.deepEqual(formatted.slice(4, 7), [
      'int function b() {',
      '    if (true) {',
      '        return 2;'
    ]);
    for (const line of [0, 1, 2, 3, 7, 8, 9, 10, 11, 12]) {
      assert.equal(formatted[line], sourceLines[line], `line ${line} stays untouched`);
    }

    const exclusive = await vscode.commands.executeCommand(
      'vscode.executeFormatRangeProvider',
      document.uri,
      new vscode.Range(4, 0, 6, 0),
      { tabSize: 4, insertSpaces: true }
    );
    const exclusiveText = applyTextEdits(original, exclusive);
    assert.equal(exclusiveText.includes('int function b() {'), true);
    assert.equal(exclusiveText.includes('    if (true) {'), true);
    assert.equal(exclusiveText.includes('        return 2;'), false, 'exclusive end line stays untouched');
    const exclusiveLines = exclusiveText.split(eol);
    assert.equal(exclusiveLines[6], sourceLines[6]);
    assert.equal(exclusiveLines[7], sourceLines[7]);

    const outOfRange = await vscode.commands.executeCommand(
      'vscode.executeFormatRangeProvider',
      document.uri,
      new vscode.Range(90, 0, 95, 0),
      { tabSize: 4, insertSpaces: true }
    );
    assert.equal((outOfRange || []).length, 0);
  } finally {
    await closeIfOpen(document);
  }
});

test('on-type formatting reacts to braces and newlines only', async () => {
  const source = [
    'module on_type;',
    'int function f() {',
    '    if (true) {',
    'return 1;',
    '}',
    '}',
    ''
  ].join('\n');
  const document = await openDocument(source);
  try {
    const original = document.getText();
    const eol = textEol(original);
    const lines = original.split(eol);
    const braceLine = 4;
    assert.equal(lines[braceLine], '}');

    const braceEdits = await vscode.commands.executeCommand(
      'vscode.executeFormatOnTypeProvider',
      document.uri,
      new vscode.Position(braceLine, 0),
      '}',
      { tabSize: 4, insertSpaces: true }
    );
    assert.ok(Array.isArray(braceEdits) && braceEdits.length === 1);
    const braced = applyTextEdits(original, braceEdits);
    assert.equal(braced.split(eol)[braceLine], '    }');
    assert.equal(
      normalizeLineEndings(braced),
      [
        'module on_type;',
        'int function f() {',
        '    if (true) {',
        'return 1;',
        '    }',
        '}',
        ''
      ].join('\n')
    );

    const newlineEdits = await vscode.commands.executeCommand(
      'vscode.executeFormatOnTypeProvider',
      document.uri,
      new vscode.Position(braceLine, 0),
      '\n',
      { tabSize: 4, insertSpaces: true }
    );
    assert.equal(applyTextEdits(original, newlineEdits), braced);

    const innerEdits = await vscode.commands.executeCommand(
      'vscode.executeFormatOnTypeProvider',
      document.uri,
      new vscode.Position(3, 0),
      '}',
      { tabSize: 4, insertSpaces: true }
    );
    assert.ok(Array.isArray(innerEdits) && innerEdits.length === 1);
    assert.equal(applyTextEdits(original, innerEdits).split(eol)[3], '        return 1;');

    for (const character of [';', 'x']) {
      const unrelated = await vscode.commands.executeCommand(
        'vscode.executeFormatOnTypeProvider',
        document.uri,
        new vscode.Position(braceLine, 0),
        character,
        { tabSize: 4, insertSpaces: true }
      );
      assert.equal((unrelated || []).length, 0, `trigger ${JSON.stringify(character)} should be ignored`);
    }

    const unsafeDocument = await openDocument('module unsafe;\nint function f() {\nreturn 1;\n');
    try {
      const unsafe = await vscode.commands.executeCommand(
        'vscode.executeFormatOnTypeProvider',
        unsafeDocument.uri,
        new vscode.Position(2, 0),
        '\n',
        { tabSize: 4, insertSpaces: true }
      );
      assert.equal((unsafe || []).length, 0, 'unbalanced documents stay untouched on type');
    } finally {
      await closeIfOpen(unsafeDocument);
    }

    await setEditorSetting('format.useTabs', true);
    const tabbed = await waitForResult(async () => {
      const editsForTabs = await vscode.commands.executeCommand(
        'vscode.executeFormatOnTypeProvider',
        document.uri,
        new vscode.Position(braceLine, 0),
        '}',
        { tabSize: 4, insertSpaces: true }
      );
      const text = applyTextEdits(original, editsForTabs);
      return text.split(eol)[braceLine] === '\t}' ? text : undefined;
    }, 'on-type formatting with tabs');
    assert.equal(tabbed.split(eol)[braceLine], '\t}');
  } finally {
    await resetEditorSettings();
    await closeIfOpen(document);
  }
});

test('signature help returns verified signatures and stays silent for unknown receivers', async () => {
  const lines = [
    'module signature_host;',
    'int function combine(int left, int right) {',
    '    return left + right;',
    '}',
    'int function main() {',
    '    let int total = combine(10, ',
    '    return total;',
    '}',
    ''
  ];
  const document = await openDocument(lines.join('\n'));
  try {
    const text = document.getText();
    const combinePosition = positionAt(text, text.indexOf('combine(10, ') + 'combine(10, '.length);
    const help = await vscode.commands.executeCommand(
      'vscode.executeSignatureHelpProvider',
      document.uri,
      combinePosition,
      '('
    );
    assert.ok(help, 'signature help should be returned for a verified call');
    assert.equal(help.activeSignature, 0);
    assert.equal(help.activeParameter, 1);
    assert.equal(help.signatures.length, 1);
    const signature = help.signatures[0];
    assert.equal(signature.label, 'int function combine(int left, int right)');
    assert.deepEqual(
      signature.parameters.map((parameter) => labelText(parameter.label, signature.label)),
      ['int left', 'int right']
    );
    assert.equal(markdownText(signature.documentation), '');

    const receiverLines = lines.slice();
    receiverLines[5] = '    let int total = item.current(';
    const receiverDoc = await openDocument(receiverLines.join('\n'));
    try {
      const receiverSource = receiverDoc.getText();
      const receiverPosition = positionAt(
        receiverSource,
        receiverSource.indexOf('item.current(') + 'item.current('.length
      );
      const receiverHelp = await vscode.commands.executeCommand(
        'vscode.executeSignatureHelpProvider',
        receiverDoc.uri,
        receiverPosition,
        '('
      );
      assert.equal(receiverHelp, undefined, 'unknown receivers receive no signature');
    } finally {
      await closeIfOpen(receiverDoc);
    }

    const builtinText = [
      'module builtin_signature;',
      'int function main() {',
      '    let int count = print(',
      '}',
      ''
    ].join('\n');
    const builtinDoc = await openDocument(builtinText);
    try {
      const builtinSource = builtinDoc.getText();
      const builtinPosition = positionAt(
        builtinSource,
        builtinSource.indexOf('print(') + 'print('.length
      );
      const builtinHelp = await vscode.commands.executeCommand(
        'vscode.executeSignatureHelpProvider',
        builtinDoc.uri,
        builtinPosition,
        '('
      );
      assert.ok(builtinHelp, 'documented builtin should return a signature');
      assert.equal(builtinHelp.signatures[0].label, 'print(value);');
      assert.equal(
        markdownText(builtinHelp.signatures[0].documentation),
        'Built-in output function for scalars, booleans, characters and strings.'
      );
      assert.equal(builtinHelp.activeParameter, 0);
    } finally {
      await closeIfOpen(builtinDoc);
    }

    const idle = await vscode.commands.executeCommand(
      'vscode.executeSignatureHelpProvider',
      document.uri,
      new vscode.Position(0, 0),
      '('
    );
    assert.equal(idle, undefined);
  } finally {
    await closeIfOpen(document);
  }
});

test('folding ranges follow declarations, comments and import groups', async () => {
  const source = editorFixture(EDITOR_FILES.showcase);
  const document = await openDocument(source);
  const plain = await openDocument('plain text without blocks;\n', 'plaintext');
  try {
    const ranges = await vscode.commands.executeCommand(
      'vscode.executeFoldingRangeProvider',
      document.uri
    );
    assert.ok(Array.isArray(ranges));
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

    const plainRanges = await vscode.commands.executeCommand(
      'vscode.executeFoldingRangeProvider',
      plain.uri
    );
    assert.equal((plainRanges || []).length, 0);

    const malformed = editorFixture(EDITOR_FILES.malformed);
    const malformedDoc = await openDocument(malformed);
    try {
      const malformedRanges = await vscode.commands.executeCommand(
        'vscode.executeFoldingRangeProvider',
        malformedDoc.uri
      );
      assert.ok(Array.isArray(malformedRanges));
      const lineCount = malformedDoc.lineCount;
      for (const range of malformedRanges) {
        assert.ok(range.start >= 0 && range.end > range.start && range.end < lineCount);
      }
    } finally {
      await closeIfOpen(malformedDoc);
    }
  } finally {
    await closeIfOpen(plain);
    await closeIfOpen(document);
  }
});

test('selection ranges expand from token to full document through real structure', async () => {
  const { buildSymbolIndex } = srcModule('symbolIndex');
  const { chainForOffset } = srcModule('selectionRanges');
  const source = editorFixture(EDITOR_FILES.showcase);
  const document = await openDocument(source);
  try {
    const text = document.getText();
    const lines = text.split(/\r?\n/);
    const targetLine = 12;
    const targetCharacter = 15;
    assert.equal(lines[targetLine].slice(targetCharacter, targetCharacter + 4), 'self');
    const secondLine = 34;
    const secondCharacter = lines[secondLine].indexOf('combine') + 1;

    const chains = await vscode.commands.executeCommand(
      'vscode.executeSelectionRangeProvider',
      document.uri,
      [
        new vscode.Position(targetLine, targetCharacter),
        new vscode.Position(secondLine, secondCharacter)
      ]
    );
    assert.ok(Array.isArray(chains) && chains.length === 2);

    const collect = (node) => {
      const collected = [];
      for (let cursor = node; cursor; cursor = cursor.parent) {
        collected.push(plainRange(cursor.range));
      }
      return collected;
    };

    const first = collect(chains[0]);
    assert.ok(first.length >= 4, 'selection chain should include structural ranges');
    assert.deepEqual(first[0], {
      start: { line: targetLine, character: 15 },
      end: { line: targetLine, character: 19 }
    });
    for (let index = 1; index < first.length; index += 1) {
      assert.equal(
        rangeContains(first[index], first[index - 1]),
        true,
        `range ${index} should contain the inner range`
      );
    }
    assert.deepEqual(first[first.length - 1], {
      start: { line: 0, character: 0 },
      end: { line: lines.length - 1, character: lines[lines.length - 1].length }
    });

    const index = buildSymbolIndex(normalizeLineEndings(text));
    let offset = 0;
    for (let line = 0; line < targetLine; line += 1) {
      offset += lines[line].length + 1;
    }
    offset += targetCharacter;
    const structural = chainForOffset(index, offset);
    let cursorIndex = 0;
    for (const expected of structural) {
      while (
        cursorIndex < first.length &&
        JSON.stringify(first[cursorIndex]) !== JSON.stringify(expected)
      ) {
        cursorIndex += 1;
      }
      assert.ok(
        cursorIndex < first.length,
        `selection chain should include structural range ${JSON.stringify(expected)}`
      );
      cursorIndex += 1;
    }

    const second = collect(chains[1]);
    assert.equal(second[0].start.line, secondLine);
    assert.equal(
      second[0].end.character - second[0].start.character,
      'combine'.length,
      'first selection range should be the combine token'
    );
    assert.equal(rangeContains(second[second.length - 1], second[0]), true);
    assert.equal(second[second.length - 1].end.line, lines.length - 1);
  } finally {
    await closeIfOpen(document);
  }
});

test('scope-aware completion offers locals, generics, self and type members without cached diagnostics', async () => {
  await resetDiagnosticSettings();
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
  await setDiagnosticSetting('enabled', false);
  const document = await openDocument(lines.join('\n'));
  try {
    assert.equal(documentState.hasCachedDocument(document), false);
    const text = document.getText();
    const complete = (position) =>
      vscode.commands.executeCommand('vscode.executeCompletionItemProvider', document.uri, position);

    const typePosition = positionAt(text, text.lastIndexOf('    let ') + '    let '.length);
    const typeResult = await complete(typePosition);
    const typeItems = typeResult.items || [];
    const typeLabels = labelsOf(typeResult);
    assert.ok(typeLabels.includes('Box'), 'type completion should include Box');
    assert.ok(typeLabels.includes('int'), 'type completion should include int');
    assert.ok(!typeLabels.includes('function'), 'keywords are not offered in type position');
    assert.ok(!typeLabels.includes('T'), 'generic parameter is out of scope in main');
    const boxItem = typeItems.find((item) => itemLabel(item) === 'Box');
    assert.ok(boxItem);
    assert.equal(boxItem.kind, vscode.CompletionItemKind.TypeParameter);
    assert.equal(documentState.hasCachedDocument(document), true, 'completion should analyze on demand');

    const genericPosition = positionAt(text, text.indexOf('let T copy') + 'let '.length);
    const genericResult = await complete(genericPosition);
    const genericLabels = labelsOf(genericResult);
    const genericT = (genericResult.items || []).find((item) => itemLabel(item) === 'T');
    assert.ok(genericT, 'generic parameter T should be offered inside Box');
    assert.equal(genericT.kind, vscode.CompletionItemKind.TypeParameter);
    assert.equal(genericT.detail, 'generic parameter');
    assert.ok(genericLabels.includes('Box'));
    assert.ok(!genericLabels.includes('function'));

    const selfPosition = positionAt(text, text.indexOf('self.') + 'self.'.length);
    const selfResult = await complete(selfPosition);
    const selfItems = selfResult.items || [];
    const valueItem = selfItems.find((item) => itemLabel(item) === 'value');
    const getItem = selfItems.find((item) => itemLabel(item) === 'get');
    assert.ok(valueItem, 'self completion should include value');
    assert.ok(getItem, 'self completion should include get');
    assert.equal(valueItem.kind, vscode.CompletionItemKind.Field);
    assert.equal(getItem.kind, vscode.CompletionItemKind.Method);

    const localPosition = positionAt(text, text.indexOf('return copy') + 'return '.length);
    const localResult = await complete(localPosition);
    const localItems = localResult.items || [];
    const localLabels = labelsOf(localResult);
    assert.ok(localLabels.includes('copy'));
    assert.ok(localLabels.includes('T'));
    assert.ok(localLabels.includes('value'));
    assert.equal(localLabels.filter((label) => label === 'copy').length, 1);
    const copyItem = localItems.find((item) => itemLabel(item) === 'copy');
    assert.equal(copyItem.kind, vscode.CompletionItemKind.Variable);
  } finally {
    await resetDiagnosticSettings();
    await closeIfOpen(document);
  }

  const qualifiedText = lines
    .slice(0, 9)
    .concat(['    let Box<int> item = Box.', '}'])
    .join('\n');
  const qualifiedDocument = await openDocument(qualifiedText);
  try {
    const qualifiedSource = qualifiedDocument.getText();
    const qualifiedPosition = positionAt(
      qualifiedSource,
      qualifiedSource.indexOf('= Box.') + '= Box.'.length
    );
    const qualifiedResult = await vscode.commands.executeCommand(
      'vscode.executeCompletionItemProvider',
      qualifiedDocument.uri,
      qualifiedPosition
    );
    const qualifiedItems = qualifiedResult.items || [];
    const valueMatches = qualifiedItems.filter((item) => itemLabel(item) === 'value');
    const getMatches = qualifiedItems.filter((item) => itemLabel(item) === 'get');
    assert.equal(valueMatches.length, 1, 'type-qualified completion should offer value');
    assert.equal(getMatches.length, 1, 'type-qualified completion should offer get');
    assert.equal(valueMatches[0].kind, vscode.CompletionItemKind.Field);
    assert.equal(getMatches[0].kind, vscode.CompletionItemKind.Method);
  } finally {
    await closeIfOpen(qualifiedDocument);
  }
});

test('hover and definition resolve locals, generics, self members and parameters in the editor', async () => {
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
  const document = await openDocument(lines.join('\n'));
  const unknown = await openDocument('zzz;');
  const paramDocument = await openDocument(
    'module p;\nint function add(int a, int b) { return a + b; }'
  );
  try {
    const hoverAt = (doc, position) =>
      vscode.commands.executeCommand('vscode.executeHoverProvider', doc.uri, position);
    const definitionAt = (doc, position) =>
      vscode.commands.executeCommand('vscode.executeDefinitionProvider', doc.uri, position);
    const expectDefinition = (definitions, doc, range) => {
      assert.ok(Array.isArray(definitions) && definitions.length > 0, 'definition should resolve');
      assert.equal(locationUri(definitions[0]).toString(), doc.uri.toString());
      assert.deepEqual(plainRange(locationRange(definitions[0])), range);
    };

    const copyPosition = new vscode.Position(5, lines[5].indexOf('copy') + 1);
    const copyHovers = await hoverAt(document, copyPosition);
    const copyText = hoverText(copyHovers);
    assert.match(copyText, /\*\*copy\*\* - `let` binding/);
    assert.match(copyText, /```\w*\r?\nlet\r?\n```/);
    assert.equal(copyText.includes('\u2014'), false, 'hover text should not use em dashes');
    assert.ok(copyHovers[0].range, 'hover should include a range');
    assert.deepEqual(plainRange(copyHovers[0].range), {
      start: { line: 5, character: 15 },
      end: { line: 5, character: 19 }
    });
    expectDefinition(await definitionAt(document, copyPosition), document, {
      start: { line: 4, character: 14 },
      end: { line: 4, character: 18 }
    });

    const genericPosition = new vscode.Position(2, lines[2].indexOf('T'));
    const genericText = hoverText(await hoverAt(document, genericPosition));
    assert.match(genericText, /\*\*T\*\* - type parameter/);
    expectDefinition(await definitionAt(document, genericPosition), document, {
      start: { line: 1, character: 11 },
      end: { line: 1, character: 12 }
    });

    const valuePosition = new vscode.Position(
      4,
      lines[4].indexOf('self.') + 'self.'.length + 1
    );
    const valueHovers = await hoverAt(document, valuePosition);
    const valueText = hoverText(valueHovers);
    assert.match(valueText, /\*\*value\*\* - field of `Box`/);
    assert.match(valueText, /```\w*\r?\npublic T value\r?\n```/);
    assert.deepEqual(plainRange(valueHovers[0].range), {
      start: { line: 4, character: 26 },
      end: { line: 4, character: 31 }
    });
    expectDefinition(await definitionAt(document, valuePosition), document, {
      start: { line: 2, character: 13 },
      end: { line: 2, character: 18 }
    });

    const paramSource = paramDocument.getText();
    const paramLines = paramSource.split(/\r?\n/);
    const paramPosition = new vscode.Position(
      1,
      paramLines[1].indexOf('return a') + 'return '.length
    );
    const paramHovers = await hoverAt(paramDocument, paramPosition);
    const paramText = hoverText(paramHovers);
    assert.match(paramText, /\*\*a\*\* - parameter/);
    assert.match(paramText, /```\w*\r?\nint a\r?\n```/);
    assert.equal(paramText.includes('\u2014'), false);
    expectDefinition(await definitionAt(paramDocument, paramPosition), paramDocument, {
      start: { line: 1, character: 21 },
      end: { line: 1, character: 22 }
    });

    const unknownHovers = await hoverAt(unknown, new vscode.Position(0, 1));
    assert.equal((unknownHovers || []).length, 0, 'unknown tokens receive no hover');
    const unknownDefinitions = await definitionAt(unknown, new vscode.Position(0, 1));
    assert.equal((unknownDefinitions || []).length, 0, 'unknown tokens receive no definition');
  } finally {
    await closeIfOpen(paramDocument);
    await closeIfOpen(unknown);
    await closeIfOpen(document);
  }
});

async function run() {
  let failed = 0;
  const filter = process.env.NIRQOBA_EH_FILTER;
  const selected = filter ? tests.filter((entry) => entry.name.includes(filter)) : tests;
  for (const entry of selected) {
    try {
      await entry.fn();
      console.log(`PASS ${entry.name}`);
    } catch (error) {
      failed += 1;
      console.error(`FAIL ${entry.name}`);
      console.error(error && error.stack ? error.stack : error);
    }
  }

  console.log(`Extension Host tests: ${selected.length - failed}/${selected.length} passed`);
  if (failed > 0) {
    throw new Error(`${failed} Extension Host test(s) failed`);
  }
}

module.exports = { run };
