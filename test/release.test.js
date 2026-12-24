'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

test('release metadata points at real project resources', () => {
  assert.equal(pkg.icon, 'icon.png');
  assert.ok(fs.existsSync(path.join(root, pkg.icon)), 'icon.png is missing');

  const icon = fs.readFileSync(path.join(root, pkg.icon));
  assert.deepEqual([...icon.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(icon.readUInt32BE(16), 128, 'icon width');
  assert.equal(icon.readUInt32BE(20), 128, 'icon height');

  assert.equal(pkg.repository.url, 'https://github.com/builtbyahnaf/Nirqoba-Syntax-Highlighter.git');
  assert.equal(pkg.bugs.url, 'https://github.com/builtbyahnaf/Nirqoba-Syntax-Highlighter/issues');
  assert.equal(pkg.homepage, 'https://github.com/builtbyahnaf/Nirqoba-Syntax-Highlighter#readme');
});

test('package and lockfile versions stay in sync', () => {
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  assert.equal(lock.packages[''].dependencies, undefined);
  assert.ok(pkg.scripts['vscode:prepublish']);
  assert.ok(pkg.scripts['test:integration']);
  assert.ok(pkg.scripts.package.includes('--no-dependencies'));
});

test('VSIX excludes development and report files', () => {
  const ignored = read('.vscodeignore')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  for (const pattern of [
    'docs/**',
    'test/**',
    'scripts/**',
    '.github/**',
    '.vscode-test/**',
    'node_modules/**',
    'package-lock.json',
    'ARCHITECTURE.md'
  ]) {
    assert.ok(ignored.includes(pattern), `${pattern} must be excluded from the VSIX`);
  }

  for (const packaged of [
    'icon.png',
    'icons/nirqoba-file.png',
    'README.md',
    'CHANGELOG.md',
    'LICENSE',
    'package.json',
    'language-configuration.json'
  ]) {
    assert.ok(!ignored.includes(packaged), `${packaged} must be packaged`);
  }
});

test('CI runs offline tests, Extension Host tests and package validation', () => {
  const workflow = read('.github/workflows/ci.yml');

  assert.match(workflow, /pull_request:/);
  assert.match(workflow, /push:/);
  for (const required of [
    'actions/checkout@v4',
    'actions/setup-node@v4',
    'npm ci',
    'npm test',
    'xvfb-run -a npm run test:integration',
    'npm run package',
    'unzip -Z1'
  ]) {
    assert.ok(workflow.includes(required), `CI workflow must include ${required}`);
  }

  for (const nodeVersion of ['22', '24']) {
    assert.match(workflow, new RegExp(`- ${nodeVersion}\\b`));
  }

  assert.ok(!/npm publish|vsce publish|VSCE_PAT|NPM_TOKEN/.test(workflow));
});
