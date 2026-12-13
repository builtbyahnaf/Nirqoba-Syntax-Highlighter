'use strict';

const { collectSymbols, completionEntries } = require('../src/languageService');

function buildSource(units) {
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
    parts.push('    return total;');
    parts.push('}');
    parts.push('');
  }

  return parts.join('\n');
}

const source = buildSource(200);
const iterations = 20;

for (let index = 0; index < 3; index += 1) {
  collectSymbols(source);
}

const started = process.hrtime.bigint();
for (let index = 0; index < iterations; index += 1) {
  collectSymbols(source);
}
const totalMs = Number(process.hrtime.bigint() - started) / 1e6;
const symbols = collectSymbols(source);

console.log(`lines: ${source.split('\n').length}`);
console.log(`bytes: ${source.length}`);
console.log(`iterations: ${iterations}`);
console.log(`total: ${totalMs.toFixed(2)} ms`);
console.log(`average: ${(totalMs / iterations).toFixed(2)} ms`);
console.log(`top-level symbols: ${symbols.length}`);
console.log(`completion entries: ${completionEntries().length}`);
