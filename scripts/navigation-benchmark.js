'use strict';

const { collectSymbols } = require('../src/languageService');
const {
  buildSymbolIndex,
  getDefinition,
  getReferences,
  getRenameRanges
} = require('../src/symbolIndex');

function buildSource(units, withCalls) {
  const parts = ['module bench;', ''];

  for (let index = 0; index < units; index += 1) {
    parts.push(`struct Item${index} {`);
    parts.push(`    public int field_${index};`);
    parts.push(`    public list.List<string_owned> values_${index};`);
    parts.push('}');
    parts.push('');
    parts.push(`int function compute_${index}(int value) {`);
    parts.push('    var int total = 0;');
    parts.push('    if (value > 0) {');
    parts.push('        for (var i = 0; i < value; i += 1) {');
    parts.push('            total += i;');
    parts.push('        }');
    parts.push('    }');
    if (withCalls && index > 0) {
      parts.push('    total += compute_0(value);');
    }
    parts.push('    return total;');
    parts.push('}');
    parts.push('');
  }

  return parts.join('\n');
}

function measure(iterations, operation) {
  for (let index = 0; index < 3; index += 1) {
    operation();
  }
  const started = process.hrtime.bigint();
  for (let index = 0; index < iterations; index += 1) {
    operation();
  }
  return Number(process.hrtime.bigint() - started) / 1e6 / iterations;
}

const iterations = 20;
const parseSource = buildSource(200, false);
const navigationSource = buildSource(200, true);
const navigationIndex = buildSymbolIndex(navigationSource, { documentId: 'bench.nrqba' });
const callOffset = navigationSource.indexOf('compute_0(') + 1;
const definitionOffset = navigationSource.indexOf('int function compute_0') + 'int function '.length;

const parseMs = measure(iterations, () => collectSymbols(parseSource));
const indexMs = measure(iterations, () => buildSymbolIndex(navigationSource));
const definitionMs = measure(iterations, () => getDefinition(navigationIndex, callOffset));
const referencesMs = measure(iterations, () => getReferences(navigationIndex, callOffset, true));
const renameMs = measure(iterations, () => getRenameRanges(navigationIndex, callOffset, 'calculate'));
const fullDefinitionMs = measure(iterations, () => {
  const index = buildSymbolIndex(navigationSource);
  return getDefinition(index, callOffset);
});

const definition = getDefinition(navigationIndex, callOffset);
const references = getReferences(navigationIndex, callOffset, true);
const rename = getRenameRanges(navigationIndex, callOffset, 'calculate');

console.log(`parse lines: ${parseSource.split('\n').length}`);
console.log(`parse bytes: ${parseSource.length}`);
console.log(`navigation lines: ${navigationSource.split('\n').length}`);
console.log(`navigation bytes: ${navigationSource.length}`);
console.log(`index records: ${navigationIndex.records.length}`);
console.log(`verified references: ${navigationIndex.referenceTokens.length}`);
console.log(`target: ${definition && definition.record.qualifiedName}`);
console.log(`target references: ${references.ranges.length}`);
console.log(`rename ranges: ${rename.ranges.length}`);
console.log(`parse average: ${parseMs.toFixed(2)} ms`);
console.log(`index build average: ${indexMs.toFixed(2)} ms`);
console.log(`definition lookup average: ${definitionMs.toFixed(3)} ms`);
console.log(`references lookup average: ${referencesMs.toFixed(3)} ms`);
console.log(`rename lookup average: ${renameMs.toFixed(3)} ms`);
console.log(`definition with index build average: ${fullDefinitionMs.toFixed(2)} ms`);
console.log(`definition offset: ${definitionOffset}`);
