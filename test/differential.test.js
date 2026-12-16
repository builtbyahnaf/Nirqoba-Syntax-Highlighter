'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSnapshot } = require('../scripts/differential');

test('optimized implementation matches the recorded v0.5.0 behavior', () => {
  const snapshotPath = path.join(__dirname, 'snapshots', 'v0.5.0-differential.json');
  const expected = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
  const actual = buildSnapshot();

  assert.deepStrictEqual(actual, expected);
});
