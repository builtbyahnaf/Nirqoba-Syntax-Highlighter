'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSnapshot, buildV080Snapshot } = require('../scripts/differential');

test('optimized implementation matches the recorded v0.7.0 behavior', () => {
  const snapshotPath = path.join(__dirname, 'snapshots', 'v0.7.0-differential.json');
  const expected = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
  const actual = buildSnapshot();

  assert.deepStrictEqual(actual, expected);
});

test('v0.8.0 diagnostic rules match the recorded v0.8.0 snapshot', () => {
  const snapshotPath = path.join(__dirname, 'snapshots', 'v0.8.0-differential.json');
  const expected = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
  const actual = buildV080Snapshot();

  assert.deepStrictEqual(actual, expected);
});
