'use strict';

const { tokenize, parseDocument } = require('../src/parser');
const { buildSymbolIndex } = require('../src/symbolIndex');
const {
  analyze,
  diagnoseStructural,
  diagnoseSymbols
} = require('../src/diagnostics');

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

function runCase(name, text, iterations) {
  const index = buildSymbolIndex(text, { documentId: `${name}.nrqba` });
  const tokenizeMs = measure(iterations, () => tokenize(text));
  const parseMs = measure(iterations, () => parseDocument(text));
  const indexMs = measure(iterations, () => buildSymbolIndex(text, { documentId: `${name}.nrqba` }));
  const structuralMs = measure(iterations, () => diagnoseStructural(index));
  const symbolMs = measure(iterations, () => diagnoseSymbols(index));
  const fullMs = measure(iterations, () => analyze(text, { documentId: `${name}.nrqba` }));
  const diagnostics = analyze(text, { documentId: `${name}.nrqba` });

  return {
    name,
    lines: text.split('\n').length,
    bytes: text.length,
    tokens: index.tokens.length,
    records: index.records.length,
    diagnostics: diagnostics.length,
    tokenizeMs,
    parseMs,
    indexMs,
    structuralMs,
    symbolMs,
    fullMs
  };
}

const cases = [
  ['small', buildSource(10), 50],
  ['medium', buildSource(200), 20],
  ['large', buildSource(1000), 8],
  ['deep', buildDeepSource(600), 30],
  ['malformed', buildMalformedSource(120), 20],
  ['declarations', buildDeclarationHeavySource(200), 20]
];

const results = cases.map(([name, text, iterations]) => runCase(name, text, iterations));

function printTable(rows) {
  const columns = ['case', 'lines', 'bytes', 'tokens', 'records', 'diags', 'tokenize', 'parse', 'index', 'struct', 'symbol', 'full'];
  const values = rows.map((row) => [
    row.name,
    row.lines,
    row.bytes,
    row.tokens,
    row.records,
    row.diagnostics,
    row.tokenizeMs.toFixed(2),
    row.parseMs.toFixed(2),
    row.indexMs.toFixed(2),
    row.structuralMs.toFixed(2),
    row.symbolMs.toFixed(2),
    row.fullMs.toFixed(2)
  ]);
  const widths = columns.map((heading, index) =>
    Math.max(heading.length, ...values.map((row) => String(row[index]).length))
  );
  const line = (row) => row.map((cell, index) => String(cell).padEnd(widths[index])).join('  ');
  console.log(line(columns));
  console.log(line(widths.map((width) => '-'.repeat(width))));
  for (const row of values) {
    console.log(line(row));
  }
}

console.log('Local diagnostic benchmark (milliseconds unless noted)');
console.log('Timings are averages after two warm-up runs. Parse includes tokenization; index includes parsing.');
console.log('');
printTable(results);
console.log('');
for (const row of results) {
  console.log(`${row.name}: ${row.lines} lines, ${row.bytes} bytes, ${row.tokens} tokens, ${row.records} records, ${row.diagnostics} diagnostics`);
}
