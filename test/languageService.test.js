'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  collectSymbols,
  completionEntries,
  completionEntriesForContext,
  getCompletionContext,
  findDocumentation,
  findDocumentationForLine,
  wordAt,
  maskSource
} = require('../src/languageService');

const fixtureDir = path.join(__dirname, 'fixtures');

function readFixture(name) {
  return fs.readFileSync(path.join(fixtureDir, name), 'utf8');
}

test('outline extracts module, types, functions, fields and variants', () => {
  const symbols = collectSymbols(readFixture('declarations.nrqba'));
  const names = symbols.map((symbol) => symbol.name);

  assert.ok(names.includes('declarations'));
  assert.ok(names.includes('Handle'));
  assert.ok(names.includes('area'));
  assert.ok(names.includes('kind'));

  const point = symbols.find((symbol) => symbol.name === 'Point');
  assert.equal(point.kind, 'struct');
  assert.deepEqual(point.children.map((child) => child.name), ['x', 'y']);
  assert.ok(point.children.every((child) => child.kind === 'field'));

  const shape = symbols.find((symbol) => symbol.name === 'Shape');
  assert.equal(shape.kind, 'enum');
  assert.deepEqual(shape.children.map((child) => child.name), ['Circle', 'Rect', 'Point']);
  assert.ok(shape.children.every((child) => child.kind === 'variant'));

  const counter = symbols.find((symbol) => symbol.name === 'Counter');
  assert.equal(counter.kind, 'class');
  assert.ok(counter.children.some((child) => child.name === 'count' && child.kind === 'field'));
  assert.ok(counter.children.some((child) => child.name === 'new' && child.kind === 'method'));
  assert.ok(counter.children.some((child) => child.name === 'next' && child.kind === 'method'));

  const impl = symbols.find((symbol) => symbol.kind === 'impl');
  assert.equal(impl.name, 'Sized for Point');
  assert.ok(impl.children.some((child) => child.name === 'size' && child.kind === 'method'));
});

test('outline handles ownership fields, FFI declarations and empty bodies', () => {
  const symbols = collectSymbols(readFixture('ownership.nrqba'));
  const game = symbols.find((symbol) => symbol.name === 'Game');
  assert.deepEqual(game.children.map((child) => child.name), ['score']);

  const ffi = collectSymbols(readFixture('declarations.nrqba'));
  const sleep = ffi.find((symbol) => symbol.name === 'Sleep');
  assert.ok(sleep);
  assert.equal(sleep.startLine, sleep.endLine);
});

test('outline ignores declarations inside comments and strings', () => {
  const text = [
    'module masked;',
    '// struct Fake { public int ghost; }',
    'let string s = "enum Ghost { A, B }";',
    '/* class Phantom { } */',
    'struct Real { public int value; }'
  ].join('\n');

  const symbols = collectSymbols(text);
  const names = symbols.map((symbol) => symbol.name);

  assert.ok(names.includes('masked'));
  assert.ok(names.includes('Real'));
  assert.ok(!names.includes('Fake'));
  assert.ok(!names.includes('Ghost'));
  assert.ok(!names.includes('Phantom'));
});

test('maskSource keeps line structure and hides trivia', () => {
  const masked = maskSource('let string s = "text"; // comment\nstruct A { int x; }');
  assert.equal(masked.split('\n').length, 2);
  assert.ok(!masked.includes('text'));
  assert.ok(!masked.includes('comment'));
  assert.ok(masked.includes('struct A { int x; }'));
});

test('static completion is unique and documented', () => {
  const entries = completionEntries();
  const labels = entries.map((entry) => entry.label);

  for (const expected of ['function', 'match', 'attempt', 'int', 'Result', 'print', 'memory', 'list']) {
    assert.ok(labels.includes(expected), `missing completion ${expected}`);
  }

  assert.equal(new Set(labels).size, labels.length, 'completion labels must be unique');
  assert.ok(entries.every((entry) => entry.documentation.length > 0));
  assert.ok(entries.every((entry) => ['keyword', 'type', 'builtin'].includes(entry.kind)));
});

test('hover documentation is bundled and accurate', () => {
  const fn = findDocumentation('function');
  assert.ok(fn);
  assert.match(fn.summary, /return type/i);

  const attempt = findDocumentation('attempt');
  assert.ok(attempt);
  assert.match(attempt.summary, /error/i);

  const trait = findDocumentation('trait');
  assert.ok(trait);
  assert.match(trait.summary, /reserved/i);

  assert.equal(findDocumentation('definitely_not_nirqoba'), undefined);
});

test('completion context distinguishes declarations, imports, types and members', () => {
  const labelsFor = (line, character = line.length) => {
    const context = getCompletionContext(line, line, character);
    return completionEntriesForContext(context).map((entry) => entry.label);
  };

  assert.equal(getCompletionContext('', 'import ', 7).kind, 'modules');
  assert.equal(getCompletionContext('', 'import li', 9).kind, 'modules');
  assert.ok(labelsFor('import ').includes('memory'));
  assert.ok(!labelsFor('import ').includes('function'));

  assert.equal(getCompletionContext('', 'let ', 4).kind, 'types');
  assert.ok(labelsFor('let ').includes('int'));
  assert.ok(labelsFor('let ').includes('Result'));
  assert.ok(!labelsFor('let ').includes('function'));
  assert.equal(getCompletionContext('', 'let int ', 8).kind, 'none');
  assert.equal(getCompletionContext('', 'let int value = ', 16).kind, 'all');
  assert.equal(getCompletionContext('', 'int function ', 13).kind, 'none');

  assert.equal(getCompletionContext('', 'value as ', 9).kind, 'types');
  assert.equal(getCompletionContext('', '-> ', 3).kind, 'types');
  assert.equal(getCompletionContext('', 'where T: ', 9).kind, 'types');
  assert.equal(getCompletionContext('', 'list.List<', 10).kind, 'types');

  const memory = labelsFor('memory.');
  assert.ok(memory.includes('allocate'));
  assert.ok(memory.includes('deallocate'));
  assert.ok(!memory.includes('function'));
  assert.deepEqual(labelsFor('memory.al'), labelsFor('memory.'));
  assert.equal(getCompletionContext('', 'unknown.', 8).kind, 'none');
  assert.ok(labelsFor('task.').includes('release'));
});

test('completion adds local types and imported modules without duplicates', () => {
  const text = [
    'module app;',
    'import "lib/std/math" as math_lib;',
    'import list;',
    'struct Point { public int x; }',
    'interface Sized { }',
    'int function main() { let  }'
  ].join('\n');

  const typeLine = 'let ';
  const typeContext = getCompletionContext(text, typeLine, typeLine.length, text.lastIndexOf(typeLine));
  const types = completionEntriesForContext(typeContext, text).map((entry) => entry.label);
  assert.ok(types.includes('Point'));
  assert.ok(types.includes('Sized'));
  assert.ok(types.includes('int'));
  assert.equal(new Set(types).size, types.length);

  const importLine = 'import ';
  const importContext = getCompletionContext(text, importLine, importLine.length, text.indexOf(importLine));
  const imports = completionEntriesForContext(importContext, text).map((entry) => entry.label);
  assert.ok(imports.includes('memory'));
  assert.ok(imports.includes('math_lib'));
  assert.ok(imports.includes('list'));
  assert.equal(new Set(imports).size, imports.length);
});

test('self completion uses only enclosing type members', () => {
  const text = [
    'class Counter {',
    '    private int count;',
    '    public int function next() {',
    '        return self.',
    '    }',
    '}',
    '',
    'int function outside() {',
    '    return self.',
    '}'
  ].join('\n');

  const lines = text.split('\n');
  const insideOffset = text.indexOf('self.') + 'self.'.length;
  const outsideOffset = text.lastIndexOf('self.') + 'self.'.length;
  const insideLine = 3;
  const outsideLine = 8;

  const inside = getCompletionContext(
    text,
    lines[insideLine],
    lines[insideLine].indexOf('self.') + 'self.'.length,
    insideOffset
  );
  const outside = getCompletionContext(
    text,
    lines[outsideLine],
    lines[outsideLine].indexOf('self.') + 'self.'.length,
    outsideOffset
  );

  assert.equal(inside.kind, 'members');
  assert.deepEqual(inside.members.map((entry) => entry.label).sort(), ['count', 'next']);
  assert.equal(outside.kind, 'none');
});

test('qualified hover resolves bundled member documentation', () => {
  const member = findDocumentationForLine('memory.allocate<Cell>(4);', 10);
  assert.ok(member);
  assert.equal(member.label, 'memory.allocate');
  assert.match(member.signature, /memory\.allocate/);
  assert.match(member.summary, /allocates/i);

  const module = findDocumentationForLine('import memory;', 8);
  assert.equal(module.label, 'memory');
  assert.ok(module.signature);

  assert.equal(findDocumentationForLine('unknown.member', 9), undefined);
});



test('bundled data covers math3d, text_map, random and terminal', () => {
  const { MEMBER_APIS } = require('../src/languageData');
  const labelsFor = (line) => {
    const context = getCompletionContext('', line, line.length);
    return completionEntriesForContext(context).map((entry) => entry.label);
  };

  assert.equal(MEMBER_APIS.math3d.length, 38);
  const math3d = labelsFor('math3d.');
  for (const expected of ['Vec3', 'Vec4', 'Mat4', 'vec3_new', 'vec3_cross', 'mat4_identity', 'perspective_vk', 'look_at_vk']) {
    assert.ok(math3d.includes(expected), `missing math3d member ${expected}`);
  }
  assert.equal(new Set(math3d).size, math3d.length, 'math3d members must be unique');

  const textMap = labelsFor('text_map.');
  assert.deepEqual(
    [...textMap].sort(),
    ['text_map_contains', 'text_map_get', 'text_map_get_or', 'text_map_len', 'text_map_put']
  );

  const random = labelsFor('random.');
  for (const expected of ['Rng', 'splitmix64', 'fnv1a_64', 'fnv1a_64_bytes', 'shuffle']) {
    assert.ok(random.includes(expected), `missing random member ${expected}`);
  }
  assert.equal(new Set(random).size, random.length, 'random members must be unique');

  const rng = labelsFor('random.Rng.');
  assert.equal(rng.length, 13);
  for (const expected of ['from_seed', 'from_entropy', 'new', 'with_stream', 'next_u64', 'next_int', 'range', 'next_double', 'next_bool', 'shuffle_ints']) {
    assert.ok(rng.includes(expected), `missing Rng member ${expected}`);
  }

  assert.deepEqual([...labelsFor('terminal.')].sort(), ['KeyEvent', 'Terminal']);

  const terminal = labelsFor('terminal.Terminal.');
  assert.equal(terminal.length, 15);
  for (const expected of ['new', 'is_tty', 'enable_raw_mode', 'disable_raw_mode', 'flush', 'write_ansi', 'clear_screen', 'move_cursor', 'set_fg_rgb', 'set_bg_rgb', 'reset_style', 'hide_cursor', 'show_cursor', 'poll_key']) {
    assert.ok(terminal.includes(expected), `missing Terminal member ${expected}`);
  }

  const keyEvent = labelsFor('terminal.KeyEvent.');
  assert.deepEqual(
    [...keyEvent].sort(),
    ['character', 'empty', 'is_key_down', 'is_present', 'key_code', 'modifiers']
  );

  for (const [receiver, entries] of Object.entries(MEMBER_APIS)) {
    const labels = entries.map((entry) => entry.label);
    assert.equal(new Set(labels).size, labels.length, `${receiver} has duplicate member entries`);
    assert.ok(entries.every((entry) => entry.summary && entry.signature), `${receiver} entries need summary and signature`);
  }
});

test('module completion, type completion and hover expose the standard modules', () => {
  const modules = completionEntriesForContext(getCompletionContext('', 'import ', 7)).map((entry) => entry.label);
  for (const module of ['math3d', 'text_map', 'random', 'terminal']) {
    assert.ok(modules.includes(module), `missing module completion ${module}`);
    const doc = findDocumentation(module);
    assert.ok(doc && doc.signature, `missing hover documentation for ${module}`);
  }

  const types = completionEntriesForContext(getCompletionContext('', 'let ', 4)).map((entry) => entry.label);
  for (const type of ['Vec3', 'Vec4', 'Mat4', 'Rng', 'Terminal', 'KeyEvent']) {
    assert.ok(types.includes(type), `missing type completion ${type}`);
  }

  const math3dLine = 'let math3d.Vec3 v = math3d.vec3_new(1.0 as float, 0.0 as float, 0.0 as float);';
  const math3d = findDocumentationForLine(math3dLine, math3dLine.indexOf('Vec3') + 2);
  assert.equal(math3d.label, 'math3d.Vec3');

  const vec3New = findDocumentationForLine(math3dLine, math3dLine.indexOf('vec3_new') + 2);
  assert.equal(vec3New.label, 'math3d.vec3_new');
  assert.match(vec3New.signature, /math3d\.vec3_new\(float x, float y, float z\)/);

  const textMapLine = 'let option.Option<int> found = text_map.text_map_get<int>(ages, "ada");';
  const textMap = findDocumentationForLine(textMapLine, textMapLine.indexOf('text_map_get') + 2);
  assert.equal(textMap.label, 'text_map.text_map_get');
  assert.match(textMap.signature, /option\.Option<V>/);

  const randomLine = 'let rng = random.Rng.from_seed(42 as uint64);';
  const rngType = findDocumentationForLine(randomLine, randomLine.indexOf('Rng') + 1);
  assert.equal(rngType.label, 'random.Rng');

  const rngFactory = findDocumentationForLine(randomLine, randomLine.indexOf('from_seed') + 2);
  assert.equal(rngFactory.label, 'Rng.from_seed');
  assert.match(rngFactory.signature, /random\.Rng\.from_seed\(uint64 seed\) -> Rng/);

  const terminalLine = 'var terminal.Terminal term = terminal.Terminal.new();';
  const terminalType = findDocumentationForLine(terminalLine, terminalLine.indexOf('Terminal') + 1);
  assert.equal(terminalType.label, 'terminal.Terminal');

  const terminalNew = findDocumentationForLine(terminalLine, terminalLine.lastIndexOf('.new') + 2);
  assert.equal(terminalNew.label, 'Terminal.new');

  for (const word of ['propagate', 'comptime', 'readonly', 'static_assert']) {
    const doc = findDocumentation(word);
    assert.ok(doc && doc.summary, `missing hover documentation for ${word}`);
  }
});

test('wordAt finds words and respects boundaries', () => {
  const line = 'let int value = 1;';
  assert.equal(wordAt(line, 4), 'int');
  assert.equal(wordAt(line, 8), 'value');
  assert.equal(wordAt(line, 0), 'let');
  assert.equal(wordAt(line, 13), 'value');
  assert.equal(wordAt(line, 14), '');
  assert.equal(wordAt('', 0), '');
});
