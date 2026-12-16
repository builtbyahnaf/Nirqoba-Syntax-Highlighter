'use strict';

const { buildSymbolIndex, getDefinition } = require('../src/symbolIndex');
const { analyze } = require('../src/diagnostics');
const {
  getCompletionContext,
  completionEntriesForContext
} = require('../src/languageService');

let documentState;
try {
  documentState = require('../src/documentState');
} catch (error) {
  documentState = undefined;
}

const ROUNDS = Number(process.env.NIRQOBA_CACHE_ROUNDS || 3);

function buildSource(units) {
  const parts = ['module cache_bench;', ''];
  for (let index = 0; index < units; index += 1) {
    parts.push(`struct Item${index}<T> {`);
    parts.push(`    public int field_${index};`);
    parts.push('}');
    parts.push(`int function compute_${index}(int value) {`);
    parts.push('    var int total = value;');
    if (index > 0) {
      parts.push('    total += compute_0(value);');
    }
    parts.push('    return total;');
    parts.push('}');
    parts.push('');
  }
  return parts.join('\n');
}

function measure(iterations, operation) {
  for (let round = 0; round < 2; round += 1) {
    operation();
  }
  const started = process.hrtime.bigint();
  for (let round = 0; round < iterations; round += 1) {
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

function makeDocument(text) {
  return {
    languageId: 'nirqoba',
    version: 1,
    uri: { scheme: 'file', fsPath: 'file:///cache-bench.nrqba' },
    getText: () => text
  };
}

function measureCase(name, text, navigationIterations, sequenceIterations) {
  const offset = text.indexOf('compute_0(value)') + 1;
  const completionLine = '    let ';
  const completionContext = getCompletionContext(text, completionLine, completionLine.length, 0);
  const prebuilt = buildSymbolIndex(text, { documentId: 'file:///cache-bench.nrqba' });

  const stages = {
    diagnostics: () => analyze(text, { documentId: 'file:///cache-bench.nrqba' }),
    uncachedNavigation: () => {
      for (let count = 0; count < 5; count += 1) {
        getDefinition(
          buildSymbolIndex(text, { documentId: 'file:///cache-bench.nrqba' }),
          offset
        );
      }
    },
    textCompletion: () => completionEntriesForContext(completionContext, text),
    uncachedSequence: () => {
      analyze(text, { documentId: 'file:///cache-bench.nrqba' });
      for (let count = 0; count < 5; count += 1) {
        getDefinition(
          buildSymbolIndex(text, { documentId: 'file:///cache-bench.nrqba' }),
          offset
        );
      }
      completionEntriesForContext(completionContext, text);
    },
    indexedNavigation: () => {
      for (let count = 0; count < 5; count += 1) {
        getDefinition(prebuilt, offset);
      }
    },
    indexedCompletion: () => completionEntriesForContext(completionContext, '', prebuilt)
  };

  if (documentState) {
    stages.cachedSequence = () => {
      const document = makeDocument(text);
      documentState.getDocumentDiagnostics(document);
      for (let count = 0; count < 5; count += 1) {
        getDefinition(documentState.getDocumentAnalysis(document).index, offset);
      }
      completionEntriesForContext(
        completionContext,
        '',
        documentState.getDocumentAnalysis(document).index
      );
    };
    const steadyDocument = makeDocument(text);
    const steadyIndex = documentState.getDocumentAnalysis(steadyDocument).index;
    stages.cachedSteady = () => {
      for (let count = 0; count < 5; count += 1) {
        getDefinition(documentState.getDocumentAnalysis(steadyDocument).index, offset);
      }
      completionEntriesForContext(completionContext, '', steadyIndex);
    };
  }

  const iterations = {
    uncachedSequence: sequenceIterations,
    cachedSequence: sequenceIterations,
    cachedSteady: 200
  };
  const samples = {};
  for (const stage of Object.keys(stages)) {
    samples[stage] = [];
  }

  for (let round = 0; round < ROUNDS; round += 1) {
    for (const [stage, operation] of Object.entries(stages)) {
      const count = iterations[stage] || navigationIterations;
      samples[stage].push(measure(count, operation));
    }
  }

  const result = {
    name,
    lines: text.split('\n').length,
    offsetFound: getDefinition(prebuilt, offset) !== undefined
  };
  for (const [stage, values] of Object.entries(samples)) {
    result[stage] = median(values);
  }
  return result;
}

const cases = [
  ['medium', buildSource(200), 5, 3],
  ['large', buildSource(1000), 2, 2]
];

const results = cases.map(([name, text, navigationIterations, sequenceIterations]) =>
  measureCase(name, text, navigationIterations, sequenceIterations)
);

console.log(`Nirqoba provider sequence and cache benchmark (median of ${ROUNDS} rounds, milliseconds)`);
console.log('Uncached sequence: one diagnostics pass, five definition calls that each rebuild the index, and text-based completion.');
console.log('Cached sequence: one diagnostics pass on a fresh document, five cached definition calls and indexed completion.');
console.log('Cached steady: five cached definition calls and indexed completion on an already cached document.');
console.log('');

for (const row of results) {
  console.log(`${row.name}: ${row.lines} lines`);
  console.log(`  diagnostics                    ${row.diagnostics.toFixed(2)}`);
  console.log(`  uncached navigation (5x)       ${row.uncachedNavigation.toFixed(2)}`);
  console.log(`  text completion                ${row.textCompletion.toFixed(2)}`);
  console.log(`  indexed navigation (5x)        ${row.indexedNavigation.toFixed(3)}`);
  console.log(`  indexed completion             ${row.indexedCompletion.toFixed(2)}`);
  console.log(`  uncached sequence              ${row.uncachedSequence.toFixed(2)}`);
  if (row.cachedSequence !== undefined) {
    console.log(`  cached sequence                ${row.cachedSequence.toFixed(2)}`);
    console.log(`  cached steady                  ${row.cachedSteady.toFixed(3)}`);
  }
  console.log('');
}
