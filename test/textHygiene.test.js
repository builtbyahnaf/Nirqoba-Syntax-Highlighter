'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const EXCLUDED_DIRECTORIES = new Set([
  '.git',
  '.vscode-test',
  '.freebuff',
  'node_modules',
  'out',
  'dist',
  'coverage'
]);
const TEXT_EXTENSIONS = /\.(?:js|json|md|nrqba|ya?ml|txt|html|css|svg)$/;

function collectFiles(directory, files = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!EXCLUDED_DIRECTORIES.has(entry.name)) {
        collectFiles(path.join(directory, entry.name), files);
      }
      continue;
    }
    if (TEXT_EXTENSIONS.test(entry.name)) {
      files.push(path.join(directory, entry.name));
    }
  }
  return files;
}

test('extension source, resources and documentation contain no em or en dashes', () => {
  const offenders = [];
  for (const file of collectFiles(root)) {
    const text = fs.readFileSync(file, 'utf8');
    if (/[\u2012\u2013\u2014\u2015]|\u00e2\u20ac\u201d/.test(text)) {
      offenders.push(path.relative(root, file));
    }
  }
  assert.deepEqual(offenders, []);
});

test('hover rendering separators are plain ASCII', () => {
  const source = fs.readFileSync(path.join(root, 'src', 'extension.js'), 'utf8');
  assert.ok(source.includes('**${doc.label}** - ${doc.detail}'));
  assert.ok(source.includes('**${name}** - ${detail}'));
  assert.equal(source.includes('\u2014'), false);
  assert.equal(source.includes('\u2013'), false);
  assert.equal(source.includes('\u00e2\u20ac\u201d'), false);
});
