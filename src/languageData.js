'use strict';

const KEYWORDS = new Set([
  'module', 'import', 'function', 'fn', 'let', 'var', 'const', 'register',
  'return', 'if', 'else', 'while', 'do', 'for', 'in', 'break', 'continue',
  'switch', 'case', 'default', 'match', 'struct', 'class', 'enum', 'interface',
  'trait', 'type', 'impl', 'where', 'public', 'private', 'protected', 'static',
  'extern', 'async', 'await', 'task_scope', 'launch', 'launch_io',
  'with_timeout', 'attempt', 'fetch_error', 'error_type', 'fallback', 'resolve',
  'OR', 'defer', 'goto', 'as', 'self', 'true', 'false', 'borrow', 'mut',
  'owned', 'shared', 'managed', 'manual', 'ptr', 'propagate'
]);

const KEYWORD_ENTRIES = [
  ['module', 'Declares the module name of the current file. The file name must match the module name.'],
  ['import', 'Imports another module. An optional `as` alias gives the module a local name.'],
  ['function', 'Declares a function. The return type comes before the keyword: `int function add(int a, int b) { ... }`.'],
  ['fn', 'Introduces a function type or a closure: `fn(int) -> int`.'],
  ['let', 'Declares an immutable binding: `let int count = 0;`.'],
  ['var', 'Declares a mutable binding: `var int count = 0;`.'],
  ['const', 'Declares a compile-time constant: `const int MAX = 100;`.'],
  ['register', 'Binding qualifier that forbids `&` and escaping captures. It comes before `let` or `var`.'],
  ['return', 'Returns from the current function, with an optional value.'],
  ['if', 'Runs a block when a condition is true. Parentheses are required.'],
  ['else', 'Runs the alternative block of an `if` statement.'],
  ['while', 'Runs a block while a condition is true.'],
  ['do', 'Runs a block once, then repeats while the condition is true.'],
  ['for', 'Counted loop or collection loop. Use `for (var i = 0; i < n; i += 1)`.'],
  ['in', 'Binds the loop value in a `for (value in items)` loop.'],
  ['break', 'Leaves the innermost loop or switch.'],
  ['continue', 'Goes to the next loop iteration.'],
  ['switch', 'Multi-way statement. There is no implicit fallthrough.'],
  ['case', 'One arm of a `switch` statement.'],
  ['default', 'Fallback arm of a `switch` statement.'],
  ['match', 'Exhaustive pattern-matching expression. Arms use `=>` and are separated by commas.'],
  ['struct', 'Declares a value-type aggregate with named fields.'],
  ['class', 'Declares a class with fields, methods and visibility modifiers.'],
  ['enum', 'Declares an enumeration or an algebraic data type with data-carrying variants.'],
  ['interface', 'Declares a behavioural contract. Implement it with `impl`.'],
  ['trait', 'Reserved for post-1.0 trait support. Use `interface` and `impl` instead.'],
  ['type', 'Declares a type alias: `type Handle = ptr void;`.'],
  ['impl', 'Implements an interface for a type: `impl Sized for Point`.'],
  ['where', 'Adds a generic bound after a parameter list: `where T: Comparable`.'],
  ['public', 'Makes a declaration or member visible outside its module or class.'],
  ['private', 'Restricts a declaration or member to its module or class.'],
  ['protected', 'Protected visibility for class members.'],
  ['static', 'Declares a class method that does not use `self`.'],
  ['comptime', 'Marks a function or declaration as compile-time evaluated: `comptime int function twice(int n)`.'],
  ['readonly', 'Marks a read-only borrow or view: `readonly T&`. Also yields a read-only view of a value.'],
  ['extern', 'Declares an external C ABI function. Add a calling convention when needed.'],
  ['async', 'Marks a function as asynchronous.'],
  ['await', 'Suspends an async function until a task, channel or timer resolves.'],
  ['task_scope', 'Starts a structured concurrency scope. Child tasks finish before the scope exits.'],
  ['launch', 'Starts a CPU-pool task inside a `task_scope`.'],
  ['launch_io', 'Starts an I/O-pool task inside a `task_scope`.'],
  ['with_timeout', 'Bounds an async block with a millisecond deadline.'],
  ['attempt', 'Starts an error-handling expression or block.'],
  ['fetch_error', 'Attaches error recovery arms to an `attempt` expression.'],
  ['error_type', 'Selects error variants in a `fetch_error` arm.'],
  ['fallback', 'Supplies the recovery value in a `fetch_error` arm.'],
  ['resolve', 'Yields the success value from a grouped `attempt` block.'],
  ['propagate', 'Explicitly returns an error from a `Result`-returning function: `propagate expr;`.'],
  ['OR', 'Combines error variants in an `error_type` arm.'],
  ['defer', 'Runs a statement when the enclosing scope exits. Cleanups run last-in, first-out.'],
  ['goto', 'Jumps to a label in the same function.'],
  ['as', 'Explicit type conversion. Nirqoba does not convert numeric types implicitly.'],
  ['self', 'Implicit receiver inside a class or impl method.'],
  ['true', 'Boolean literal for true.'],
  ['false', 'Boolean literal for false.'],
  ['borrow', 'Marks a borrowed pointer or view: `borrow ptr T`, `borrow mut ptr T`.'],
  ['mut', 'Marks mutable access in a borrow: `borrow mut ptr T`.'],
  ['owned', 'Marks an owned pointer or resource field.'],
  ['shared', 'Marks shared reference-counted ownership.'],
  ['managed', 'Marks opt-in garbage-collected storage.'],
  ['manual', 'Marks explicit allocator ownership.'],
  ['ptr', 'Pointer type constructor: `ptr T`.']
];

const TYPE_ENTRIES = [
  ['int', 'Signed machine-word integer type.'],
  ['isize', 'Pointer-sized signed integer type.'],
  ['int4', 'Signed 4-bit integer type.'],
  ['int8', 'Signed 8-bit integer type.'],
  ['int12', 'Signed 12-bit integer type.'],
  ['int16', 'Signed 16-bit integer type.'],
  ['int24', 'Signed 24-bit integer type.'],
  ['int32', 'Signed 32-bit integer type.'],
  ['int64', 'Signed 64-bit integer type.'],
  ['i8', 'Deprecated alias for `int8`.'],
  ['i16', 'Deprecated alias for `int16`.'],
  ['i32', 'Deprecated alias for `int32`.'],
  ['i64', 'Deprecated alias for `int64`.'],
  ['uint', 'Unsigned machine-word integer type.'],
  ['usize', 'Pointer-sized unsigned integer type.'],
  ['uint4', 'Unsigned 4-bit integer type.'],
  ['uint8', 'Unsigned 8-bit integer type.'],
  ['uint12', 'Unsigned 12-bit integer type.'],
  ['uint16', 'Unsigned 16-bit integer type.'],
  ['uint24', 'Unsigned 24-bit integer type.'],
  ['uint32', 'Unsigned 32-bit integer type.'],
  ['uint64', 'Unsigned 64-bit integer type.'],
  ['u8', 'Deprecated alias for `uint8`.'],
  ['u16', 'Deprecated alias for `uint16`.'],
  ['u32', 'Deprecated alias for `uint32`.'],
  ['u64', 'Deprecated alias for `uint64`.'],
  ['byte', 'Unsigned 8-bit raw byte type, used in buffers and FFI.'],
  ['t1', '1.58-bit ternary type with values -1, 0 and 1.'],
  ['float', 'IEEE 754 32-bit floating-point type.'],
  ['double', 'IEEE 754 64-bit floating-point type.'],
  ['float4', '4-bit signed quantized floating-point type.'],
  ['float8', '8-bit signed quantized floating-point type.'],
  ['float12', '12-bit signed quantized floating-point type.'],
  ['float16', 'IEEE 754 16-bit floating-point type.'],
  ['float24', '24-bit signed quantized floating-point type.'],
  ['ufloat4', '4-bit unsigned quantized floating-point type.'],
  ['ufloat8', '8-bit unsigned quantized floating-point type.'],
  ['ufloat12', '12-bit unsigned quantized floating-point type.'],
  ['ufloat16', '16-bit unsigned quantized floating-point type.'],
  ['ufloat24', '24-bit unsigned quantized floating-point type.'],
  ['f32', 'Deprecated alias for `float`.'],
  ['f64', 'Deprecated alias for `double`.'],
  ['bool', 'Boolean type with `true` and `false` values.'],
  ['char', 'A single Unicode scalar value in single quotes.'],
  ['string', 'Borrowed UTF-8 string view.'],
  ['string_owned', 'Heap-owned UTF-8 string released by the memory manager.'],
  ['void', 'Unit return type for functions that return no value.'],
  ['Result', 'Built-in result type: `Result<T, E>`, with `Ok` and `Err` variants.'],
  ['Option', 'Built-in optional type, with `Some` and `None` variants.'],
  ['Task', 'Handle to an async task.'],
  ['Channel', 'Channel type for communication between tasks.'],
  ['Stream', 'Stream type for asynchronous sequences.'],
  ['Mutex', 'Mutual exclusion type for shared state.'],
  ['Semaphore', 'Counting semaphore type.'],
  ['Vec3', '3D float vector from `math3d` with `x`, `y` and `z` fields (`@repr(C)`).'],
  ['Vec4', '4D float vector from `math3d` with `x`, `y`, `z` and `w` fields (`@repr(C)`).'],
  ['Mat4', 'Column-major 4x4 float32 matrix from `math3d` (`data[col * 4 + row]`, 64 bytes).'],
  ['Rng', 'Deterministic Xoshiro256** PRNG class from `random`, seeded via SplitMix64.'],
  ['Terminal', 'Console controller from `terminal` for raw mode, ANSI output and key polling.'],
  ['KeyEvent', 'Keyboard event returned by `terminal.Terminal.poll_key()`.']
];

const BUILTIN_ENTRIES = [
  ['print', 'Built-in output function for scalars, booleans, characters and strings.'],
  ['sizeof', 'Compile-time byte size operator: `sizeof(T)`.'],
  ['static_assert', 'Compile-time assertion: `static_assert(condition);`.']
];

const MODULE_ENTRIES = [
  ['memory', 'Standard memory module for allocation, deallocation and array helpers.'],
  ['list', 'Standard list module. Functions include `list.list_new<T>(cap)` and `list.list_push<T>(&list, value)`.'],
  ['hashmap', 'Standard hash map module.'],
  ['set', 'Standard set module.'],
  ['text', 'Standard text module for Unicode code point operations.'],
  ['string', 'Standard string module. `string` is a borrowed view; `string_owned` is owned.'],
  ['file', 'Standard file module for reading and writing files.'],
  ['fs', 'Standard filesystem module. `fs.read_bytes(path)` returns a `Result`.'],
  ['env', 'Standard environment module. `env.args()` returns the command-line arguments.'],
  ['result', 'Standard result module. `result.ok(value)` and `result.err(error)` build a `Result`.'],
  ['option', 'Standard option module for optional values.'],
  ['channel', 'Concurrency module for channels. `channel.create<T>(capacity)` creates one.'],
  ['stream', 'Concurrency module for streams.'],
  ['task', 'Concurrency module for task handles and task scopes.'],
  ['mutex', 'Concurrency module for mutexes.'],
  ['semaphore', 'Concurrency module for semaphores.'],
  ['time', 'Standard time module.'],
  ['math', 'Standard math module. Functions include `math.sqrt` and `math.sin`.'],
  ['math3d', '3D linear algebra module. Types `Vec3`, `Vec4`, `Mat4`; functions include `math3d.vec3_new` and `math3d.mat4_identity`.'],
  ['text_map', 'Text-keyed wrapper over `hashmap.HashMap<string, V>`. Functions: `text_map.text_map_put`, `text_map_get`, `text_map_contains`, `text_map_get_or`, `text_map_len`.'],
  ['random', 'Deterministic PRNG and 64-bit hashing module. Class `random.Rng`; functions `random.splitmix64`, `random.fnv1a_64`, `random.fnv1a_64_bytes`, `random.shuffle`.'],
  ['terminal', 'Win32 console and ANSI/VT control module. Classes `Terminal` and `KeyEvent`.'],
  ['gc', 'Opt-in garbage collection module.'],
  ['soa', 'Structure-of-arrays helper module.'],
  ['drop', 'Namespace for `drop.in_place<T>(&slot)`.'],
  ['system', 'Standard system module.'],
  ['socket', 'Standard socket module.']
];

const EXTRA = {
  module: {
    signature: 'module app;',
    example: 'module app;\n\nimport list;',
    notes: 'A file name must match its module name.'
  },
  import: {
    signature: 'import list;',
    example: 'import list;\nimport "lib/std/math" as math_lib;',
    notes: 'Quoted paths and `as` aliases are supported.'
  },
  function: {
    signature: 'int function add(int a, int b)',
    example: 'int function add(int a, int b) {\n    return a + b;\n}',
    notes: 'The return type comes before `function`.'
  },
  let: {
    signature: 'let int count = 0;',
    example: 'let int count = 0;',
    notes: 'The binding cannot be reassigned.'
  },
  var: {
    signature: 'var int count = 0;',
    example: 'var int count = 0;\ncount += 1;',
    notes: 'The binding can be reassigned.'
  },
  const: {
    signature: 'const int MAX = 100;',
    example: 'const int MAX = 100;',
    notes: 'The initializer must fold at compile time.'
  },
  struct: {
    signature: 'struct Point { ... }',
    example: 'struct Point {\n    public int x;\n    public int y;\n}',
    notes: 'Structs use value semantics by default.'
  },
  class: {
    signature: 'class Counter { ... }',
    example: 'class Counter {\n    private int count;\n\n    public int function next() {\n        self.count = self.count + 1;\n        return self.count;\n    }\n}',
    notes: 'Methods use an implicit `self` receiver.'
  },
  enum: {
    signature: 'enum Shape { ... }',
    example: 'enum Shape {\n    Circle(int),\n    Point\n}',
    notes: 'Variants are accessed as `Shape.Circle(value)`.'
  },
  interface: {
    signature: 'interface Sized { ... }',
    example: 'interface Sized {\n    int function size();\n}',
    notes: 'Implement an interface with `impl`.'
  },
  impl: {
    signature: 'impl Sized for Point { ... }',
    example: 'impl Sized for Point {\n    int function size() {\n        return 8;\n    }\n}',
    notes: 'Methods do not declare `self` in the parameter list.'
  },
  type: {
    signature: 'type Handle = ptr void;',
    example: 'type Handle = ptr void;',
    notes: 'A type alias does not create a new runtime type.'
  },
  if: {
    signature: 'if (condition) { ... }',
    example: 'if (value > 0) {\n    print(value);\n}',
    notes: 'Parentheses around the condition are required.'
  },
  else: {
    signature: 'else { ... }',
    example: 'if (value > 0) {\n    print(1);\n} else {\n    print(0);\n}',
    notes: 'An `else` branch follows an `if` block.'
  },
  while: {
    signature: 'while (condition) { ... }',
    example: 'while (i < limit) {\n    i += 1;\n}',
    notes: 'The condition is checked before each iteration.'
  },
  for: {
    signature: 'for (var i = 0; i < limit; i += 1) { ... }',
    example: 'for (var i = 0; i < 4; i += 1) {\n    print(i);\n}',
    notes: 'Nirqoba uses C-style counted loops and `for (value in items)` collection loops.'
  },
  return: {
    signature: 'return value;',
    example: 'int function answer() {\n    return 42;\n}',
    notes: 'A non-`void` function must return on all control paths.'
  },
  break: {
    signature: 'break;',
    example: 'while (true) {\n    break;\n}',
    notes: 'Leaves the innermost loop or switch.'
  },
  continue: {
    signature: 'continue;',
    example: 'while (i < 4) {\n    i += 1;\n    continue;\n}',
    notes: 'Continues with the next loop iteration.'
  },
  match: {
    signature: 'match value { pattern => result, ... }',
    example: 'let int value = match result {\n    Result.Ok(int n) => n,\n    Result.Err(int e) => 0 - e\n};',
    notes: 'The arms must be exhaustive. Separate arms with commas.'
  },
  switch: {
    signature: 'switch (value) { case ...: { ... } }',
    example: 'switch (code) {\n    case 0: {\n        return 1;\n    }\n    default: {\n        return 0;\n    }\n}',
    notes: 'There is no implicit fallthrough.'
  },
  attempt: {
    signature: 'attempt call() fetch_error { ... }',
    example: 'let int value = attempt check(n) fetch_error {\n    error_type Empty OR OutOfRange: fallback 0;\n};',
    notes: 'The `fetch_error` arms must cover the error cases or provide a fallback.'
  },
  async: {
    signature: 'async int function producer(Channel<int> ch)',
    example: 'async int function producer(Channel<int> ch) {\n    return 0;\n}',
    notes: 'Call async functions inside a `task_scope` and `await` their task.'
  },
  task_scope: {
    signature: 'task_scope { ... }',
    example: 'task_scope {\n    Task<int> job = launch producer(ch);\n    let int value = await job;\n}',
    notes: 'Child tasks finish before the scope exits.'
  },
  borrow: {
    signature: 'borrow mut ptr Game g',
    example: 'void function raise_score(borrow mut ptr Game g, int amount) {\n    (*g).score += amount;\n}',
    notes: 'A borrowed pointer is passed with `&`.'
  },
  ptr: {
    signature: 'var ptr int value = &count;',
    example: 'var int count = 0;\nvar ptr int value = &count;',
    notes: 'Pointer syntax is `ptr T`, not `T*`. Dereference with `*`.'
  },
  defer: {
    signature: 'defer statement;',
    example: 'defer memory.deallocate(buffer);',
    notes: 'Deferred statements run last-in, first-out.'
  },
  as: {
    signature: 'expression as Type',
    example: 'let double value = count as double;',
    notes: 'Nirqoba does not convert numeric types implicitly.'
  },
  self: {
    signature: 'self.field',
    example: 'self.count = self.count + 1;',
    notes: 'Available inside class and impl methods.'
  },
  int: {
    signature: 'int',
    example: 'let int count = 0;',
    notes: 'Cast explicitly to another numeric type with `as`.'
  },
  string: {
    signature: 'string',
    example: 'let string name = "Nirqoba";',
    notes: '`string` is borrowed. Use `string_owned` for owned text.'
  },
  Result: {
    signature: 'Result<T, E>',
    example: 'let result.Result<int, int> value = result.ok(1);',
    notes: 'The variants are `Ok(T)` and `Err(E)`.'
  },
  Option: {
    signature: 'Option<T>',
    example: 'let option.Option<int> value = option.Option<int>.Some(42);',
    notes: 'The variants are `Some(T)` and `None`.'
  },
  Task: {
    signature: 'Task<T>',
    example: 'Task<int> job = launch producer(ch);',
    notes: 'Await the task inside its `task_scope`.'
  },
  Channel: {
    signature: 'Channel<T>',
    example: 'Channel<int> ch = channel.create<int>(4);',
    notes: 'Create, send, receive and close with the `channel` module.'
  },
  print: {
    signature: 'print(value);',
    example: 'print("hello");',
    notes: 'There is no implicit number-to-string conversion.'
  },
  sizeof: {
    signature: 'sizeof(Type)',
    example: 'let int bytes = sizeof(Cell);',
    notes: 'The value is computed at compile time.'
  },
  memory: {
    signature: 'memory.allocate<T>(size)',
    example: 'var ptr Cell heap = memory.allocate<Cell>(sizeof(Cell));',
    notes: 'Release allocated memory explicitly unless the memory manager owns it.'
  },
  list: {
    signature: 'list.list_new<T>(capacity)',
    example: 'var list.List<int> items = list.list_new<int>(16);',
    notes: 'List functions take a borrowed pointer, for example `&items`.'
  },
  text: {
    signature: 'text.code_point_count(string)',
    example: 'let int count = text.code_point_count("nirqoba");',
    notes: 'Counts Unicode code points, not bytes.'
  },
  result: {
    signature: 'result.ok(value) / result.err(error)',
    example: 'let result.Result<int, int> value = result.ok(1);',
    notes: 'Constructs a `Result` value.'
  },
  channel: {
    signature: 'channel.create<T>(capacity)',
    example: 'var ch = channel.create<int>(4);',
    notes: 'Send and receive with `await` inside async code.'
  },
  task: {
    signature: 'task.release(task)',
    example: 'task.release(job);',
    notes: 'Releases a task handle when it is no longer needed.'
  },
  math: {
    signature: 'math.sqrt(value)',
    example: 'let double root = math.sqrt(16.0);',
    notes: 'Math functions take numeric values.'
  },
  fs: {
    signature: 'fs.read_bytes(path)',
    example: 'let result.Result<list.List<uint8>, int> data = fs.read_bytes("assets/sprite.bin");',
    notes: '`fs.read_bytes` returns a `Result`.'
  },
  file: {
    signature: 'file.read_text(path)',
    example: 'let string content = file.read_text("config.txt");',
    notes: '`file.read_text` returns borrowed text. Use `file.read_text_owned` for owned text.'
  },
  env: {
    signature: 'env.args()',
    example: 'var list.List<string_owned> args = env.args();',
    notes: 'Reads command-line arguments and environment values.'
  },
  time: {
    signature: 'time.now()',
    example: 'let int now = time.now() as int;',
    notes: 'Returns the current time as an integer value.'
  },
  math3d: {
    signature: 'math3d.vec3_new(float x, float y, float z)',
    example: 'import math3d;\nlet v = math3d.vec3_new(0.0 as float, 1.0 as float, 0.0 as float);',
    notes: 'All aggregates are `@repr(C)` with contiguous float32 storage; `Mat4` is column-major (64 bytes).'
  },
  text_map: {
    signature: 'text_map.text_map_put<V>(borrow mut ptr hashmap.HashMap<string, V> map, string key, V value) -> bool',
    example: 'text_map.text_map_put<int>(ages, "ada", 36);',
    notes: '`K` is fixed to `string`; the table is a `hashmap.HashMap<string, V>` hashed with `hashmap.hash_text`. Pass the map pointer, not `&map`.'
  },
  random: {
    signature: 'random.Rng.from_seed(uint64 seed) -> Rng',
    example: 'let rng = random.Rng.from_seed(42 as uint64);',
    notes: 'Local-state Xoshiro256** PRNG seeded via SplitMix64; not cryptographically secure.'
  },
  terminal: {
    signature: 'terminal.Terminal.new() -> Terminal',
    example: 'let term = terminal.Terminal.new();',
    notes: 'Win32 Console API raw mode, ANSI/24-bit color output and non-blocking key polling. `terminal` is Windows-only.'
  }
};

const MEMBER_APIS = {
  memory: [
    {
      label: 'allocate',
      summary: 'Allocates memory for one value of a type.',
      signature: 'memory.allocate<T>(size)',
      example: 'var ptr Cell heap = memory.allocate<Cell>(sizeof(Cell));',
      notes: 'The size is in bytes.'
    },
    {
      label: 'deallocate',
      summary: 'Releases memory returned by an allocation.',
      signature: 'memory.deallocate(pointer)',
      example: 'memory.deallocate(heap);'
    },
    {
      label: 'dynamic_array',
      summary: 'Creates a dynamically sized array.',
      signature: 'memory.dynamic_array<T>()',
      example: 'var items = memory.dynamic_array<int>();'
    },
    {
      label: 'owned_array',
      summary: 'Creates an owned array.',
      signature: 'memory.owned_array<T>(count)',
      example: 'var ints = memory.owned_array<int>(4);'
    },
    {
      label: 'array_view',
      summary: 'Creates a borrowed view over an array section.',
      signature: 'memory.array_view<T>(array, start, length)',
      example: 'let view = memory.array_view<int>(items, 0, 4);'
    },
    {
      label: 'array_append',
      summary: 'Appends a value to a dynamic array.',
      signature: 'memory.array_append(array, value)',
      example: 'memory.array_append(items, 7);'
    },
    {
      label: 'array_live_count',
      summary: 'Returns the number of live array allocations.',
      signature: 'memory.array_live_count()',
      example: 'let int live = memory.array_live_count();'
    },
    {
      label: 'shared_allocate',
      summary: 'Allocates memory with shared reference counting.',
      signature: 'memory.shared_allocate<T>(count)',
      example: 'let value = memory.shared_allocate<int>(4);'
    },
    {
      label: 'shared_retain',
      summary: 'Adds a shared reference.',
      signature: 'memory.shared_retain(pointer)',
      example: 'let copy = memory.shared_retain(value);'
    },
    {
      label: 'shared_release',
      summary: 'Drops a shared reference.',
      signature: 'memory.shared_release(pointer)',
      example: 'memory.shared_release(copy);'
    },
    {
      label: 'shared_count',
      summary: 'Returns the current shared reference count.',
      signature: 'memory.shared_count(pointer)',
      example: 'let int count = memory.shared_count(value);'
    }
  ],
  list: [
    {
      label: 'list_new',
      summary: 'Creates a list with an initial capacity.',
      signature: 'list.list_new<T>(capacity)',
      example: 'var list.List<int> items = list.list_new<int>(16);'
    },
    {
      label: 'list_push',
      summary: 'Appends a value to a list.',
      signature: 'list.list_push<T>(&list, value)',
      example: 'list.list_push<int>(&items, 3);'
    },
    {
      label: 'list_get',
      summary: 'Reads a value from a list by index.',
      signature: 'list.list_get<T>(&list, index)',
      example: 'let int first = list.list_get<int>(&items, 0);'
    },
    {
      label: 'list_set',
      summary: 'Writes a list value by index.',
      signature: 'list.list_set<T>(&list, index, value)',
      example: 'list.list_set<int>(&items, 0, 5);'
    },
    {
      label: 'list_len',
      summary: 'Returns the number of list elements.',
      signature: 'list.list_len<T>(&list)',
      example: 'let int count = list.list_len<int>(&items);'
    }
  ],
  text: [
    {
      label: 'code_point_count',
      summary: 'Counts Unicode code points in a string.',
      signature: 'text.code_point_count(string)',
      example: 'let int count = text.code_point_count("nirqoba");'
    },
    {
      label: 'code_point_at',
      summary: 'Reads one Unicode code point by index.',
      signature: 'text.code_point_at(string, index)',
      example: 'let int first = text.code_point_at("nirqoba", 0);'
    }
  ],
  string: [
    {
      label: 'at',
      summary: 'Reads a string element from a list by index.',
      signature: 'string.at(&list, index)',
      example: 'let string first = string.at(&items, 0);'
    },
    {
      label: 'split',
      summary: 'Splits text on a separator.',
      signature: 'string.split(text, separator)',
      example: 'var list.List<string_owned> lines = string.split(text, "\\n");'
    }
  ],
  result: [
    {
      label: 'ok',
      summary: 'Builds a successful result.',
      signature: 'result.ok(value)',
      example: 'return result.ok(value);'
    },
    {
      label: 'err',
      summary: 'Builds an error result.',
      signature: 'result.err(error)',
      example: 'return result.err(ParseErr.Empty);'
    }
  ],
  channel: [
    {
      label: 'create',
      summary: 'Creates a channel with a capacity.',
      signature: 'channel.create<T>(capacity)',
      example: 'var ch = channel.create<int>(4);'
    },
    {
      label: 'send',
      summary: 'Sends a value into a channel.',
      signature: 'channel.send(channel, value)',
      example: 'bool sent = await channel.send(ch, 10);'
    },
    {
      label: 'receive',
      summary: 'Receives a value from a channel.',
      signature: 'channel.receive(channel, &value)',
      example: 'while (await channel.receive(ch, &item)) {\n    print(item);\n}'
    },
    {
      label: 'close',
      summary: 'Closes a channel.',
      signature: 'channel.close(channel)',
      example: 'channel.close(ch);'
    }
  ],
  task: [
    {
      label: 'release',
      summary: 'Releases a task handle.',
      signature: 'task.release(task)',
      example: 'task.release(job);'
    }
  ],
  math: [
    {
      label: 'sqrt',
      summary: 'Returns the square root.',
      signature: 'math.sqrt(value)',
      example: 'let double root = math.sqrt(16.0);'
    },
    {
      label: 'sin',
      summary: 'Returns the sine of an angle in radians.',
      signature: 'math.sin(value)',
      example: 'let double wave = math.sin(angle);'
    },
    {
      label: 'cos',
      summary: 'Returns the cosine of an angle in radians.',
      signature: 'math.cos(value)',
      example: 'let double wave = math.cos(angle);'
    },
    {
      label: 'abs',
      summary: 'Returns the absolute value.',
      signature: 'math.abs(value)',
      example: 'let double size = math.abs(offset);'
    },
    {
      label: 'fmod',
      summary: 'Returns the floating-point remainder.',
      signature: 'math.fmod(value, divisor)',
      example: 'let double rest = math.fmod(value, 2.0);'
    }
  ],
  fs: [
    {
      label: 'read_bytes',
      summary: 'Reads a file into a byte list.',
      signature: 'fs.read_bytes(path)',
      example: 'let result.Result<list.List<uint8>, int> data = fs.read_bytes("assets/sprite.bin");'
    },
    {
      label: 'write_bytes',
      summary: 'Writes a byte list to a file.',
      signature: 'fs.write_bytes(path, bytes)',
      example: 'fs.write_bytes("output.bin", data);'
    }
  ],
  file: [
    {
      label: 'exists',
      summary: 'Checks whether a file exists.',
      signature: 'file.exists(path)',
      example: 'if (file.exists("config.txt")) {\n    print("found");\n}'
    },
    {
      label: 'read_text',
      summary: 'Reads a file as borrowed text.',
      signature: 'file.read_text(path)',
      example: 'let string content = file.read_text("config.txt");'
    },
    {
      label: 'read_text_owned',
      summary: 'Reads a file as owned text.',
      signature: 'file.read_text_owned(path)',
      example: 'let string_owned content = file.read_text_owned("config.txt");'
    }
  ],
  env: [
    {
      label: 'args',
      summary: 'Returns the command-line arguments.',
      signature: 'env.args()',
      example: 'var list.List<string_owned> args = env.args();'
    },
    {
      label: 'var',
      summary: 'Reads an environment value.',
      signature: 'env.var(name)',
      example: 'let string value = env.var("PATH");'
    },
    {
      label: 'exit',
      summary: 'Ends the process with a status code.',
      signature: 'env.exit(code)',
      example: 'env.exit(1);'
    }
  ],
  time: [
    {
      label: 'now',
      summary: 'Returns the current time as an integer value.',
      signature: 'time.now()',
      example: 'let int now = time.now() as int;'
    }
  ],
  drop: [
    {
      label: 'in_place',
      summary: 'Runs the destructor of a value in place.',
      signature: 'drop.in_place<T>(&value)',
      example: 'drop.in_place<Cell>(heap);'
    }
  ],
  math3d: [
    {
      label: 'Vec3',
      summary: '`@repr(C)` 3D float vector with `x`, `y` and `z` fields.',
      signature: 'math3d.Vec3'
    },
    {
      label: 'Vec4',
      summary: '`@repr(C)` 4D float vector with `x`, `y`, `z` and `w` fields.',
      signature: 'math3d.Vec4'
    },
    {
      label: 'Mat4',
      summary: 'Column-major 4x4 float32 matrix (`data[col * 4 + row]`, 64 bytes).',
      signature: 'math3d.Mat4'
    },
    {
      label: 'vec3_new',
      summary: 'Builds a `Vec3` from x, y and z components.',
      signature: 'math3d.vec3_new(float x, float y, float z) -> Vec3',
      example: 'let math3d.Vec3 v = math3d.vec3_new(1.0 as float, 0.0 as float, 0.0 as float);'
    },
    {
      label: 'vec3_zero',
      summary: 'Returns the zero vector (0, 0, 0).',
      signature: 'math3d.vec3_zero() -> Vec3'
    },
    {
      label: 'vec3_add',
      summary: 'Adds two vectors component-wise.',
      signature: 'math3d.vec3_add(Vec3 a, Vec3 b) -> Vec3'
    },
    {
      label: 'vec3_sub',
      summary: 'Subtracts `b` from `a` component-wise.',
      signature: 'math3d.vec3_sub(Vec3 a, Vec3 b) -> Vec3'
    },
    {
      label: 'vec3_neg',
      summary: 'Negates a vector.',
      signature: 'math3d.vec3_neg(Vec3 v) -> Vec3'
    },
    {
      label: 'vec3_scale',
      summary: 'Multiplies a vector by a scalar.',
      signature: 'math3d.vec3_scale(Vec3 v, float s) -> Vec3'
    },
    {
      label: 'vec3_dot',
      summary: 'Dot product of two vectors.',
      signature: 'math3d.vec3_dot(Vec3 a, Vec3 b) -> float'
    },
    {
      label: 'vec3_cross',
      summary: 'Cross product of two vectors.',
      signature: 'math3d.vec3_cross(Vec3 a, Vec3 b) -> Vec3'
    },
    {
      label: 'vec3_length_sq',
      summary: 'Squared length of a vector.',
      signature: 'math3d.vec3_length_sq(Vec3 v) -> float'
    },
    {
      label: 'vec3_length',
      summary: 'Euclidean length of a vector.',
      signature: 'math3d.vec3_length(Vec3 v) -> float'
    },
    {
      label: 'vec3_normalize',
      summary: 'Returns a unit vector in the same direction.',
      signature: 'math3d.vec3_normalize(Vec3 v) -> Vec3'
    },
    {
      label: 'vec3_lerp',
      summary: 'Linearly interpolates between `a` and `b` by `t`.',
      signature: 'math3d.vec3_lerp(Vec3 a, Vec3 b, float t) -> Vec3'
    },
    {
      label: 'vec3_distance',
      summary: 'Distance between two points.',
      signature: 'math3d.vec3_distance(Vec3 a, Vec3 b) -> float'
    },
    {
      label: 'vec4_new',
      summary: 'Builds a `Vec4` from x, y, z and w components.',
      signature: 'math3d.vec4_new(float x, float y, float z, float w) -> Vec4'
    },
    {
      label: 'vec4_from_vec3',
      summary: 'Extends a `Vec3` with a `w` component.',
      signature: 'math3d.vec4_from_vec3(Vec3 v, float w) -> Vec4'
    },
    {
      label: 'vec4_dot',
      summary: 'Dot product of two `Vec4` values.',
      signature: 'math3d.vec4_dot(Vec4 a, Vec4 b) -> float'
    },
    {
      label: 'vec4_add',
      summary: 'Adds two `Vec4` values component-wise.',
      signature: 'math3d.vec4_add(Vec4 a, Vec4 b) -> Vec4'
    },
    {
      label: 'vec4_scale',
      summary: 'Multiplies a `Vec4` by a scalar.',
      signature: 'math3d.vec4_scale(Vec4 v, float s) -> Vec4'
    },
    {
      label: 'vec4_length',
      summary: 'Euclidean length of a `Vec4`.',
      signature: 'math3d.vec4_length(Vec4 v) -> float'
    },
    {
      label: 'vec4_normalize',
      summary: 'Returns a unit `Vec4`.',
      signature: 'math3d.vec4_normalize(Vec4 v) -> Vec4'
    },
    {
      label: 'mat4_zero',
      summary: 'Returns a zero-filled 4x4 matrix.',
      signature: 'math3d.mat4_zero() -> Mat4'
    },
    {
      label: 'mat4_identity',
      summary: 'Returns the 4x4 identity matrix.',
      signature: 'math3d.mat4_identity() -> Mat4'
    },
    {
      label: 'mat4_get',
      summary: 'Reads the element at column `col`, row `row`.',
      signature: 'math3d.mat4_get(Mat4 m, int col, int row) -> float'
    },
    {
      label: 'mat4_set',
      summary: 'Returns a copy with `value` stored at column `col`, row `row`.',
      signature: 'math3d.mat4_set(Mat4 m, int col, int row, float value) -> Mat4'
    },
    {
      label: 'mat4_transpose',
      summary: 'Returns the transpose of a matrix.',
      signature: 'math3d.mat4_transpose(Mat4 m) -> Mat4'
    },
    {
      label: 'mat4_mul',
      summary: 'Multiplies two matrices (`a * b`).',
      signature: 'math3d.mat4_mul(Mat4 a, Mat4 b) -> Mat4'
    },
    {
      label: 'mat4_mul_vec4',
      summary: 'Transforms a `Vec4` by a matrix.',
      signature: 'math3d.mat4_mul_vec4(Mat4 m, Vec4 v) -> Vec4'
    },
    {
      label: 'mat4_translate',
      summary: 'Returns a translation matrix for the vector `t`.',
      signature: 'math3d.mat4_translate(Vec3 t) -> Mat4'
    },
    {
      label: 'mat4_scale',
      summary: 'Returns a scale matrix for the components of `s`.',
      signature: 'math3d.mat4_scale(Vec3 s) -> Mat4'
    },
    {
      label: 'mat4_rotate_x',
      summary: 'Returns a rotation matrix around the X axis in radians.',
      signature: 'math3d.mat4_rotate_x(float radians) -> Mat4'
    },
    {
      label: 'mat4_rotate_y',
      summary: 'Returns a rotation matrix around the Y axis in radians.',
      signature: 'math3d.mat4_rotate_y(float radians) -> Mat4'
    },
    {
      label: 'mat4_rotate_z',
      summary: 'Returns a rotation matrix around the Z axis in radians.',
      signature: 'math3d.mat4_rotate_z(float radians) -> Mat4'
    },
    {
      label: 'mat4_rotate_axis',
      summary: 'Returns a rotation matrix around `axis` by `radians`.',
      signature: 'math3d.mat4_rotate_axis(Vec3 axis, float radians) -> Mat4'
    },
    {
      label: 'perspective_vk',
      summary: 'Right-handed Vulkan perspective projection (Y-down NDC, depth 0..1).',
      signature: 'math3d.perspective_vk(float fov_rad, float aspect, float near_z, float far_z) -> Mat4'
    },
    {
      label: 'look_at_vk',
      summary: 'Right-handed look-at view matrix compatible with `perspective_vk`.',
      signature: 'math3d.look_at_vk(Vec3 eye, Vec3 center, Vec3 up) -> Mat4'
    }
  ],
  text_map: [
    {
      label: 'text_map_put',
      summary: 'Inserts or replaces a value under a string key.',
      signature: 'text_map.text_map_put<V>(borrow mut ptr hashmap.HashMap<string, V> map, string key, V value) -> bool',
      example: 'text_map.text_map_put<int>(ages, "ada", 36);'
    },
    {
      label: 'text_map_get',
      summary: 'Looks up a value by string key.',
      signature: 'text_map.text_map_get<V>(borrow ptr hashmap.HashMap<string, V> map, string key) -> option.Option<V>'
    },
    {
      label: 'text_map_contains',
      summary: 'Checks whether a key exists without copying the value.',
      signature: 'text_map.text_map_contains<V>(borrow ptr hashmap.HashMap<string, V> map, string key) -> bool'
    },
    {
      label: 'text_map_get_or',
      summary: 'Returns the stored value or the supplied fallback when absent.',
      signature: 'text_map.text_map_get_or<V>(borrow ptr hashmap.HashMap<string, V> map, string key, V fallback) -> V',
      example: 'let int age = text_map.text_map_get_or<int>(ages, "ada", -1);'
    },
    {
      label: 'text_map_len',
      summary: 'Returns the number of entries in the map.',
      signature: 'text_map.text_map_len<V>(borrow ptr hashmap.HashMap<string, V> map) -> int'
    }
  ],
  random: [
    {
      label: 'Rng',
      summary: 'Local-state Xoshiro256** PRNG class seeded via SplitMix64; not cryptographically secure.',
      signature: 'random.Rng',
      notes: 'Static `from_seed`, `from_entropy`, `new`, `with_stream` construct a value; instance methods advance the generator.'
    },
    {
      label: 'splitmix64',
      summary: 'SplitMix64 bijective 64-bit mixer / hash step.',
      signature: 'random.splitmix64(uint64 x) -> uint64'
    },
    {
      label: 'fnv1a_64',
      summary: '64-bit FNV-1a hash of a UTF-8 string\'s raw bytes.',
      signature: 'random.fnv1a_64(string data) -> uint64'
    },
    {
      label: 'fnv1a_64_bytes',
      summary: '64-bit FNV-1a hash of an arbitrary byte buffer.',
      signature: 'random.fnv1a_64_bytes(borrow ptr list.List<uint8> data) -> uint64'
    },
    {
      label: 'shuffle',
      summary: 'Generic in-place Fisher-Yates shuffle over any `List<T>` using the supplied `Rng`.',
      signature: 'random.shuffle<T>(borrow mut ptr Rng rng, borrow mut ptr list.List<T> items) -> void'
    }
  ],
  Rng: [
    {
      label: 'from_seed',
      summary: 'Creates a deterministic Xoshiro256** PRNG expanded from `seed` via SplitMix64.',
      signature: 'random.Rng.from_seed(uint64 seed) -> Rng',
      example: 'let rng = random.Rng.from_seed(42 as uint64);'
    },
    {
      label: 'from_entropy',
      summary: 'Creates a PRNG seeded from OS wall-clock, monotonic QPC and CPU cycle entropy.',
      signature: 'random.Rng.from_entropy() -> Rng'
    },
    {
      label: 'new',
      summary: 'Backward-compatible constructor alias for `from_seed`.',
      signature: 'random.Rng.new(uint64 seed) -> Rng',
      example: 'let rng = random.Rng.new(42 as uint64);'
    },
    {
      label: 'with_stream',
      summary: 'Creates a deterministic PRNG on an independent sequence `stream`.',
      signature: 'random.Rng.with_stream(uint64 seed, uint64 stream) -> Rng'
    },
    {
      label: 'next_u64',
      summary: 'Advances the 256-bit Xoshiro256** state and returns a 64-bit unsigned word.',
      signature: 'random.Rng.next_u64() -> uint64'
    },
    {
      label: 'next_u32',
      summary: 'Returns the high 32 bits of the next output.',
      signature: 'random.Rng.next_u32() -> uint32'
    },
    {
      label: 'next_int',
      summary: 'Unbiased rejection-sampled signed 64-bit integer in the inclusive interval [min_val, max_val].',
      signature: 'random.Rng.next_int(int64 min_val, int64 max_val) -> int64'
    },
    {
      label: 'range',
      summary: 'Backward-compatible half-open integer draw in [min_val, max_val).',
      signature: 'random.Rng.range(int min_val, int max_val) -> int',
      example: 'let int v = self.rng.range(10, 20);'
    },
    {
      label: 'next_float',
      summary: 'Uniform float64 in [0.0, 1.0) using 53 random significand bits.',
      signature: 'random.Rng.next_float() -> double'
    },
    {
      label: 'next_double',
      summary: 'Backward-compatible alias for `next_float()`.',
      signature: 'random.Rng.next_double() -> double'
    },
    {
      label: 'next_float_range',
      summary: 'Uniform float64 in [min_val, max_val).',
      signature: 'random.Rng.next_float_range(double min_val, double max_val) -> double'
    },
    {
      label: 'next_bool',
      summary: 'Bernoulli trial returning `true` with probability `prob` in [0.0, 1.0].',
      signature: 'random.Rng.next_bool(double prob) -> bool'
    },
    {
      label: 'shuffle_ints',
      summary: 'In-place Fisher-Yates shuffle over a list of integers.',
      signature: 'random.Rng.shuffle_ints(borrow mut ptr list.List<int> items) -> void'
    }
  ],
  terminal: [
    {
      label: 'Terminal',
      summary: 'Console controller bound to stdin/stdout handles with raw-mode, ANSI/color output and key polling.',
      signature: 'terminal.Terminal',
      notes: 'Static `new` creates a value; instance methods toggle raw mode, write ANSI sequences and poll keys.'
    },
    {
      label: 'KeyEvent',
      summary: 'High-level keyboard event returned by `Terminal.poll_key()`.',
      signature: 'terminal.KeyEvent',
      notes: 'Static `empty` returns a no-event value; accessors report presence, key state, code, character and modifiers.'
    }
  ],
  Terminal: [
    {
      label: 'new',
      summary: 'Initializes a `Terminal` bound to the current process stdin/stdout handles and snapshots their console modes.',
      signature: 'terminal.Terminal.new() -> Terminal',
      example: 'var terminal.Terminal term = terminal.Terminal.new();'
    },
    {
      label: 'is_tty',
      summary: 'Returns true when both stdin and stdout are attached to a live console.',
      signature: 'terminal.Terminal.is_tty() -> bool'
    },
    {
      label: 'is_raw_mode',
      summary: 'Returns true when raw mode is currently active.',
      signature: 'terminal.Terminal.is_raw_mode() -> bool'
    },
    {
      label: 'enable_raw_mode',
      summary: 'Enables raw input mode and VT processing on stdout for ANSI/24-bit color.',
      signature: 'terminal.Terminal.enable_raw_mode() -> bool'
    },
    {
      label: 'disable_raw_mode',
      summary: 'Restores the original console input and output modes captured by `new()`.',
      signature: 'terminal.Terminal.disable_raw_mode() -> bool'
    },
    {
      label: 'flush',
      summary: 'Flushes buffered ANSI/text output to the terminal immediately.',
      signature: 'terminal.Terminal.flush() -> void'
    },
    {
      label: 'write_ansi',
      summary: 'Writes a raw string or ANSI escape sequence and flushes stdout.',
      signature: 'terminal.Terminal.write_ansi(string seq) -> void'
    },
    {
      label: 'clear_screen',
      summary: 'Clears the viewport and moves the cursor to row 1, column 1.',
      signature: 'terminal.Terminal.clear_screen() -> void'
    },
    {
      label: 'move_cursor',
      summary: 'Moves the terminal cursor to 1-based `(row, col)`.',
      signature: 'terminal.Terminal.move_cursor(int32 row, int32 col) -> void'
    },
    {
      label: 'set_fg_rgb',
      summary: 'Sets 24-bit TrueColor foreground RGB `(r, g, b)`.',
      signature: 'terminal.Terminal.set_fg_rgb(int32 r, int32 g, int32 b) -> void'
    },
    {
      label: 'set_bg_rgb',
      summary: 'Sets 24-bit TrueColor background RGB `(r, g, b)`.',
      signature: 'terminal.Terminal.set_bg_rgb(int32 r, int32 g, int32 b) -> void'
    },
    {
      label: 'reset_style',
      summary: 'Resets all ANSI text attributes and colors to terminal defaults.',
      signature: 'terminal.Terminal.reset_style() -> void'
    },
    {
      label: 'hide_cursor',
      summary: 'Hides the terminal cursor.',
      signature: 'terminal.Terminal.hide_cursor() -> void'
    },
    {
      label: 'show_cursor',
      summary: 'Restores cursor visibility.',
      signature: 'terminal.Terminal.show_cursor() -> void'
    },
    {
      label: 'poll_key',
      summary: 'Non-blocking keyboard poll returning the next `KEY_EVENT` or an empty `KeyEvent`.',
      signature: 'terminal.Terminal.poll_key() -> KeyEvent',
      example: 'let terminal.KeyEvent ev = term.poll_key();'
    }
  ],
  KeyEvent: [
    {
      label: 'empty',
      summary: 'Returns an empty event where `is_present()` is false.',
      signature: 'terminal.KeyEvent.empty() -> KeyEvent'
    },
    {
      label: 'is_present',
      summary: 'Returns true when the event carries a real key press.',
      signature: 'terminal.KeyEvent.is_present() -> bool'
    },
    {
      label: 'is_key_down',
      summary: 'Returns true when the key transition is a key-down.',
      signature: 'terminal.KeyEvent.is_key_down() -> bool'
    },
    {
      label: 'key_code',
      summary: 'Returns the Win32 virtual-key code.',
      signature: 'terminal.KeyEvent.key_code() -> uint16'
    },
    {
      label: 'character',
      summary: 'Returns the ASCII/Unicode character for the key.',
      signature: 'terminal.KeyEvent.character() -> char'
    },
    {
      label: 'modifiers',
      summary: 'Returns the Win32 control-key state bitmask.',
      signature: 'terminal.KeyEvent.modifiers() -> uint32'
    }
  ]
};

function normalize(entry) {
  if (Array.isArray(entry)) {
    return { label: entry[0], summary: entry[1] };
  }
  return { ...entry };
}

function enrich(entry) {
  return { ...entry, ...(EXTRA[entry.label] || {}) };
}

const MODULE_LABELS = new Set(MODULE_ENTRIES.map((entry) => normalize(entry).label));
const BASE_DOCS = new Map();

function register(kind, entries, detail) {
  for (const raw of entries) {
    const entry = enrich(normalize(raw));
    if (!BASE_DOCS.has(entry.label)) {
      BASE_DOCS.set(entry.label, { ...entry, kind, detail });
    }
  }
}

register('keyword', KEYWORD_ENTRIES, 'keyword');
register('type', TYPE_ENTRIES, 'type');
register('builtin', BUILTIN_ENTRIES, 'built-in function');
register('builtin', MODULE_ENTRIES, 'standard module');

function toEntry(doc, category) {
  return {
    label: doc.label,
    kind: doc.kind,
    detail: doc.detail,
    documentation: doc.summary,
    signature: doc.signature,
    example: doc.example,
    notes: doc.notes,
    category
  };
}

function completionEntries() {
  const seen = new Set();
  const entries = [];

  for (const raw of [...KEYWORD_ENTRIES, ...TYPE_ENTRIES, ...BUILTIN_ENTRIES, ...MODULE_ENTRIES]) {
    const doc = enrich(normalize(raw));
    if (seen.has(doc.label)) {
      continue;
    }
    seen.add(doc.label);
    const base = BASE_DOCS.get(doc.label);
    const category = base.kind === 'builtin' && MODULE_LABELS.has(base.label) ? 'module' : undefined;
    entries.push(toEntry(base, category));
  }

  return entries;
}

function entriesByKind(kind) {
  return Array.from(BASE_DOCS.values())
    .filter((doc) => doc.kind === kind)
    .map((doc) => toEntry(doc, doc.kind === 'builtin' && MODULE_LABELS.has(doc.label) ? 'module' : undefined));
}

function moduleEntries() {
  return MODULE_ENTRIES.map((raw) => {
    const doc = enrich(normalize(raw));
    return toEntry({ ...doc, kind: 'builtin', detail: 'standard module' }, 'module');
  });
}

function findDocumentation(word) {
  return BASE_DOCS.get(word);
}

function findMemberDocumentation(receiver, member) {
  const api = MEMBER_APIS[receiver];
  if (!api) {
    return undefined;
  }
  const doc = api.find((entry) => entry.label === member);
  if (!doc) {
    return undefined;
  }
  return {
    ...doc,
    label: `${receiver}.${member}`,
    kind: 'builtin',
    detail: `${receiver} API`,
    summary: doc.summary
  };
}

function memberEntries(receiver) {
  const api = MEMBER_APIS[receiver];
  if (!api) {
    return [];
  }
  return api.map((doc) => ({
    label: doc.label,
    kind: 'builtin',
    detail: `${receiver} API`,
    documentation: doc.signature ? `${doc.summary} \`${doc.signature}\`` : doc.summary,
    signature: doc.signature,
    example: doc.example,
    notes: doc.notes,
    category: 'member'
  }));
}

module.exports = {
  KEYWORDS,
  completionEntries,
  entriesByKind,
  moduleEntries,
  findDocumentation,
  findMemberDocumentation,
  memberEntries,
  MEMBER_APIS
};
