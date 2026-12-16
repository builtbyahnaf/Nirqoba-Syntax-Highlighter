'use strict';

const { tokenize, parseDocument } = require('../src/parser');
const {
  buildSymbolIndex,
  getDefinition,
  getReferences,
  getRenameRanges
} = require('../src/symbolIndex');
const {
  analyze,
  diagnoseStructural,
  diagnoseSymbols
} = require('../src/diagnostics');
const {
  getCompletionContext,
  completionEntriesForContext,
  findDocumentationForLine
} = require('../src/languageService');

const ROUNDS = Number(process.env.NIRQOBA_BENCH_ROUNDS || 5);

function buildSource(units, options = {}) {
  const parts = ['module bench;', ''];
  const calls = options.calls !== false;

  for (let index = 0; index < units; index += 1) {
    parts.push(`struct Item${index}<T> {`);
    parts.push(`    public int field_${index};`);
    parts.push('    public list.List<string_owned> values_' + index + ';');
    parts.push('}');
    parts.push('');
    parts.push(`int function compute_${index}(int value) {`);
    parts.push('    var int total = 0;');
    parts.push('    // braces in comments { [ ( do not count');
    parts.push('    let string label = "item ' + index + ' { [ (";');
    parts.push('    if (value > 0) {');
    parts.push('        for (var i = 0; i < value; i += 1) {');
    parts.push('            total += i;');
    parts.push('        }');
    parts.push('    }');
    if (calls && index > 0) {
      parts.push('    total += compute_0(value);');
    }
    parts.push('    return total;');
    parts.push('}');
    parts.push('');
  }

  return parts.join('\n');
}

function buildDeepSource(depth) {
  return [
    'module bench;',
    'int function deep() {',
    `    return ${'('.repeat(depth)}0${')'.repeat(depth)};`,
    '}'
  ].join('\n');
}

function buildMalformedSource(units) {
  const parts = ['module bench;'];
  for (let index = 0; index < units; index += 1) {
    if (index % 3 === 0) {
      parts.push('struct Broken' + index + ' {');
      parts.push('    public int value;');
    } else if (index % 3 === 1) {
      parts.push('int function broken_' + index + '() {');
      parts.push('    let string text = "unterminated;');
    } else {
      parts.push('impl Missing' + index + ' {');
    }
  }
  return parts.join('\n');
}

function buildDeclarationHeavySource(units) {
  const parts = ['module bench;', ''];
  for (let index = 0; index < units; index += 1) {
    parts.push(`type Handle${index} = ptr void;`);
    parts.push(`interface Sized${index} { int function size(); }`);
    parts.push(`struct Point${index} { public int x; }`);
    parts.push(`impl Sized${index} for Point${index} { int function size() { return 0; } }`);
    parts.push(`int function use_${index}(Point${index} p) { return p.x; }`);
  }
  return parts.join('\n');
}

function measure(iterations, operation) {
  for (let index = 0; index < 2; index += 1) {
    operation();
  }
  const started = process.hrtime.bigint();
  for (let index = 0; index < iterations; index += 1) {
    operation();
  }
  return Number(process.hrtime.bigint() - started) / 1e6 / iterations;
}

function median(values) {
  const sorted = values.slice().sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

function targetOffset(text, index) {
  const call = text.indexOf('compute_0(');
  if (call !== -1) {
    return call + 1;
  }
  const record = index.records.find(
    (candidate) =>
      !candidate.ambiguous &&
      candidate.kind !== 'module' &&
      candidate.kind !== 'impl' &&
      candidate.kind !== 'field' &&
      candidate.kind !== 'variant'
  );
  return record ? record.selection.startOffset : 0;
}

function measureCase(name, text, iterations) {
  const index = buildSymbolIndex(text, { documentId: `${name}.nrqba` });
  const offset = targetOffset(text, index);
  const completionLine = '    let ';
  const completionContext = getCompletionContext(text, completionLine, completionLine.length, 0);
  const hoverLine = 'memory.allocate<Cell>(4);';

  const stages = {
    tokenize: () => tokenize(text),
    parse: () => parseDocument(text),
    index: () => buildSymbolIndex(text, { documentId: `${name}.nrqba` }),
    definition: () => getDefinition(index, offset),
    references: () => getReferences(index, offset, true),
    rename: () => {
      try {
        return getRenameRanges(index, offset, 'renamed_symbol');
      } catch (error) {
        return error.message;
      }
    },
    structural: () => diagnoseStructural(index),
    symbol: () => diagnoseSymbols(index),
    full: () => analyze(text, { documentId: `${name}.nrqba` }),
    context: () => getCompletionContext(text, completionLine, completionLine.length, 0),
    completion: () => completionEntriesForContext(completionContext, text),
    hover: () => findDocumentationForLine(hoverLine, 10)
  };

  const samples = {};
  for (const stage of Object.keys(stages)) {
    samples[stage] = [];
  }

  for (let round = 0; round < ROUNDS; round += 1) {
    for (const [stage, operation] of Object.entries(stages)) {
      samples[stage].push(measure(iterations, operation));
    }
  }

  const diagnostics = analyze(text, { documentId: `${name}.nrqba` });
  const result = {
    name,
    lines: text.split('\n').length,
    bytes: text.length,
    tokens: index.tokens.length,
    records: index.records.length,
    diagnostics: diagnostics.length
  };
  for (const [stage, values] of Object.entries(samples)) {
    result[stage] = median(values);
  }
  return result;
}

const cases = [
  ['small', buildSource(10), 20],
  ['medium', buildSource(200), 10],
  ['large', buildSource(1000), 5],
  ['deep', buildDeepSource(600), 20],
  ['malformed', buildMalformedSource(120), 10],
  ['declarations', buildDeclarationHeavySource(200), 10]
];

const results = cases.map(([name, text, iterations]) => measureCase(name, text, iterations));

const columns = [
  'case',
  'lines',
  'bytes',
  'tokens',
  'records',
  'diags',
  'tokenize',
  'parse',
  'index',
  'definition',
  'references',
  'rename',
  'struct',
  'symbol',
  'full',
  'context',
  'completion',
  'hover'
];

const values = results.map((row) => [
  row.name,
  row.lines,
  row.bytes,
  row.tokens,
  row.records,
  row.diagnostics,
  row.tokenize.toFixed(2),
  row.parse.toFixed(2),
  row.index.toFixed(2),
  row.definition.toFixed(3),
  row.references.toFixed(3),
  row.rename.toFixed(3),
  row.structural.toFixed(2),
  row.symbol.toFixed(2),
  row.full.toFixed(2),
  row.context.toFixed(3),
  row.completion.toFixed(2),
  row.hover.toFixed(3)
]);

const widths = columns.map((heading, index) =>
  Math.max(heading.length, ...values.map((row) => String(row[index]).length))
);
const line = (row) => row.map((cell, index) => String(cell).padEnd(widths[index])).join('  ');

console.log(`Nirqoba performance benchmark (median of ${ROUNDS} rounds, milliseconds)`);
console.log('Each round is an average after two warm-up runs. Parse includes tokenization; index includes parsing.');
console.log('Definition, references and rename use one prebuilt index. Full diagnostics builds one index.');
console.log('Context is completion-context detection only; completion also builds the completion list.');
console.log('Hover is a bundled documentation lookup on a fixed line.');
console.log('');
console.log(line(columns));
console.log(line(widths.map((width) => '-'.repeat(width))));
for (const row of values) {
  console.log(line(row));
}
console.log('');
for (const row of results) {
  console.log(`${row.name}: ${row.lines} lines, ${row.bytes} bytes, ${row.tokens} tokens, ${row.records} records, ${row.diagnostics} diagnostics`);
}
