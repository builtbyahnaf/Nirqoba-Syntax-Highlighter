'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tokenizeText, findToken } = require('../scripts/grammar-harness');

const root = path.join(__dirname, '..');
const themeDir = path.join(__dirname, 'fixtures', 'themes');

const sampleLines = [
  'module theme_sample;',
  'import list;',
  'public struct Box {',
  '    private int value;',
  '    public ptr int get() {',
  '        let int count = 1;',
  '        var int other = count;',
  '        const int limit = 2;',
  '        if (count > limit) { return count; }',
  '        attempt get() fetch_error { error_type Boom: fallback 0; };',
  '        return other;',
  '    }',
  '}',
  'int function compute(int a) {',
  '    let string s = "x";',
  '    return a + 1;',
  '}',
  '// comment'
];

function loadThemes() {
  return fs
    .readdirSync(themeDir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => ({
      ...JSON.parse(fs.readFileSync(path.join(themeDir, name), 'utf8')),
      name
    }));
}

function themeSelectors(theme) {
  const selectors = [];
  for (const rule of theme.tokenColors || []) {
    const scopes = Array.isArray(rule.scope) ? rule.scope : [rule.scope];
    for (const entry of scopes) {
      if (typeof entry !== 'string') {
        continue;
      }
      for (const part of entry.split(',')) {
        const selector = part.trim().split(/\s+/).pop();
        if (selector) {
          selectors.push({ selector, settings: rule.settings || {} });
        }
      }
    }
  }
  return selectors;
}

function resolveColor(theme, scope) {
  let best = null;
  for (const entry of themeSelectors(theme)) {
    if (scope === entry.selector || scope.startsWith(`${entry.selector}.`)) {
      if (!best || entry.selector.length >= best.selector.length) {
        best = entry;
      }
    }
  }
  return {
    foreground: best && best.settings.foreground ? best.settings.foreground.toLowerCase() : null,
    fontStyle: best && best.settings.fontStyle ? best.settings.fontStyle : '',
    selector: best ? best.selector : null
  };
}

async function sampleTokens() {
  const lines = await tokenizeText(sampleLines.join('\n'));
  return lines.flat();
}

function scopeOf(tokens, word, occurrence = 0) {
  const token = findToken(tokens, word, occurrence);
  assert.ok(token, `missing sample token ${JSON.stringify(word)}`);
  return token;
}

test('theme fixtures cover built-in and external theme families', () => {
  const themes = loadThemes();
  assert.deepEqual(themes.map((theme) => theme.name), [
    'builtin-dark-like.json',
    'builtin-light-like.json',
    'github-light-like.json',
    'monokai-like.json',
    'night-owl-like.json',
    'nord-like.json',
    'one-dark-like.json',
    'tokyo-night-like.json'
  ]);
  for (const theme of themes) {
    assert.ok(theme.tokenColors.length > 0, `${theme.name} must define tokenColors`);
    assert.equal(theme.semanticTokenColors, undefined, `${theme.name} must not override semantic tokens`);
  }
  const readme = fs.readFileSync(path.join(themeDir, 'README.md'), 'utf8');
  assert.match(readme, /synthetic/i);
});

test('sample keywords carry the expected grammar scopes before theme resolution', async () => {
  const tokens = await sampleTokens();
  const expected = [
    ['public', 'entity.name.type.visibility.nirqoba'],
    ['private', 'entity.name.type.visibility.nirqoba'],
    ['let', 'variable.other.binding.nirqoba'],
    ['var', 'variable.other.binding.nirqoba'],
    ['const', 'variable.other.binding.nirqoba'],
    ['ptr', 'variable.other.ownership.nirqoba'],
    ['if', 'keyword.control.nirqoba'],
    ['return', 'keyword.control.nirqoba'],
    ['attempt', 'keyword.control.exception.nirqoba'],
    ['fetch_error', 'keyword.control.exception.nirqoba'],
    ['error_type', 'keyword.control.exception.nirqoba'],
    ['fallback', 'keyword.control.exception.nirqoba']
  ];
  for (const [word, scope] of expected) {
    assert.ok(
      scopeOf(tokens, word).scopes.includes(scope),
      `${word} should carry ${scope}`
    );
  }
});

test('access, operational and binding keywords resolve to distinct theme-provided colors', async () => {
  const tokens = await sampleTokens();
  const scopes = {
    operational: 'keyword.control.nirqoba',
    exception: scopeOf(tokens, 'attempt').scopes.find((scope) => scope.startsWith('keyword.control.')),
    access: scopeOf(tokens, 'public').scopes.find((scope) => scope.startsWith('entity.name.type.')),
    binding: scopeOf(tokens, 'let').scopes.find((scope) => scope.startsWith('variable.other.')),
    pointer: scopeOf(tokens, 'ptr').scopes.find((scope) => scope.startsWith('variable.other.'))
  };

  assert.equal(scopes.operational, 'keyword.control.nirqoba');
  assert.equal(scopes.exception, 'keyword.control.exception.nirqoba');
  assert.equal(scopes.access, 'entity.name.type.visibility.nirqoba');
  assert.equal(scopes.binding, 'variable.other.binding.nirqoba');
  assert.equal(scopes.pointer, 'variable.other.ownership.nirqoba');

  for (const theme of loadThemes()) {
    const operational = resolveColor(theme, scopes.operational);
    const exception = resolveColor(theme, scopes.exception);
    const access = resolveColor(theme, scopes.access);
    const binding = resolveColor(theme, scopes.binding);
    const pointer = resolveColor(theme, scopes.pointer);

    for (const [label, result] of [
      ['operational', operational],
      ['access', access],
      ['binding', binding]
    ]) {
      assert.ok(result.foreground, `${theme.name}: ${label} must resolve to a theme color`);
    }
    assert.notEqual(operational.foreground, access.foreground, `${theme.name}: operational vs access`);
    assert.notEqual(operational.foreground, binding.foreground, `${theme.name}: operational vs binding`);
    assert.notEqual(access.foreground, binding.foreground, `${theme.name}: access vs binding`);
    assert.equal(pointer.foreground, binding.foreground, `${theme.name}: pointer joins the binding family`);
    assert.equal(exception.foreground, operational.foreground, `${theme.name}: exception joins operational`);

    assert.ok(operational.selector.startsWith('keyword.control'), `${theme.name}: operational selector`);
    assert.ok(access.selector.startsWith('entity.name'), `${theme.name}: access selector`);
    assert.ok(
      binding.selector === 'variable.other' || binding.selector === 'variable',
      `${theme.name}: binding should resolve through a standard variable scope, got ${binding.selector}`
    );
  }
});

test('legacy storage scopes would collapse the distinctions in external theme families', () => {
  const themes = loadThemes();
  const oneDark = themes.find((theme) => theme.name === 'one-dark-like.json');
  const nightOwl = themes.find((theme) => theme.name === 'night-owl-like.json');
  const monokai = themes.find((theme) => theme.name === 'monokai-like.json');

  const operational = resolveColor(oneDark, 'keyword.control.nirqoba').foreground;
  assert.equal(resolveColor(oneDark, 'storage.modifier.visibility.nirqoba').foreground, operational);
  assert.equal(resolveColor(oneDark, 'storage.type.binding.nirqoba').foreground, operational);
  assert.equal(resolveColor(nightOwl, 'storage.modifier.visibility.nirqoba').foreground, resolveColor(nightOwl, 'keyword.control.nirqoba').foreground);
  assert.equal(resolveColor(monokai, 'storage.type.binding.nirqoba').foreground, resolveColor(monokai, 'keyword.control.nirqoba').foreground);

  assert.notEqual(
    resolveColor(oneDark, 'entity.name.type.visibility.nirqoba').foreground,
    operational
  );
  assert.notEqual(
    resolveColor(oneDark, 'variable.other.binding.nirqoba').foreground,
    operational
  );
});

test('each theme keeps a harmonic palette across code categories', () => {
  const probes = [
    'keyword.control.nirqoba',
    'entity.name.type.visibility.nirqoba',
    'variable.other.binding.nirqoba',
    'variable.other.ownership.nirqoba',
    'entity.name.function.nirqoba',
    'keyword.operator.arrow.nirqoba',
    'string.quoted.double.nirqoba',
    'constant.numeric.integer.nirqoba',
    'comment.line.double-slash.nirqoba',
    'storage.type.primitive.nirqoba'
  ];
  for (const theme of loadThemes()) {
    const palette = new Set();
    for (const probe of probes) {
      const color = resolveColor(theme, probe).foreground;
      if (color) {
        palette.add(color);
      }
    }
    assert.ok(
      palette.size >= 5,
      `${theme.name} should resolve at least 5 distinct colors, got ${palette.size}`
    );
  }
});

test('extension contributions do not hardcode palette overrides', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.contributes.semanticTokenScopes, undefined);
  assert.equal(pkg.contributes.configurationDefaults, undefined);
  assert.equal(pkg.contributes.colors, undefined);
  assert.equal(pkg.contributes.themes, undefined);
  assert.equal(JSON.stringify(pkg.contributes.configuration).includes('"#'), false);

  const grammar = fs.readFileSync(path.join(root, 'syntaxes', 'nirqoba.tmLanguage.json'), 'utf8');
  assert.equal(/#[0-9a-fA-F]{6}\b/.test(grammar), false, 'grammar must not embed hardcoded colors');
});
