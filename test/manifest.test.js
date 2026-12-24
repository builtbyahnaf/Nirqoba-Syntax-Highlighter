'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

function exists(relativePath) {
  return fs.existsSync(path.join(root, relativePath));
}

test('manifest metadata is valid', () => {
  assert.equal(pkg.name, 'nirqoba-syntax-highlighter');
  assert.equal(pkg.displayName, 'Nirqoba');
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.ok(pkg.publisher.length > 0, 'publisher is required for packaging');
  assert.equal(pkg.license, 'MIT');
  assert.match(pkg.engines.vscode, /^\^1\.\d+\.\d+$/);
  assert.ok(pkg.description.length > 20);
  assert.ok(pkg.categories.includes('Programming Languages'));
});

test('manifest points at files that exist', () => {
  assert.ok(exists('README.md'));
  assert.ok(exists('CHANGELOG.md'));
  assert.ok(exists('LICENSE'));
  if (pkg.main) {
    assert.ok(exists(pkg.main), `main entry ${pkg.main} is missing`);
  }

  const [language] = pkg.contributes.languages;
  assert.ok(exists(language.configuration), 'language configuration is missing');

  const [grammar] = pkg.contributes.grammars;
  assert.ok(exists(grammar.path), 'grammar file is missing');

  const [snippet] = pkg.contributes.snippets;
  assert.ok(exists(snippet.path), 'snippet file is missing');
});

test('language contribution registers Nirqoba for .nrqba files', () => {
  assert.equal(pkg.contributes.languages.length, 1);
  const [language] = pkg.contributes.languages;

  assert.equal(language.id, 'nirqoba');
  assert.deepEqual(language.extensions, ['.nrqba']);
  assert.ok(language.aliases.includes('Nirqoba'));
  assert.equal(language.configuration, './language-configuration.json');
});

test('grammar contribution uses source.nrqba', () => {
  assert.equal(pkg.contributes.grammars.length, 1);
  const [grammar] = pkg.contributes.grammars;
  assert.equal(grammar.language, 'nirqoba');
  assert.equal(grammar.scopeName, 'source.nrqba');

  const raw = JSON.parse(fs.readFileSync(path.join(root, grammar.path), 'utf8'));
  assert.equal(raw.scopeName, grammar.scopeName);
  assert.equal(raw.name, 'Nirqoba');
});

test('snippets are contributed for the language', () => {
  assert.equal(pkg.contributes.snippets.length, 1);
  assert.equal(pkg.contributes.snippets[0].language, 'nirqoba');
});

test('diagnostic settings are contributed with v0.7.0-compatible defaults', () => {
  assert.ok(pkg.contributes.configuration);
  assert.equal(pkg.contributes.configuration.title, 'Nirqoba');
  const properties = pkg.contributes.configuration.properties;
  const expectedKeys = [
    'nirqoba.diagnostics.enabled',
    'nirqoba.diagnostics.structural',
    'nirqoba.diagnostics.declaration',
    'nirqoba.diagnostics.reference',
    'nirqoba.diagnostics.showInformation'
  ];
  for (const key of expectedKeys) {
    const property = properties[key];
    assert.equal(property.type, 'boolean', `${key} should be boolean`);
    assert.equal(property.default, true, `${key} should default to true`);
    assert.equal(property.scope, 'resource', `${key} should be resource scoped`);
    assert.equal(typeof property.description, 'string');
    assert.ok(property.description.length > 20, `${key} should have a useful description`);
  }
});

test('editor settings are contributed with validation-friendly metadata', () => {
  const properties = pkg.contributes.configuration.properties;
  assert.deepEqual(
    Object.keys(properties).sort(),
    [
      'nirqoba.diagnostics.declaration',
      'nirqoba.diagnostics.enabled',
      'nirqoba.diagnostics.reference',
      'nirqoba.diagnostics.showInformation',
      'nirqoba.diagnostics.structural',
      'nirqoba.format.indentWidth',
      'nirqoba.format.useTabs',
      'nirqoba.semanticHighlighting.enabled'
    ]
  );

  const semantic = properties['nirqoba.semanticHighlighting.enabled'];
  assert.equal(semantic.type, 'boolean');
  assert.equal(semantic.default, true);
  assert.equal(semantic.scope, 'resource');
  assert.ok(semantic.description.length > 20);

  const indentWidth = properties['nirqoba.format.indentWidth'];
  assert.equal(indentWidth.type, 'integer');
  assert.equal(indentWidth.default, 4);
  assert.equal(indentWidth.minimum, 1);
  assert.equal(indentWidth.maximum, 8);
  assert.equal(indentWidth.scope, 'resource');
  assert.ok(indentWidth.description.length > 20);

  const useTabs = properties['nirqoba.format.useTabs'];
  assert.equal(useTabs.type, 'boolean');
  assert.equal(useTabs.default, false);
  assert.equal(useTabs.scope, 'resource');
  assert.ok(useTabs.description.length > 20);
});

test('test and packaging scripts are present', () => {
  assert.ok(pkg.scripts.test);
  assert.ok(pkg.scripts.package);
  assert.ok(pkg.devDependencies['@vscode/vsce']);
  assert.ok(pkg.devDependencies['vscode-textmate']);
  assert.ok(pkg.devDependencies['vscode-oniguruma']);
});
