'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const RUNTIME_FILES = [
  'src/extension.js',
  'src/languageService.js',
  'src/parser.js',
  'src/languageData.js',
  'src/symbolIndex.js',
  'src/documentState.js',
  'src/diagnosticCatalog.js',
  'src/diagnosticShared.js',
  'src/diagnosticStructural.js',
  'src/diagnosticSymbols.js',
  'src/diagnosticDeclarations.js',
  'src/diagnostics.js',
  'src/quickFixes.js',
  'src/structure.js',
  'src/semanticTokens.js',
  'src/signatureHelp.js',
  'src/formatter.js',
  'src/foldingRanges.js',
  'src/selectionRanges.js'
];

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

test('runtime code has no network, process or language-server access', () => {
  const rules = [
    [/\bchild_process\b/, 'child process access'],
    [/\b(?:spawn|execFile|execSync|spawnSync)\s*\(/, 'process execution'],
    [/\brequire\(\s*['"](?:cluster|dgram|dns|http|https|net|tls|worker_threads)['"]\s*\)/, 'network module'],
    [/\bfetch\s*\(/, 'fetch call'],
    [/XMLHttpRequest|WebSocket/, 'browser network API'],
    [/vscode-language(?:server|client)|LanguageClient|language-server/i, 'language server']
  ];

  for (const file of RUNTIME_FILES) {
    const source = read(file);
    for (const [pattern, label] of rules) {
      assert.ok(!pattern.test(source), `${file} contains ${label}`);
    }
  }
});

test('manifest is fully offline', () => {
  assert.equal(pkg.main, './src/extension.js');
  assert.ok(pkg.activationEvents.includes('onLanguage:nirqoba'));
  assert.ok(!pkg.dependencies || Object.keys(pkg.dependencies).length === 0);
  assert.ok(!pkg.extensionDependencies);
  assert.ok(!pkg.extensionPack);

  const contributions = Object.keys(pkg.contributes || {});
  assert.ok(!contributions.some((name) => /server|lsp/i.test(name)));
  assert.ok(contributions.includes('languages'));
  assert.ok(contributions.includes('grammars'));
  assert.ok(contributions.includes('snippets'));
});

test('runtime code does not call a compiler or external executable', () => {
  for (const file of RUNTIME_FILES) {
    const source = read(file);
    assert.ok(!/\.exe\b/i.test(source), `${file} references an executable`);
    assert.ok(!/\bnirqoba(?:c)?\s+(?:build|run|check)\b/i.test(source), `${file} calls the compiler`);
  }
});

test('all runtime resources exist and are not ignored', () => {
  const required = [
    'README.md',
    'CHANGELOG.md',
    'LICENSE',
    'language-configuration.json',
    'icons/nirqoba-file.png',
    'syntaxes/nirqoba.tmLanguage.json',
    'snippets/nirqoba.json',
    'src/extension.js',
    'src/languageService.js',
    'src/parser.js',
    'src/languageData.js',
    'src/symbolIndex.js',
    'src/documentState.js',
    'src/diagnosticCatalog.js',
    'src/diagnosticShared.js',
    'src/diagnosticStructural.js',
    'src/diagnosticSymbols.js',
    'src/diagnosticDeclarations.js',
    'src/diagnostics.js',
    'src/quickFixes.js',
    'src/structure.js',
    'src/semanticTokens.js',
    'src/signatureHelp.js',
    'src/formatter.js',
    'src/foldingRanges.js',
    'src/selectionRanges.js'
  ];

  for (const file of required) {
    assert.ok(fs.existsSync(path.join(root, file)), `missing runtime resource ${file}`);
  }

  const ignored = read('.vscodeignore')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  for (const pattern of ['test/**', 'scripts/**', 'node_modules/**', 'context/**']) {
    assert.ok(ignored.includes(pattern), `${pattern} must be excluded from the VSIX`);
  }

  for (const file of required) {
    assert.ok(!ignored.includes(file), `${file} must be packaged`);
  }
});

test('runtime folders contain no language server files', () => {
  for (const directory of ['src']) {
    for (const entry of fs.readdirSync(path.join(root, directory))) {
      assert.ok(
        !/(?:^|[-_.])(?:lsp|server)(?:[-_.]|$)/i.test(entry),
        `server file found: ${directory}/${entry}`
      );
    }
  }
});

test('no runtime dependency is installed', () => {
  const lock = JSON.parse(read('package-lock.json'));
  const rootPackage = lock.packages && lock.packages[''];

  assert.ok(!rootPackage || !rootPackage.dependencies || Object.keys(rootPackage.dependencies).length === 0);
  assert.ok(!fs.existsSync(path.join(root, 'node_modules', 'vscode-languageserver')));
  assert.ok(!fs.existsSync(path.join(root, 'node_modules', 'vscode-languageclient')));
});

test('bundled snippet and grammar files remain local static assets', () => {
  const grammar = read('syntaxes/nirqoba.tmLanguage.json');
  const snippets = read('snippets/nirqoba.json');

  assert.doesNotThrow(() => JSON.parse(grammar));
  assert.doesNotThrow(() => JSON.parse(snippets));
  assert.ok(!/https?:\/\//.test(grammar), 'grammar must not reference a remote URL');
  assert.ok(!/https?:\/\//.test(snippets), 'snippets must not reference a remote URL');
});
