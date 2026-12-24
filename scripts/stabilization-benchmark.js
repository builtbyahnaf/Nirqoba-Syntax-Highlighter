'use strict';

const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { tokenize, parseDocument } = require('../src/parser');
const { buildSymbolIndex, getDefinition } = require('../src/symbolIndex');
const { analyze } = require('../src/diagnostics');
const documentState = require('../src/documentState');

const ITERATIONS = Number(process.env.NIRQOBA_STABILIZATION_ITERATIONS || 3);
const EDIT_COUNT = 30;
const OPEN_CLOSE_COUNT = 400;
const EDIT_MEMORY_COUNT = 80;

if (process.argv.includes('--activation-child')) {
  runActivationChild();
} else {
  runBenchmark();
}

function runActivationChild() {
  const Module = require('node:module');
  const { performance } = require('node:perf_hooks');
  const fakeVscode = {
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
    SymbolKind: {
      Module: 1,
      Object: 2,
      Class: 3,
      Method: 4,
      Field: 5,
      Enum: 6,
      Interface: 7,
      Struct: 8,
      Function: 9,
      EnumMember: 10,
      Variable: 11
    },
    CompletionItemKind: {
      Keyword: 1,
      TypeParameter: 2,
      Function: 3,
      Module: 4,
      Method: 5,
      Field: 6
    },
    CodeActionKind: { QuickFix: { value: 'quickfix' } },
    languages: {
      createDiagnosticCollection() {
        return { set() {}, delete() {}, dispose() {} };
      },
      registerDocumentSymbolProvider() {
        return { dispose() {} };
      },
      registerCompletionItemProvider() {
        return { dispose() {} };
      },
      registerHoverProvider() {
        return { dispose() {} };
      },
      registerDefinitionProvider() {
        return { dispose() {} };
      },
      registerReferenceProvider() {
        return { dispose() {} };
      },
      registerRenameProvider() {
        return { dispose() {} };
      },
      registerCodeActionsProvider() {
        return { dispose() {} };
      }
    },
    workspace: {
      textDocuments: [],
      onDidOpenTextDocument() {
        return { dispose() {} };
      },
      onDidChangeTextDocument() {
        return { dispose() {} };
      },
      onDidSaveTextDocument() {
        return { dispose() {} };
      },
      onDidCloseTextDocument() {
        return { dispose() {} };
      },
      onDidChangeConfiguration() {
        return { dispose() {} };
      }
    }
  };
  const originalLoad = Module._load;
  Module._load = function load(request, parent, isMain) {
    if (request === 'vscode') {
      return fakeVscode;
    }
    return originalLoad.call(this, request, parent, isMain);
  };
  const context = { subscriptions: [] };
  const started = performance.now();
  const extension = require('../src/extension');
  extension.activate(context);
  const elapsed = performance.now() - started;
  extension.deactivate();
  process.stdout.write(JSON.stringify({
    elapsed,
    subscriptions: context.subscriptions.length
  }));
}

function median(values) {
  const sorted = values.slice().sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

function buildNestedStructs(depth) {
  const parts = ['module deep;'];
  for (let level = 0; level < depth; level += 1) {
    parts.push(`struct S${level} {`);
  }
  parts.push('public int value;');
  for (let level = 0; level < depth; level += 1) {
    parts.push('}');
  }
  return parts.join('\n');
}

function buildLongMalformed(kind) {
  if (kind === 'unclosed-parens') {
    return [
      'module malformed;',
      'int function f() { return ' + '('.repeat(20000) + '0;',
      '}'
    ].join('\n');
  }
  if (kind === 'stray-closers') {
    return ['module malformed;', ')]}'.repeat(10000)].join('\n');
  }
  return [
    'module malformed;',
    'int function f() {',
    '    let int x = ' + '([)]'.repeat(5000) + ';',
    '    return 0;',
    '}'
  ].join('\n');
}

function buildSource(units) {
  const parts = ['module bench;', ''];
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

function measureSafe(operation, iterations = ITERATIONS) {
  try {
    for (let index = 0; index < 1; index += 1) {
      operation();
    }
    const started = process.hrtime.bigint();
    for (let index = 0; index < iterations; index += 1) {
      operation();
    }
    return {
      ms: Number(process.hrtime.bigint() - started) / 1e6 / iterations,
      error: undefined
    };
  } catch (error) {
    return { ms: undefined, error: `${error.name}: ${error.message}` };
  }
}

function formatMeasurement(result) {
  return result.error ? `ERROR ${result.error}` : result.ms.toFixed(2);
}

function makeDocument(text, uri, version = 1) {
  return {
    languageId: 'nirqoba',
    version,
    uri: { scheme: 'file', fsPath: uri },
    getText: () => text
  };
}

function makeEditableDocument(initialText, uri) {
  let text = initialText;
  let version = 1;
  return {
    languageId: 'nirqoba',
    uri: { scheme: 'file', fsPath: uri },
    get version() {
      return version;
    },
    getText: () => text,
    replaceText(next) {
      text = next;
      version += 1;
    }
  };
}

function runNestedBenchmark() {
  console.log('Deeply nested struct declarations (milliseconds)');
  console.log('case    depth  lines  parse               index               analyze');
  console.log('------  -----  -----  ------------------  ------------------  ------------------');
  for (const depth of [5000, 12000]) {
    const text = buildNestedStructs(depth);
    const parse = measureSafe(() => parseDocument(text));
    const index = measureSafe(() => buildSymbolIndex(text, { documentId: `deep-${depth}.nrqba` }));
    const analyzeResult = measureSafe(() => analyze(text, { documentId: `deep-${depth}.nrqba` }), 1);
    console.log(
      `${`deep-${depth}`.padEnd(6)}  ${String(depth).padEnd(5)}  ${String(text.split('\n').length).padEnd(5)}  ` +
      `${formatMeasurement(parse).padEnd(18)}  ${formatMeasurement(index).padEnd(18)}  ${formatMeasurement(analyzeResult)}`
    );
  }
}

function runMalformedBenchmark() {
  console.log('');
  console.log('Long malformed constructs (milliseconds)');
  console.log('case              bytes   tokens  tokenize  parse   index   analyze');
  console.log('----------------  ------  ------  --------  ------  ------  --------');
  const cases = ['unclosed-parens', 'stray-closers', 'mismatched-mix'];
  for (const name of cases) {
    const text = buildLongMalformed(name);
    const tokens = tokenize(text).length;
    const tokenizeResult = measureSafe(() => tokenize(text), 5);
    const parse = measureSafe(() => parseDocument(text), 5);
    const index = measureSafe(
      () => buildSymbolIndex(text, { documentId: `malformed-${name}.nrqba` }),
      5
    );
    const analyzeResult = measureSafe(() => analyze(text, { documentId: `malformed-${name}.nrqba` }), 3);
    console.log(
      `${name.padEnd(16)}  ${String(text.length).padEnd(6)}  ${String(tokens).padEnd(6)}  ` +
      `${formatMeasurement(tokenizeResult).padEnd(8)}  ${formatMeasurement(parse).padEnd(6)}  ` +
      `${formatMeasurement(index).padEnd(6)}  ${formatMeasurement(analyzeResult)}`
    );
  }
}

function runEditRefreshBenchmark() {
  const text = buildSource(200);
  const document = makeEditableDocument(text, 'file:///edit-bench.nrqba');
  const coldStarted = process.hrtime.bigint();
  documentState.getDocumentDiagnostics(document);
  const coldMs = Number(process.hrtime.bigint() - coldStarted) / 1e6;
  let previous = documentState.getDocumentAnalysis(document);
  let rebuilds = 0;
  const started = process.hrtime.bigint();
  for (let edit = 1; edit <= EDIT_COUNT; edit += 1) {
    document.replaceText(`${text}\n// edit ${edit}`);
    const state = documentState.getDocumentAnalysis(document);
    documentState.getDocumentDiagnostics(document);
    if (state !== previous) {
      rebuilds += 1;
      previous = state;
    }
  }
  const totalMs = Number(process.hrtime.bigint() - started) / 1e6;
  const offset = text.indexOf('compute_0(value)') + 1;
  const index = documentState.getDocumentAnalysis(document).index;
  for (let call = 0; call < 5; call += 1) {
    getDefinition(index, offset);
  }
  const cachedStarted = process.hrtime.bigint();
  const cachedCalls = 100;
  for (let call = 0; call < cachedCalls; call += 1) {
    getDefinition(index, offset);
  }
  const cachedAvgMs = Number(process.hrtime.bigint() - cachedStarted) / 1e6 / cachedCalls;
  console.log('');
  console.log('Rapid edit refresh on a 1801-line open document (milliseconds)');
  console.log(`cold analysis and diagnostics: ${coldMs.toFixed(2)}`);
  console.log(`edits: ${EDIT_COUNT}, version-driven rebuilds: ${rebuilds}`);
  console.log(`per-edit analysis and diagnostics refresh: ${(totalMs / EDIT_COUNT).toFixed(2)}`);
  console.log(`cached definition request on the refreshed index: ${cachedAvgMs.toFixed(4)}`);
}

function sumHeap() {
  return process.memoryUsage().heapUsed;
}

function runMemoryBenchmark() {
  console.log('');
  console.log('Cache memory across repeated open/close and edits (bytes of heapUsed)');
  if (typeof global.gc !== 'function') {
    console.log('run with node --expose-gc to measure retained heap');
    return;
  }
  const small = buildSource(20);

  function openCloseBatch(count, uriPrefix) {
    for (let index = 0; index < count; index += 1) {
      const document = makeDocument(small, `file:///${uriPrefix}-${index}.nrqba`);
      documentState.getDocumentDiagnostics(document);
    }
  }

  openCloseBatch(30, 'warm-close');
  global.gc();
  global.gc();
  const beforeClose = sumHeap();
  openCloseBatch(OPEN_CLOSE_COUNT, 'close');
  global.gc();
  global.gc();
  const afterClose = sumHeap();
  console.log(`open/close ${OPEN_CLOSE_COUNT} documents retained delta: ${afterClose - beforeClose}`);

  const editText = buildSource(50);
  function editBatch(prefix) {
    const document = makeEditableDocument(editText, `file:///${prefix}.nrqba`);
    for (let edit = 1; edit <= EDIT_MEMORY_COUNT; edit += 1) {
      document.replaceText(`${editText}\n// edit ${edit}`);
      documentState.getDocumentDiagnostics(document);
    }
  }

  editBatch('warm-edit');
  global.gc();
  global.gc();
  const beforeEdit = sumHeap();
  editBatch('edit');
  global.gc();
  global.gc();
  const afterEdit = sumHeap();
  console.log(`repeated edits ${EDIT_MEMORY_COUNT} on one document retained delta: ${afterEdit - beforeEdit}`);
}

function runActivationBenchmark() {
  console.log('');
  console.log('Cold extension activation in a fresh Node process (milliseconds)');
  console.log('Requires extension module and runs activate() with a minimal VS Code API double.');
  const samples = [];
  for (let run = 0; run < 5; run += 1) {
    const child = spawnSync(
      process.execPath,
      [path.join(__filename), '--activation-child'],
      { encoding: 'utf8' }
    );
    if (child.status !== 0) {
      console.log(`activation failed: ${child.stderr.trim()}`);
      return;
    }
    const parsed = JSON.parse(child.stdout);
    samples.push(parsed.elapsed);
  }
  console.log(`cold_activation_median_ms: ${median(samples).toFixed(2)}`);
  console.log(`samples_ms: ${samples.map((value) => value.toFixed(2)).join(', ')}`);
}

function runBenchmark() {
  console.log('Nirqoba stabilization benchmark (deep nesting, malformed input, edits, memory, activation)');
  console.log('');
  runNestedBenchmark();
  runMalformedBenchmark();
  runEditRefreshBenchmark();
  runMemoryBenchmark();
  runActivationBenchmark();
}
