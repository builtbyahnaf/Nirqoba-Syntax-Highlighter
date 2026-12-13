'use strict';

const KEYWORDS = new Set([
  'module', 'import', 'function', 'fn', 'let', 'var', 'const', 'register',
  'return', 'if', 'else', 'while', 'do', 'for', 'in', 'break', 'continue',
  'switch', 'case', 'default', 'match', 'struct', 'class', 'enum', 'interface',
  'trait', 'type', 'impl', 'where', 'public', 'private', 'protected', 'static',
  'extern', 'async', 'await', 'task_scope', 'launch', 'launch_io',
  'with_timeout', 'attempt', 'fetch_error', 'error_type', 'fallback', 'resolve',
  'OR', 'defer', 'goto', 'as', 'self', 'true', 'false', 'borrow', 'mut',
  'owned', 'shared', 'managed', 'manual', 'ptr'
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
  ['Semaphore', 'Counting semaphore type.']
];

const BUILTIN_ENTRIES = [
  ['print', 'Built-in output function for scalars, booleans, characters and strings.'],
  ['sizeof', 'Compile-time byte size operator: `sizeof(T)`.']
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
