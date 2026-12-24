'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  tokenizeLine,
  tokenizeText,
  findToken,
  assertTokenScope,
  assertNoScope
} = require('../scripts/grammar-harness');

test('modules and imports are recognised', async () => {
  let tokens = await tokenizeLine('module app;');
  assertTokenScope(tokens, 'module', 'keyword.control.module.nirqoba');
  assertTokenScope(tokens, 'app', 'entity.name.namespace.nirqoba');
  assertTokenScope(tokens, ';', 'punctuation.terminator.statement.nirqoba');

  tokens = await tokenizeLine('import list;');
  assertTokenScope(tokens, 'import', 'keyword.control.import.nirqoba');
  assertTokenScope(tokens, 'list', 'entity.name.namespace.nirqoba');

  tokens = await tokenizeLine('import "lib/std/math" as math_lib;');
  assertTokenScope(tokens, 'import', 'keyword.control.import.nirqoba');
  assertTokenScope(tokens, 'lib/std/math', 'string.quoted.double.nirqoba');
  assertTokenScope(tokens, 'as', 'keyword.other.import.alias.nirqoba');
  assertTokenScope(tokens, 'math_lib', 'entity.name.namespace.nirqoba');
});

test('module and import words in comments are not declarations', async () => {
  const tokens = await tokenizeLine('// module app; import list;');
  assertTokenScope(tokens, '//', 'comment.line.double-slash.nirqoba');
  assertNoScope(tokens, 'keyword.control.module.nirqoba');
  assertNoScope(tokens, 'keyword.control.import.nirqoba');
});

test('line, block and documentation comments are separated', async () => {
  const line = await tokenizeLine('// line comment');
  assertTokenScope(line, '//', 'comment.line.double-slash.nirqoba');
  assertTokenScope(line, ' line comment', 'comment.line.double-slash.nirqoba');

  const block = await tokenizeText('/* first\n second\n third */');
  assertTokenScope(block[0], ' first', 'comment.block.nirqoba');
  assertTokenScope(block[1], ' second', 'comment.block.nirqoba');
  assertTokenScope(block[2], '*/', 'comment.block.nirqoba');

  const doc = await tokenizeLine('/** docs */');
  assertTokenScope(doc, '/**', 'comment.block.documentation.nirqoba');
  assertTokenScope(doc, ' docs ', 'comment.block.documentation.nirqoba');
  assertTokenScope(doc, '*/', 'comment.block.documentation.nirqoba');
});

test('block comments end at the first closing token', async () => {
  const tokens = await tokenizeLine('/* outer /* inner */ let int x = 1;');
  assertTokenScope(tokens, 'let', 'variable.other.binding.nirqoba');
});

test('strings, escapes and invalid escapes are recognised', async () => {
  const tokens = await tokenizeLine('let string s = "hello\\nworld\\e\\x1b";');
  assertTokenScope(tokens, 'hello', 'string.quoted.double.nirqoba');
  assertTokenScope(tokens, '\\n', 'constant.character.escape.nirqoba');
  assertTokenScope(tokens, '\\e', 'constant.character.escape.nirqoba');
  assertTokenScope(tokens, '\\x1b', 'constant.character.escape.nirqoba');
  assertTokenScope(tokens, 'world', 'string.quoted.double.nirqoba');

  const invalid = await tokenizeLine('let string s = "bad\\q";');
  assertTokenScope(invalid, '\\q', 'invalid.illegal.escape.nirqoba');
});

test('unterminated strings stop at the end of the line', async () => {
  const lines = await tokenizeText('let string s = "open\nlet int x = 1;');
  assertTokenScope(lines[0], 'open', 'string.quoted.double.nirqoba');
  assertTokenScope(lines[1], 'let', 'variable.other.binding.nirqoba');
});

test('character literals and their escapes are recognised', async () => {
  let tokens = await tokenizeLine("let char c = 'A';");
  assertTokenScope(tokens, 'A', 'string.quoted.single.nirqoba');

  tokens = await tokenizeLine("let char quote = '\\'';");
  assertTokenScope(tokens, "\\'", 'constant.character.escape.nirqoba');

  tokens = await tokenizeLine("let char escape = '\\x1b';");
  assertTokenScope(tokens, '\\x1b', 'constant.character.escape.nirqoba');
});

test('numeric literals and suffixes are recognised', async () => {
  let tokens = await tokenizeLine('let int a = 42;');
  assertTokenScope(tokens, '42', 'constant.numeric.integer.nirqoba');

  tokens = await tokenizeLine('let int b = 0xDEAD_BEEF;');
  assertTokenScope(tokens, '0xDEAD_BEEF', 'constant.numeric.hex.nirqoba');

  tokens = await tokenizeLine('let int c = 0b1100_1010;');
  assertTokenScope(tokens, '0b1100_1010', 'constant.numeric.binary.nirqoba');

  tokens = await tokenizeLine('let double d = 3.14159;');
  assertTokenScope(tokens, '3.14159', 'constant.numeric.float.nirqoba');

  tokens = await tokenizeLine('let double e = 6.022e23;');
  assertTokenScope(tokens, '6.022e23', 'constant.numeric.float.nirqoba');

  tokens = await tokenizeLine('let uint32 f = 0xFF_FFuint32;');
  assertTokenScope(tokens, '0xFF_FF', 'constant.numeric.hex.nirqoba');
  assertTokenScope(tokens, 'uint32', 'storage.type.numeric.nirqoba', 1);

  tokens = await tokenizeLine('let double g = 1.5float;');
  assertTokenScope(tokens, '1.5', 'constant.numeric.float.nirqoba');
  assertTokenScope(tokens, 'float', 'storage.type.numeric.nirqoba');
});

test('function and type declarations are recognised', async () => {
  let tokens = await tokenizeLine('int function area(Shape s) {');
  assertTokenScope(tokens, 'int', 'storage.type.primitive.nirqoba');
  assertTokenScope(tokens, 'function', 'keyword.declaration.function.nirqoba');
  assertTokenScope(tokens, 'function', 'meta.function.declaration.nirqoba');
  assertTokenScope(tokens, 'area', 'entity.name.function.nirqoba');
  assertTokenScope(tokens, 'area', 'meta.function.declaration.nirqoba');
  assertTokenScope(tokens, 'Shape', 'entity.name.type.nirqoba');
  assertTokenScope(tokens, '{', 'punctuation.section.block.begin.nirqoba');

  tokens = await tokenizeLine('struct Point {');
  assertTokenScope(tokens, 'struct', 'storage.type.declaration.nirqoba');
  assertTokenScope(tokens, 'Point', 'entity.name.type.nirqoba');
  assertTokenScope(tokens, 'Point', 'meta.type.declaration.nirqoba');

  tokens = await tokenizeLine('type Handle = ptr void;');
  assertTokenScope(tokens, 'type', 'storage.type.declaration.nirqoba');
  assertTokenScope(tokens, 'Handle', 'entity.name.type.nirqoba');
  assertTokenScope(tokens, 'ptr', 'variable.other.ownership.nirqoba');
  assertTokenScope(tokens, 'void', 'storage.type.primitive.nirqoba');

  tokens = await tokenizeLine('T function identity<T>(T value) {');
  assertTokenScope(tokens, 'identity', 'entity.name.function.nirqoba');

  tokens = await tokenizeLine('impl Sized for Point {');
  assertTokenScope(tokens, 'impl', 'storage.type.impl.nirqoba');
  assertTokenScope(tokens, 'Sized', 'entity.name.type.nirqoba');
});

test('visibility, static and calling convention modifiers are separate', async () => {
  const tokens = await tokenizeLine('public static function new(int start) -> Counter {');
  assertTokenScope(tokens, 'public', 'entity.name.type.visibility.nirqoba');
  assertTokenScope(tokens, 'static', 'storage.modifier.static.nirqoba');
  assertTokenScope(tokens, '->', 'keyword.operator.arrow.nirqoba');
  assertTokenScope(tokens, 'Counter', 'entity.name.type.nirqoba');

  const staticToken = findToken(tokens, 'static');
  assert.ok(!staticToken.scopes.includes('entity.name.type.visibility.nirqoba'));

  const ffi = await tokenizeLine('extern "C" __stdcall void function Sleep(uint32 ms);');
  assertTokenScope(ffi, 'extern', 'storage.modifier.extern.nirqoba');
  assertTokenScope(ffi, '"C"', 'string.quoted.double.nirqoba');
  assertTokenScope(ffi, '__stdcall', 'storage.modifier.calling-convention.nirqoba');
  assertTokenScope(ffi, 'Sleep', 'entity.name.function.nirqoba');
});

test('access, operational and binding keywords use distinct theme-safe scope families', async () => {
  const declaration = await tokenizeLine('public let int count = 1;');
  assertTokenScope(declaration, 'public', 'entity.name.type.visibility.nirqoba');
  assertTokenScope(declaration, 'let', 'variable.other.binding.nirqoba');

  const pointer = await tokenizeLine('public ptr int address = nullptr;');
  assertTokenScope(pointer, 'public', 'entity.name.type.visibility.nirqoba');
  assertTokenScope(pointer, 'ptr', 'variable.other.ownership.nirqoba');

  const control = await tokenizeLine('if (ready) { return 1; } else { const int fallback = 2; }');
  assertTokenScope(control, 'if', 'keyword.control.nirqoba');
  assertTokenScope(control, 'return', 'keyword.control.nirqoba');
  assertTokenScope(control, 'else', 'keyword.control.nirqoba');
  assertTokenScope(control, 'const', 'variable.other.binding.nirqoba');

  const errorFlow = await tokenizeLine('attempt work() fetch_error { error_type Boom: fallback 0; };');
  for (const word of ['attempt', 'fetch_error', 'error_type', 'fallback']) {
    assertTokenScope(errorFlow, word, 'keyword.control.exception.nirqoba');
  }

  for (const [tokens, text, family] of [
    [declaration, 'public', 'keyword.control.'],
    [declaration, 'public', 'variable.other.'],
    [declaration, 'let', 'keyword.control.'],
    [declaration, 'let', 'entity.name.type.'],
    [pointer, 'ptr', 'keyword.control.'],
    [pointer, 'ptr', 'entity.name.type.'],
    [control, 'if', 'entity.name.type.'],
    [control, 'if', 'variable.other.'],
    [errorFlow, 'attempt', 'entity.name.type.'],
    [errorFlow, 'attempt', 'variable.other.']
  ]) {
    const token = findToken(tokens, text);
    assert.ok(token, `missing token ${text}`);
    assert.equal(
      token.scopes.some((scope) => scope.startsWith(family)),
      false,
      `${text} must not enter the ${family} family (scopes: ${token.scopes.join(', ')})`
    );
  }
});

test('ownership and pointer modifiers are recognised', async () => {
  let tokens = await tokenizeLine('void function f(borrow mut ptr Game g) {');
  assertTokenScope(tokens, 'borrow', 'variable.other.ownership.nirqoba');
  assertTokenScope(tokens, 'mut', 'variable.other.ownership.nirqoba');
  assertTokenScope(tokens, 'ptr', 'variable.other.ownership.nirqoba');
  assertTokenScope(tokens, 'Game', 'entity.name.type.nirqoba');

  tokens = await tokenizeLine('public owned ptr item;');
  assertTokenScope(tokens, 'owned', 'variable.other.ownership.nirqoba');
});

test('manual and managed ownership qualifiers are recognised in every valid context', async () => {
  let tokens = await tokenizeLine('manual ptr Node head;');
  assertTokenScope(tokens, 'manual', 'variable.other.ownership.nirqoba');
  assertTokenScope(tokens, 'ptr', 'variable.other.ownership.nirqoba');

  tokens = await tokenizeLine('managed ptr Node head;');
  assertTokenScope(tokens, 'managed', 'variable.other.ownership.nirqoba');

  tokens = await tokenizeLine('void function take(managed Node node) {');
  assertTokenScope(tokens, 'managed', 'variable.other.ownership.nirqoba');

  tokens = await tokenizeLine('managed<Payload> payload;');
  assertTokenScope(tokens, 'managed', 'support.type.memory.nirqoba');
  assertTokenScope(tokens, 'Payload', 'entity.name.type.nirqoba');

  tokens = await tokenizeLine('manual<Payload> payload;');
  assertTokenScope(tokens, 'manual', 'support.type.memory.nirqoba');

  tokens = await tokenizeLine('let int manual = 5;');
  assertNoScope(tokens, 'variable.other.ownership.nirqoba');

  const lines = await tokenizeText('// managed<Payload> manual ptr Node\nlet string s = "managed ptr manual";');
  for (const line of lines) {
    assertNoScope(line, 'variable.other.ownership.nirqoba');
    assertNoScope(line, 'support.type.memory.nirqoba');
  }
});

test('propagation keyword and range operators are recognised', async () => {
  let tokens = await tokenizeLine('propagate result;');
  assertTokenScope(tokens, 'propagate', 'keyword.operator.propagation.nirqoba');

  tokens = await tokenizeLine('match n { 0..=3 => 1, _ => 0 };');
  assertTokenScope(tokens, '..=', 'keyword.operator.range.nirqoba');
  assertNoScope(tokens, 'punctuation.accessor.nirqoba');

  tokens = await tokenizeLine('match n { 0..10 => 1, 11.. => 2 };');
  assertTokenScope(tokens, '..', 'keyword.operator.range.nirqoba');

  tokens = await tokenizeLine('extern "C" int32 function printf(ptr byte fmt, ...);');
  assertTokenScope(tokens, '...', 'keyword.operator.variadic.nirqoba');

  const lines = await tokenizeText('// propagate 0..=3\nlet string s = "propagate 0..3";');
  assertNoScope(lines[0], 'keyword.operator.propagation.nirqoba');
  assertNoScope(lines[0], 'keyword.operator.range.nirqoba');
  assertNoScope(lines[1], 'keyword.operator.propagation.nirqoba');
  assertNoScope(lines[1], 'keyword.operator.range.nirqoba');
});

test('readonly, comptime and static_assert are recognised', async () => {
  let tokens = await tokenizeLine('comptime int function twice(int n) { return n * 2; }');
  assertTokenScope(tokens, 'comptime', 'storage.modifier.comptime.nirqoba');
  assertTokenScope(tokens, 'int', 'storage.type.primitive.nirqoba');

  tokens = await tokenizeLine('readonly Point& view = p;');
  assertTokenScope(tokens, 'readonly', 'storage.modifier.readonly.nirqoba');

  tokens = await tokenizeLine('int function first(readonly int& source) {');
  assertTokenScope(tokens, 'readonly', 'storage.modifier.readonly.nirqoba');

  tokens = await tokenizeLine('let int working = readonly source + 1;');
  assertTokenScope(tokens, 'readonly', 'storage.modifier.readonly.nirqoba');

  tokens = await tokenizeLine('static_assert(sizeof(Cell) == 16);');
  assertTokenScope(tokens, 'static_assert', 'support.function.builtin.nirqoba');

  tokens = await tokenizeLine('let int comptime = 1;');
  assertNoScope(tokens, 'storage.modifier.comptime.nirqoba');

  const lines = await tokenizeText('// comptime readonly static_assert\nlet string s = "comptime readonly static_assert";');
  assertNoScope(lines[0], 'storage.modifier.comptime.nirqoba');
  assertNoScope(lines[0], 'storage.modifier.readonly.nirqoba');
  assertNoScope(lines[0], 'support.function.builtin.nirqoba');
});

test('standard library receivers are recognised as qualified calls', async () => {
  for (const [line, receiver, fn] of [
    ['let v = math3d.vec3_new(1.0 as float, 2.0 as float, 3.0 as float);', 'math3d', 'vec3_new'],
    ['text_map.text_map_put<int>(&m, key, 1);', 'text_map', 'text_map_put'],
    ['let r = random.splitmix64(1);', 'random', 'splitmix64'],
    ['terminal.clear_screen();', 'terminal', 'clear_screen']
  ]) {
    const tokens = await tokenizeLine(line);
    assertTokenScope(tokens, receiver, 'support.class.builtin.nirqoba');
    assertTokenScope(tokens, fn, 'support.function.builtin.nirqoba');
  }
});

test('standard library type-qualified calls are recognised', async () => {
  for (const [line, moduleName, typeName, fn] of [
    ['let rng = random.Rng.from_seed(7 as uint64);', 'random', 'Rng', 'from_seed'],
    ['let rng = random.Rng.with_stream(1 as uint64, 2 as uint64);', 'random', 'Rng', 'with_stream'],
    ['let rng = random.Rng.new(7 as uint64);', 'random', 'Rng', 'new'],
    ['let term = terminal.Terminal.new();', 'terminal', 'Terminal', 'new'],
    ['let key = terminal.KeyEvent.empty();', 'terminal', 'KeyEvent', 'empty']
  ]) {
    const tokens = await tokenizeLine(line);
    assertTokenScope(tokens, moduleName, 'support.class.builtin.nirqoba');
    assertTokenScope(tokens, typeName, 'support.type.builtin.nirqoba');
    assertTokenScope(tokens, fn, 'support.function.builtin.nirqoba');
  }

  const local = await tokenizeLine('let item = widget.Terminal.new();');
  assert.equal(
    local.some((token) => token.scopes.includes('support.function.builtin.nirqoba')),
    false,
    'non-standard module chains must not be highlighted as builtins'
  );
});

test('annotations are recognised', async () => {
  const tokens = await tokenizeLine('@repr(C)');
  assertTokenScope(tokens, '@', 'punctuation.definition.annotation.nirqoba');
  assertTokenScope(tokens, 'repr', 'storage.type.annotation.nirqoba');
  assertTokenScope(tokens, 'C', 'storage.modifier.abi.nirqoba');

  const generic = await tokenizeLine('@Nullable');
  assertTokenScope(generic, 'Nullable', 'storage.type.annotation.nirqoba');
});

test('types, built-ins and variants are recognised', async () => {
  let tokens = await tokenizeLine('let Result<int, ParseErr> value = Ok(1);');
  assertTokenScope(tokens, 'Result', 'support.type.builtin.nirqoba');
  assertTokenScope(tokens, 'Ok', 'support.constant.variant.nirqoba');
  assertTokenScope(tokens, 'ParseErr', 'entity.name.type.nirqoba');

  tokens = await tokenizeLine('let int n = list.list_len<string_owned>(&argv);');
  assertTokenScope(tokens, 'list', 'support.class.builtin.nirqoba');
  assertTokenScope(tokens, 'list_len', 'support.function.builtin.nirqoba');
  assertTokenScope(tokens, 'string_owned', 'storage.type.primitive.nirqoba');

  tokens = await tokenizeLine('memory.profiler.report();');
  assertTokenScope(tokens, 'memory', 'support.class.builtin.nirqoba');
  assertTokenScope(tokens, 'profiler', 'support.class.builtin.nirqoba');
  assertTokenScope(tokens, 'report', 'support.function.builtin.nirqoba');

  tokens = await tokenizeLine('memory.owned_array<list.List<int>>(4);');
  assertTokenScope(tokens, 'memory', 'support.class.builtin.nirqoba');
  assertTokenScope(tokens, 'owned_array', 'support.function.builtin.nirqoba');

  tokens = await tokenizeLine('print(1);');
  assertTokenScope(tokens, 'print', 'support.function.builtin.nirqoba');
});

test('generic type paths are not treated as calls', async () => {
  const tokens = await tokenizeLine('list.List<int> values;');
  const list = findToken(tokens, 'List');
  assert.ok(list);
  assert.ok(list.scopes.includes('entity.name.type.nirqoba'));
});

test('operators and punctuation are recognised', async () => {
  const tokens = await tokenizeLine('if (a >= b && c != d) { a <<= 1; }');
  assertTokenScope(tokens, 'if', 'keyword.control.nirqoba');
  assertTokenScope(tokens, '>=', 'keyword.operator.comparison.nirqoba');
  assertTokenScope(tokens, '&&', 'keyword.operator.logical.nirqoba');
  assertTokenScope(tokens, '!=', 'keyword.operator.comparison.nirqoba');
  assertTokenScope(tokens, '<<=', 'keyword.operator.assignment.compound.nirqoba');
  assertTokenScope(tokens, ';', 'punctuation.terminator.statement.nirqoba');

  const match = await tokenizeLine('match value { 0 => 1, _ => 2 };');
  assertTokenScope(match, 'match', 'keyword.control.nirqoba');
  assertTokenScope(match, '=>', 'keyword.operator.fat-arrow.nirqoba');
  assertTokenScope(match, '_', 'variable.language.wildcard.nirqoba');

  const propagation = await tokenizeLine('let int value = call()?;');
  assertTokenScope(propagation, '?', 'keyword.operator.propagation.nirqoba');

  const variadic = await tokenizeLine('extern "C" int32 function printf(ptr byte fmt, ...);');
  assertTokenScope(variadic, '...', 'keyword.operator.variadic.nirqoba');

  const accessor = await tokenizeLine('Shape.Circle(r);');
  assertTokenScope(accessor, '.', 'punctuation.accessor.nirqoba');
  assertTokenScope(accessor, 'Circle', 'entity.name.type.nirqoba');
});

test('async, task and exception keywords are recognised', async () => {
  let tokens = await tokenizeLine('async int function producer(Channel<int> ch) {');
  assertTokenScope(tokens, 'async', 'keyword.control.async.nirqoba');
  assertTokenScope(tokens, 'Channel', 'support.type.concurrency.nirqoba');
  assertTokenScope(tokens, 'producer', 'entity.name.function.nirqoba');

  tokens = await tokenizeLine('task_scope {');
  assertTokenScope(tokens, 'task_scope', 'keyword.control.async.nirqoba');

  tokens = await tokenizeLine('Task<int> job = launch producer(ch);');
  assertTokenScope(tokens, 'Task', 'support.type.concurrency.nirqoba');
  assertTokenScope(tokens, 'launch', 'keyword.control.async.nirqoba');

  tokens = await tokenizeLine('await channel.send(ch, 1);');
  assertTokenScope(tokens, 'await', 'keyword.control.async.nirqoba');

  tokens = await tokenizeLine('error_type Empty OR OutOfRange: fallback 1;');
  assertTokenScope(tokens, 'error_type', 'keyword.control.exception.nirqoba');
  assertTokenScope(tokens, 'OR', 'keyword.operator.logical.nirqoba');
  assertTokenScope(tokens, 'fallback', 'keyword.control.exception.nirqoba');
});

test('labels, goto, defer and self are recognised', async () => {
  const lines = await tokenizeText('int function f() {\ndone:\n    return 0;\n}');
  assertTokenScope(lines[1], 'done', 'entity.name.label.nirqoba');
  assertTokenScope(lines[1], ':', 'punctuation.separator.colon.nirqoba');

  let tokens = await tokenizeLine('goto done;');
  assertTokenScope(tokens, 'goto', 'keyword.control.flow.nirqoba');
  assertTokenScope(tokens, 'done', 'entity.name.label.nirqoba');

  tokens = await tokenizeLine('defer print("done");');
  assertTokenScope(tokens, 'defer', 'keyword.control.nirqoba');
  assertTokenScope(tokens, 'print', 'support.function.builtin.nirqoba');

  tokens = await tokenizeLine('self.count = self.count + 1;');
  assertTokenScope(tokens, 'self', 'variable.language.self.nirqoba', 0);
  assertTokenScope(tokens, 'self', 'variable.language.self.nirqoba', 1);
});

test('keywords inside strings and comments are not highlighted', async () => {
  const lines = await tokenizeText(
    'let string s = "if else function struct";\n// if else function struct'
  );

  for (const scope of [
    'keyword.control.nirqoba',
    'keyword.declaration.function.nirqoba',
    'storage.type.declaration.nirqoba'
  ]) {
    assertNoScope(lines[0], scope);
    assertNoScope(lines[1], scope);
  }
});

test('all fixtures tokenize without invalid scopes', async () => {
  const fixtureDir = path.join(__dirname, 'fixtures');
  const files = fs.readdirSync(fixtureDir).filter((file) => file.endsWith('.nrqba'));
  assert.ok(files.length >= 6, 'expected representative fixtures');

  for (const file of files) {
    const text = fs.readFileSync(path.join(fixtureDir, file), 'utf8');
    assert.match(text, /^module [a-z_]+;/, `${file} must declare a module`);
    const lines = await tokenizeText(text);

    for (const tokens of lines) {
      for (const token of tokens) {
        assert.ok(
          !token.scopes.some((scope) => scope.startsWith('invalid.')),
          `${file}: invalid scope on ${JSON.stringify(token.text)}`
        );
      }
    }
  }
});
