'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { analyze } = require('../src/diagnostics');
const { buildSymbolIndex } = require('../src/symbolIndex');
const {
  tokenizeLine,
  tokenizeText,
  findToken,
  assertTokenScope,
  assertNoScope
} = require('../scripts/grammar-harness');

const fixtureRoot = path.join(__dirname, 'fixtures');
const expandedDir = path.join(fixtureRoot, 'expanded');
const malformedDir = path.join(fixtureRoot, 'malformed');

function readFixtures(directory) {
  return fs
    .readdirSync(directory)
    .filter((name) => name.endsWith('.nrqba'))
    .sort()
    .map((name) => ({ name, text: fs.readFileSync(path.join(directory, name), 'utf8') }));
}

const baseFixtures = readFixtures(fixtureRoot);
const expandedFixtures = readFixtures(expandedDir);
const malformedFixtures = readFixtures(malformedDir);

function hasInvalidScope(token) {
  return token.scopes.some((scope) => scope.startsWith('invalid.'));
}

test('fixture corpus covers small, large, stdlib, generic, ownership and malformed programs', () => {
  const totalValid = baseFixtures.length + expandedFixtures.length;
  assert.ok(totalValid >= 15, `expected at least 15 valid fixtures, found ${totalValid}`);
  assert.ok(expandedFixtures.length >= 8, 'expanded fixtures should go beyond the original seven');
  assert.ok(malformedFixtures.length >= 8, 'malformed fixtures should cover the diagnostic catalog');

  const byName = new Map([...baseFixtures, ...expandedFixtures].map(({ name, text }) => [name, text]));
  const requireFixture = (name, pattern) => {
    const text = byName.get(name);
    assert.ok(text, `missing fixture ${name}`);
    assert.match(text, pattern, `${name} should contain ${pattern}`);
  };

  requireFixture('basics.nrqba', /^module [a-z_]+;/);
  requireFixture('stdlib_usage.nrqba', /import math3d;/);
  requireFixture('stdlib_usage.nrqba', /import text_map;/);
  requireFixture('stdlib_usage.nrqba', /import random;/);
  requireFixture('stdlib_usage.nrqba', /import terminal;/);
  requireFixture('generics.nrqba', /where T: Describable \+ Sized/);
  requireFixture('ownership_managed.nrqba', /managed<Node>/);
  requireFixture('ownership_managed.nrqba', /owned ptr Node/);
  requireFixture('ownership_managed.nrqba', /borrow mut ptr Node/);
  requireFixture('ownership_managed.nrqba', /readonly int& source/);
  requireFixture('ownership_managed.nrqba', /register let int base/);
  requireFixture('closures.nrqba', /fn \(x: int\) -> int/);
  requireFixture('closures.nrqba', /\|\| -> int/);
  requireFixture('nested_declarations.nrqba', /int function inner\(int delta\)/);
  requireFixture('comments_literals.nrqba', /0b1010_0101/);
  requireFixture('precision_valid.nrqba', /list\.List<fn\(int\) -> int>/);
  requireFixture('precision_valid.nrqba', /ctx\.register/);
  requireFixture('precision_valid.nrqba', /\/\* outer \/\* inner \*\//);
  requireFixture('realistic_app.nrqba', /async int function producer\(Channel<int> ch\)/);
  requireFixture('realistic_app.nrqba', /propagate created;/);

  const large = byName.get('large_generated.nrqba');
  assert.ok(large);
  assert.ok(large.split('\n').length >= 1200, 'large fixture should be at least 1200 lines');
});

test('every valid fixture produces no diagnostics', () => {
  for (const { name, text } of [...baseFixtures, ...expandedFixtures]) {
    assert.deepEqual(analyze(text), [], name);
  }
});

test('expanded fixtures build an index and outline without crashing', () => {
  for (const { name, text } of expandedFixtures) {
    const started = process.hrtime.bigint();
    const index = buildSymbolIndex(text, { documentId: `file:///fixtures/${name}` });
    const elapsed = Number(process.hrtime.bigint() - started) / 1e6;

    assert.ok(index.moduleRecord, `${name} should have a module record`);
    assert.ok(index.records.length > 0, `${name} should declare symbols`);
    assert.ok(elapsed < 5000, `${name} indexing took ${elapsed.toFixed(0)} ms`);
  }

  const large = expandedFixtures.find(({ name }) => name === 'large_generated.nrqba');
  const index = buildSymbolIndex(large.text);
  assert.ok(index.records.length >= 150, 'large fixture should expose many declarations');
});

test('malformed fixtures surface the expected diagnostic codes', () => {
  const expected = {
    'conflicting_ownership.nrqba': ['NRQ1017'],
    'conflicting_visibility.nrqba': ['NRQ1008'],
    'duplicate_declarations.nrqba': ['NRQ2001'],
    'duplicate_generic_parameter.nrqba': ['NRQ1011'],
    'duplicate_module.nrqba': ['NRQ2019'],
    'duplicate_parameter.nrqba': ['NRQ1013'],
    'duplicate_visibility.nrqba': ['NRQ1009'],
    'empty_parameter_segment.nrqba': ['NRQ1012'],
    'import_inside_function.nrqba': ['NRQ2018'],
    'interface_method_body.nrqba': ['NRQ2015'],
    'invalid_borrow_qualifier.nrqba': ['NRQ1016'],
    'invalid_main_signature.nrqba': ['NRQ2021', 'NRQ2021'],
    'invalid_mut_placement.nrqba': ['NRQ1015'],
    'invalid_register_placement.nrqba': ['NRQ1014'],
    'late_import.nrqba': ['NRQ2020'],
    'malformed_generic_parameters.nrqba': ['NRQ1010'],
    'malformed_impl.nrqba': ['NRQ2002'],
    'method_missing_body.nrqba': ['NRQ2016'],
    'mismatched_closer.nrqba': ['NRQ1003'],
    'missing_declaration_name.nrqba': ['NRQ1005'],
    'missing_parameter_list.nrqba': ['NRQ1012'],
    'module_inside_function.nrqba': ['NRQ2017'],
    'reserved_trait.nrqba': ['NRQ1007'],
    'self_outside_method.nrqba': ['NRQ3001'],
    'type_alias_missing_equals.nrqba': ['NRQ2003'],
    'unclosed_generic.nrqba': ['NRQ1006'],
    'unclosed_struct.nrqba': ['NRQ1001'],
    'unexpected_closer.nrqba': ['NRQ1002'],
    'unterminated_block_comment.nrqba': ['NRQ1018'],
    'unterminated_string.nrqba': ['NRQ1004'],
    'visibility_misuse.nrqba': ['NRQ2014', 'NRQ2014', 'NRQ2014']
  };
  const nonErrorSeverity = {
    'duplicate_visibility.nrqba': 'information',
    'late_import.nrqba': 'warning'
  };

  assert.deepEqual(malformedFixtures.map(({ name }) => name).sort(), Object.keys(expected).sort());
  for (const { name, text } of malformedFixtures) {
    const diagnostics = analyze(text);
    assert.ok(diagnostics.length > 0, `${name} should report diagnostics`);
    for (const code of expected[name]) {
      assert.ok(
        diagnostics.some((diagnostic) => diagnostic.code === code),
        `${name} should report ${code}, got ${diagnostics.map((diagnostic) => diagnostic.code).join(', ')}`
      );
    }
    for (const diagnostic of diagnostics) {
      assert.ok(
        expected[name].includes(diagnostic.code),
        `${name} reported unexpected ${diagnostic.code}`
      );
      assert.equal(diagnostic.severity, nonErrorSeverity[name] || 'error');
      assert.ok(diagnostic.message.length > 0);
      assert.ok(diagnostic.range.start.line >= 0);
    }
  }
});

test('all fixtures tokenize with valid scopes', async () => {
  for (const { name, text } of [...baseFixtures, ...expandedFixtures, ...malformedFixtures]) {
    const lines = await tokenizeText(text);
    assert.equal(lines.length, text.split(/\r?\n/).length, `${name} should keep its line count`);
    for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
      for (const token of lines[lineIndex]) {
        assert.equal(
          token.scopes.some((scope) => scope.startsWith('invalid.')),
          false,
          `${name}:${lineIndex + 1} token ${JSON.stringify(token.text)} has invalid scope [${token.scopes.join(', ')}]`
        );
        assert.ok(token.scopes.length > 0, `${name}:${lineIndex + 1} token ${JSON.stringify(token.text)} is unscoped`);
      }
    }
  }
});

test('expanded fixtures highlight ownership, generics, stdlib and literals in context', async () => {
  const ownership = expandedFixtures.find(({ name }) => name === 'ownership_managed.nrqba').text.split('\n');
  const managedLine = ownership.find((line) => line.includes('managed<Node> next;'));
  let tokens = await tokenizeLine(managedLine);
  assertTokenScope(tokens, 'managed', 'support.type.memory.nirqoba');

  const ownedLine = ownership.find((line) => line.includes('owned ptr Node function make_node'));
  tokens = await tokenizeLine(ownedLine);
  assertTokenScope(tokens, 'owned', 'storage.modifier.ownership.nirqoba');

  const borrowLine = ownership.find((line) => line.includes('borrow mut ptr Node'));
  tokens = await tokenizeLine(borrowLine);
  assertTokenScope(tokens, 'borrow', 'storage.modifier.ownership.nirqoba');
  assertTokenScope(tokens, 'mut', 'storage.modifier.ownership.nirqoba');

  const readonlyLine = ownership.find((line) => line.includes('readonly int& source'));
  tokens = await tokenizeLine(readonlyLine);
  assertTokenScope(tokens, 'readonly', 'storage.modifier.readonly.nirqoba');

  const registerLine = ownership.find((line) => line.includes('register let int base'));
  tokens = await tokenizeLine(registerLine);
  assertTokenScope(tokens, 'register', 'storage.modifier.register.nirqoba');
  assertTokenScope(tokens, 'let', 'storage.type.binding.nirqoba');

  const generics = expandedFixtures.find(({ name }) => name === 'generics.nrqba').text.split('\n');
  const whereLine = generics.find((line) => line.includes('where T: Describable + Sized {'));
  tokens = await tokenizeLine(whereLine);
  assertTokenScope(tokens, 'where', 'keyword.other.where.nirqoba');

  tokens = await tokenizeLine('const int C = add_n<4>(9);');
  assertTokenScope(tokens, 'const', 'storage.type.binding.nirqoba');
  assertTokenScope(tokens, 'int', 'storage.type.primitive.nirqoba');

  const stdlib = expandedFixtures.find(({ name }) => name === 'stdlib_usage.nrqba').text.split('\n');
  const mathLine = stdlib.find((line) => line.includes('math3d.vec3_cross'));
  tokens = await tokenizeLine(mathLine);
  assertTokenScope(tokens, 'math3d', 'support.class.builtin.nirqoba');
  assertTokenScope(tokens, 'vec3_cross', 'support.function.builtin.nirqoba');

  const terminalLine = stdlib.find((line) => line.includes('terminal.Terminal.new()'));
  tokens = await tokenizeLine(terminalLine);
  assertTokenScope(tokens, 'terminal', 'support.class.builtin.nirqoba');
  assertTokenScope(tokens, 'new', 'support.function.builtin.nirqoba');

  const literalLine = 'const string not_keywords = "let int manual = propagate 0..=3; // not a comment";';
  tokens = await tokenizeLine(literalLine);
  assertNoScope(tokens, 'keyword.operator.propagation.nirqoba');
  assertNoScope(tokens, 'keyword.operator.range.nirqoba');
  assertNoScope(tokens, 'storage.modifier.ownership.nirqoba');
  assertNoScope(tokens, 'comment.line.double-slash.nirqoba');
  assertTokenScope(tokens, 'const', 'storage.type.binding.nirqoba');
  assert.ok(tokens.some((token) => token.scopes.includes('string.quoted.double.nirqoba')));

  const commentLine = '// propagate 0..=3 managed ptr Node "not a string"';
  tokens = await tokenizeLine(commentLine);
  assertNoScope(tokens, 'keyword.operator.propagation.nirqoba');
  assertNoScope(tokens, 'keyword.operator.range.nirqoba');
  assertNoScope(tokens, 'string.quoted.double.nirqoba');

});
