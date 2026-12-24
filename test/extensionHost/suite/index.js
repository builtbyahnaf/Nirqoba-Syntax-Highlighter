'use strict';

const assert = require('node:assert/strict');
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

async function closeDocument(document) {
  if (!document.isUntitled && document.isDirty) {
    await document.save();
  }
  const matchingTabs = vscode.window.tabGroups.all
    .flatMap((group) => group.tabs)
    .filter(
      (tab) =>
        tab.input instanceof vscode.TabInputText &&
        tab.input.uri.toString() === document.uri.toString()
    );
  for (const tab of matchingTabs) {
    await vscode.window.tabGroups.close(tab);
  }
  await waitFor(
    () => !vscode.workspace.textDocuments.includes(document),
    `closing ${document.uri.toString()}`
  );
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

async function run() {
  let failed = 0;
  for (const entry of tests) {
    try {
      await entry.fn();
      console.log(`PASS ${entry.name}`);
    } catch (error) {
      failed += 1;
      console.error(`FAIL ${entry.name}`);
      console.error(error && error.stack ? error.stack : error);
    }
  }

  console.log(`Extension Host tests: ${tests.length - failed}/${tests.length} passed`);
  if (failed > 0) {
    throw new Error(`${failed} Extension Host test(s) failed`);
  }
}

module.exports = { run };
