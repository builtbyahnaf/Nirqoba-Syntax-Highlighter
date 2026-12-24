'use strict';

const { tokenize, parseDocument } = require('../src/parser');
const { buildSymbolIndex } = require('../src/symbolIndex');
const {
  analyze,
  diagnoseIndex,
  diagnoseStructural,
  diagnoseSymbols,
  diagnoseDuplicates,
  diagnoseImpls,
  diagnoseTypeAliases,
  diagnoseDeclarationRules,
  diagnoseSelf
} = require('../src/diagnostics');
const {
  getDocumentAnalysis,
  getDocumentDiagnostics
} = require('../src/documentState');
const { buildQuickFixes } = require('../src/quickFixes');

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

function buildNewRulesSource(units) {
  const parts = ['module bench_new;', ''];
  for (let index = 0; index < units; index += 1) {
    parts.push(`trait Trait${index} { int function draw(); }`);
    parts.push(`public private int function vis_${index}() { return 1; }`);
    parts.push(`public public int function dup_vis_${index}() { return 1; }`);
    parts.push(`struct Box${index}<T, T> { public T value; }`);
    parts.push(`int function params_${index}(int value, int value) { return value; }`);
    parts.push(`interface Shape${index} { void function draw() { } }`);
    parts.push(`struct Holder${index} { int function size(); }`);
    parts.push(`enum E${index} { public A, B }`);
    parts.push(`int function reg_${index}() { register int x = 1; return x; }`);
    parts.push(`void function mut_${index}() { mut ptr int p = nullptr; }`);
    parts.push(`void function borrow_${index}(borrow Game g) { }`);
    parts.push(`owned shared ptr int owner_${index} = nullptr;`);
    parts.push('');
  }
  parts.push('import list;');
  parts.push('module bench_new_duplicate;');
  parts.push('string function main(int argc) { return ""; }');
  return parts.join('\n');
}

function buildAdversarialGenericsSource(units) {
  const parts = ['module bench_adv_generics;', ''];
  for (let index = 0; index < units; index += 1) {
    parts.push(`struct Holder${index} {`);
    parts.push('    public list.List<fn(int) -> int> callbacks;');
    parts.push('    public fn(string, int) -> bool predicate;');
    parts.push('}');
    parts.push(
      `int function apply_${index}<const F: fn(int, int) -> int>(int a, int b) { return F(a, b); }`
    );
    parts.push(
      `void function use_${index}(fn(int) -> int cb) { let int value = cb(${index}); }`
    );
    parts.push('');
  }
  return parts.join('\n');
}

function buildAdversarialVisibilitySource(units) {
  const parts = ['module bench_adv_visibility;', ''];
  for (let index = 0; index < units; index += 1) {
    parts.push(`class Node${index} {`);
    parts.push('    private int count;');
    parts.push('    protected int flags;');
    parts.push('    public int field;');
    parts.push('    public int function next() {');
    parts.push('        let int a = self.register;');
    parts.push('        let int b = self.mut;');
    parts.push('        let int c = self.borrow;');
    parts.push('        let int d = self.owned;');
    parts.push('        return self.count + self.flags + self.field + a + b + c + d;');
    parts.push('    }');
    parts.push('}');
    parts.push(`struct Record${index} {`);
    parts.push('    public int value;');
    parts.push('    private int hidden;');
    parts.push('}');
    parts.push('');
  }
  return parts.join('\n');
}

function buildAdversarialMalformedSource(units) {
  const parts = ['module bench_adv_malformed;'];
  for (let index = 0; index < units; index += 1) {
    parts.push(`struct Broken${index} {`);
    parts.push('    public int value;');
    parts.push('    let string text = "unterminated;');
    parts.push(`int function broken_${index}(int a, , int b) { return ([)]; }`);
    parts.push(`owned borrow;`);
    parts.push(`public impl<T Drop for List<T> {`);
    parts.push(`trait Trait${index} { int function draw(); }`);
  }
  parts.push('/* unterminated block comment');
  return parts.join('\n');
}

function buildAdversarialQuickFixSource(units) {
  const parts = ['module bench_adv_quickfix;', ''];
  for (let index = 0; index < units; index += 1) {
    parts.push(`public public int function dup_${index}() { return 1; }`);
    parts.push(`private public int function conflict_${index}() { return 1; }`);
    parts.push(`trait Trait${index} { int function draw(); }`);
    parts.push(`int function params_${index}(int value, , int other) { return value; }`);
    parts.push(`int function missing_${index} { return 0; }`);
    parts.push(`int function reg_${index}() { var register int x = 0; return x; }`);
    parts.push(`owned shared ptr int p_${index} = nullptr;`);
    parts.push(`void function nested_${index}() { public let int local = 0; }`);
    parts.push('');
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
  const quickFixDiagnostics = diagnoseIndex(index);
  const quickFixMs = measure(iterations, () => buildQuickFixes(index, quickFixDiagnostics));
  const quickFixes = buildQuickFixes(index, quickFixDiagnostics).length;

  const categories = {
    duplicatesMs: measure(iterations, () => diagnoseDuplicates(index)),
    implsMs: measure(iterations, () => diagnoseImpls(index)),
    aliasesMs: measure(iterations, () => diagnoseTypeAliases(index)),
    declarationRulesMs: measure(iterations, () => diagnoseDeclarationRules(index)),
    selfMs: measure(iterations, () => diagnoseSelf(index))
  };

  const options = {
    defaultMs: measure(iterations, () => diagnoseIndex(index)),
    noInformationMs: measure(iterations, () => diagnoseIndex(index, { showInformation: false })),
    structuralOffMs: measure(iterations, () => diagnoseIndex(index, { structural: false })),
    declarationOffMs: measure(iterations, () => diagnoseIndex(index, { declaration: false })),
    referenceOffMs: measure(iterations, () => diagnoseIndex(index, { reference: false })),
    disabledMs: measure(iterations, () => diagnoseIndex(index, { enabled: false }))
  };

  return {
    name,
    lines: text.split('\n').length,
    bytes: text.length,
    tokens: index.tokens.length,
    records: index.records.length,
    diagnostics: diagnostics.length,
    quickFixes,
    tokenizeMs,
    parseMs,
    indexMs,
    structuralMs,
    symbolMs,
    fullMs,
    quickFixMs,
    categories,
    options
  };
}

const OPTION_MASKS = [];
for (let mask = 0; mask < 32; mask += 1) {
  const options = {
    enabled: Boolean(mask & 1),
    structural: Boolean(mask & 2),
    declaration: Boolean(mask & 4),
    reference: Boolean(mask & 8),
    showInformation: Boolean(mask & 16)
  };
  if (mask !== 31) {
    OPTION_MASKS.push(options);
  }
}

function makeDocument(name, text) {
  return {
    languageId: 'nirqoba',
    version: 1,
    uri: { scheme: 'file', fsPath: `file:///bench-config-${name}.nrqba` },
    getText: () => text
  };
}

function measureConfigRefresh(name, text, rounds) {
  const runSweep = () => {
    const document = makeDocument(name, text);
    const state = getDocumentAnalysis(document);
    const index = state.index;
    getDocumentDiagnostics(document);
    const started = process.hrtime.bigint();
    for (const options of OPTION_MASKS) {
      getDocumentDiagnostics(document, options);
    }
    const elapsed = Number(process.hrtime.bigint() - started) / 1e6;
    if (getDocumentAnalysis(document) !== state || state.index !== index) {
      throw new Error(`config refresh rebuilt the index for ${name}`);
    }
    return elapsed / OPTION_MASKS.length;
  };

  runSweep();
  const samples = [];
  for (let round = 0; round < rounds; round += 1) {
    samples.push(runSweep());
  }
  samples.sort((left, right) => left - right);
  return samples[Math.floor(samples.length / 2)];
}

const cases = [
  ['small', buildSource(10), 50, 6],
  ['medium', buildSource(200), 20, 4],
  ['large', buildSource(1000), 8, 2],
  ['deep', buildDeepSource(600), 30, 4],
  ['malformed', buildMalformedSource(120), 20, 4],
  ['declarations', buildDeclarationHeavySource(200), 20, 4],
  ['new-rules', buildNewRulesSource(60), 10, 4]
];

const results = cases.map(([name, text, iterations]) => runCase(name, text, iterations));

const adversarialCases = [
  ['adv-generics', buildAdversarialGenericsSource(120), 10, 2],
  ['adv-visibility', buildAdversarialVisibilitySource(250), 10, 2],
  ['adv-malformed', buildAdversarialMalformedSource(160), 10, 2],
  ['adv-quickfix', buildAdversarialQuickFixSource(80), 10, 2]
];
const adversarialResults = adversarialCases.map(([name, text, iterations]) =>
  runCase(name, text, iterations)
);
const allResults = [...results, ...adversarialResults];

function printTable(columns, rows) {
  const values = rows.map((row) => row.map((cell) => String(cell)));
  const widths = columns.map((heading, index) =>
    Math.max(heading.length, ...values.map((row) => row[index].length))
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
console.log('The first table keeps the v0.7.0 columns for direct baseline comparison.');
console.log('');
printTable(
  ['case', 'lines', 'bytes', 'tokens', 'records', 'diags', 'tokenize', 'parse', 'index', 'struct', 'symbol', 'full'],
  results.map((row) => [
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
  ])
);

console.log('');
console.log('Diagnostic category breakdown on a prebuilt index (ms)');
printTable(
  ['case', 'diags', 'dups', 'impls', 'aliases', 'decl_rules', 'self', 'struct', 'symbols'],
  results.map((row) => [
    row.name,
    row.diagnostics,
    row.categories.duplicatesMs.toFixed(3),
    row.categories.implsMs.toFixed(3),
    row.categories.aliasesMs.toFixed(3),
    row.categories.declarationRulesMs.toFixed(3),
    row.categories.selfMs.toFixed(3),
    row.structuralMs.toFixed(2),
    row.symbolMs.toFixed(2)
  ])
);

console.log('');
console.log('diagnoseIndex with diagnostic options on a prebuilt index (ms)');
printTable(
  ['case', 'default', 'no_info', 'no_struct', 'no_decl', 'no_ref', 'disabled'],
  results.map((row) => [
    row.name,
    row.options.defaultMs.toFixed(3),
    row.options.noInformationMs.toFixed(3),
    row.options.structuralOffMs.toFixed(3),
    row.options.declarationOffMs.toFixed(3),
    row.options.referenceOffMs.toFixed(3),
    row.options.disabledMs.toFixed(4)
  ])
);

console.log('');
console.log('Adversarial cases (same columns as the first table; milliseconds)');
printTable(
  ['case', 'lines', 'bytes', 'tokens', 'records', 'diags', 'tokenize', 'parse', 'index', 'struct', 'symbol', 'full'],
  adversarialResults.map((row) => [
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
  ])
);

console.log('');
console.log('Quick-fix construction on a prebuilt index (ms)');
printTable(
  ['case', 'diags', 'fixes', 'quick_fix_ms'],
  allResults.map((row) => [
    row.name,
    row.diagnostics,
    row.quickFixes,
    row.quickFixMs.toFixed(3)
  ])
);

console.log('');
console.log('Config-change refresh on an open document (per option change, index reused, uncached option set)');
const refreshRows = cases
  .filter(([name]) => name !== 'small' && name !== 'deep')
  .map(([name, text, , rounds]) => {
    const refreshMs = measureConfigRefresh(name, text, rounds);
    const document = makeDocument(name, text);
    const coldStart = process.hrtime.bigint();
    getDocumentDiagnostics(document);
    const coldMs = Number(process.hrtime.bigint() - coldStart) / 1e6;
    const state = getDocumentAnalysis(document);
    getDocumentDiagnostics(document);
    if (getDocumentAnalysis(document) !== state) {
      throw new Error(`default diagnostics rebuilt state for ${name}`);
    }
    return [name, OPTION_MASKS.length, refreshMs.toFixed(3), coldMs.toFixed(2)];
  });
printTable(['case', 'option_sets', 'refresh_ms', 'cold_open_ms'], refreshRows);

console.log('');
for (const row of results) {
  console.log(`${row.name}: ${row.lines} lines, ${row.bytes} bytes, ${row.tokens} tokens, ${row.records} records, ${row.diagnostics} diagnostics`);
}
