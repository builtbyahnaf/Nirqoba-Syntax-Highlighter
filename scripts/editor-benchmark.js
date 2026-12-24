'use strict';

// Development-only benchmark for the 0.10.0 editor features and the shared
// analysis paths they build on. Never shipped in the VSIX.
//
// Run against the working tree:
//   npm run bench:editor
//
// Run the same script against a clean checkout of an older tag by pointing
// NIRQOBA_BENCH_ROOT at that checkout. Modules that do not exist there are
// reported as unavailable instead of failing the whole run:
//   NIRQOBA_BENCH_ROOT=<checkout> node --expose-gc scripts/editor-benchmark.js

const fs = require('node:fs');
const path = require('node:path');

const root = process.env.NIRQOBA_BENCH_ROOT
  ? path.resolve(process.env.NIRQOBA_BENCH_ROOT)
  : path.resolve(__dirname, '..');
const ROUNDS = Number(process.env.NIRQOBA_BENCH_ROUNDS || 5);
const JSON_PATH = process.env.NIRQOBA_BENCH_JSON_PATH || '';

function loadModule(name, required = true) {
  const target = path.join(root, 'src', name);
  try {
    return require(target);
  } catch (error) {
    if (
      error &&
      error.code === 'MODULE_NOT_FOUND' &&
      String(error.message).startsWith(`Cannot find module '${target}`)
    ) {
      if (required) {
        throw error;
      }
      return null;
    }
    throw error;
  }
}

const packageInfo = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const languageService = loadModule('languageService');
const symbolIndex = loadModule('symbolIndex');
const documentState = loadModule('documentState');
const diagnostics = loadModule('diagnostics');
const semanticTokens = loadModule('semanticTokens', false);
const formatter = loadModule('formatter', false);
const signatureHelp = loadModule('signatureHelp', false);
const foldingRanges = loadModule('foldingRanges', false);
const selectionRanges = loadModule('selectionRanges', false);

const FORMAT_OPTIONS = { indentWidth: 4, useTabs: false };

function buildSource(units) {
  const parts = [
    'module bench_editor;',
    '',
    'import list;',
    'import math;',
    'import string;',
    ''
  ];
  for (let index = 0; index < units; index += 1) {
    parts.push(`// Worker${index} combines a small generic container and a helper.`);
    parts.push(`struct Worker${index}<T> {`);
    parts.push('    public T value;');
    parts.push('    public int count;');
    parts.push('    public T function current() {');
    parts.push('        let T copy = self.value;');
    parts.push('        return copy;');
    parts.push('    }');
    parts.push('}');
    parts.push('');
    parts.push(`int function combine_${index}(int left, int right) {`);
    parts.push('    var int total = left + right;');
    parts.push('    if (total > 0) {');
    parts.push('        for (var step = 0; step < 3; step += 1) {');
    parts.push('            total += step;');
    parts.push('        }');
    parts.push('    }');
    parts.push('    let int rounded = math.abs(total);');
    parts.push('    return rounded;');
    parts.push('}');
    parts.push('');
  }
  parts.push('int function main() {');
  parts.push('    var int answer = combine_0(10, 20);');
  parts.push('    return answer;');
  parts.push('}');
  return parts.join('\n');
}

function stripIndent(text) {
  return text
    .split('\n')
    .map((line) => line.replace(/^\s+/, ''))
    .join('\n');
}

function offsetAt(text, line, character) {
  const lines = text.split('\n');
  let offset = 0;
  for (let index = 0; index < line; index += 1) {
    offset += lines[index].length + 1;
  }
  return offset + character;
}

// Minimal TextDocument-shaped object accepted by documentState.
function makeDocument(initialText, version, uri) {
  const lines = initialText.split('\n');
  return {
    uri: { toString: () => uri, fsPath: uri },
    version,
    getText: () => initialText,
    lineAt: (line) => ({ text: lines[line] || '' }),
    offsetAt: (position) => offsetAt(initialText, position.line, position.character)
  };
}

// Versioned fake document whose text can change between edits.
function makeVersionedDocument(initialText, uri) {
  let text = initialText;
  let version = 1;
  return {
    uri: { toString: () => uri, fsPath: uri },
    get version() {
      return version;
    },
    getText: () => text,
    replaceText(next) {
      text = next;
      version += 1;
    },
    lineAt: (line) => ({ text: text.split('\n')[line] || '' }),
    offsetAt: (position) => {
      const lines = text.split('\n');
      let offset = 0;
      for (let index = 0; index < position.line; index += 1) {
        offset += lines[index].length + 1;
      }
      return offset + position.character;
    }
  };
}

function median(values) {
  if (values.length === 0) {
    return 0;
  }
  const sorted = values.slice().sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

function average(values) {
  if (values.length === 0) {
    return 0;
  }
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function nowMs() {
  return Number(process.hrtime.bigint()) / 1e6;
}

// Median of per-round averages; each round runs warmups before timing.
function measureRounds(iterations, operation, warmups = 2) {
  const roundAverages = [];
  let value;
  for (let round = 0; round < ROUNDS; round += 1) {
    for (let index = 0; index < warmups; index += 1) {
      operation();
    }
    let current;
    const started = nowMs();
    for (let index = 0; index < iterations; index += 1) {
      current = operation();
    }
    roundAverages.push((nowMs() - started) / iterations);
    value = current;
  }
  return { ms: median(roundAverages), value };
}

// Samples three phases of a cold request: index build, first use on that
// index, and an immediate repeated request (cache hit where applicable).
function sampleFresh(text, idPrefix, iterations, use) {
  const buildSamples = [];
  const firstSamples = [];
  const repeatSamples = [];
  let value;
  for (let round = 0; round < ROUNDS; round += 1) {
    for (let index = 0; index < iterations; index += 1) {
      const documentId = `${idPrefix}-${round}-${index}`;
      const beforeBuild = nowMs();
      const built = symbolIndex.buildSymbolIndex(text, { documentId });
      const afterBuild = nowMs();
      value = use(built);
      const afterFirst = nowMs();
      use(built);
      const afterRepeat = nowMs();
      buildSamples.push(afterBuild - beforeBuild);
      firstSamples.push(afterFirst - afterBuild);
      repeatSamples.push(afterRepeat - afterFirst);
    }
  }
  return {
    indexBuildMs: median(buildSamples),
    firstUseMs: median(firstSamples),
    repeatedUseMs: median(repeatSamples),
    value
  };
}

function unitTable(headers, rows) {
  const widths = headers.map((heading, index) =>
    Math.max(heading.length, ...rows.map((row) => String(row[index]).length))
  );
  const formatRow = (row) => row.map((cell, index) => String(cell).padEnd(widths[index])).join('  ');
  const lines = [formatRow(headers), formatRow(widths.map((width) => '-'.repeat(width)))];
  for (const row of rows) {
    lines.push(formatRow(row));
  }
  return lines.join('\n');
}

function round(value, digits = 3) {
  return Number(value.toFixed(digits));
}

const small = buildSource(8);
const large = buildSource(300);
const smallDoc = makeDocument(small, 1, 'bench://editor-small.nrqba');
const largeDoc = makeDocument(large, 1, 'bench://editor-large.nrqba');
documentState.getDocumentAnalysis(smallDoc);
documentState.getDocumentAnalysis(largeDoc);

const COMPLETION_LINE = '        let ';
const completionCharacter = COMPLETION_LINE.length;
const completionLineIndex = small.split('\n').findIndex((line) => line.includes('let T copy'));
const largeCompletionLineIndex = large.split('\n').findIndex((line) => line.includes('let T copy'));

function completionRequest(document, line, character) {
  const cached = documentState.peekDocumentAnalysis(document);
  const text = cached ? '' : document.getText();
  const position = { line, character };
  const offset = document.offsetAt(position);
  const index = cached ? cached.index : undefined;
  const context = languageService.getCompletionContext(
    text,
    COMPLETION_LINE,
    character,
    offset,
    index
  );
  return languageService.completionEntriesForContext(context, text, index);
}

const shared = {};
shared.parseSmall = measureRounds(30, () => languageService.collectSymbols(small), 2).ms;
shared.parseLarge = measureRounds(5, () => languageService.collectSymbols(large), 1).ms;
shared.indexSmall = measureRounds(30, () => symbolIndex.buildSymbolIndex(small, { documentId: 'shared-small' }), 2).ms;
shared.indexLarge = measureRounds(5, () => symbolIndex.buildSymbolIndex(large, { documentId: 'shared-large' }), 1).ms;
const completionSmallWarm = measureRounds(
  100,
  () => completionRequest(smallDoc, completionLineIndex, completionCharacter),
  5
);
shared.completionSmall = completionSmallWarm.ms;
const completionLargeWarm = measureRounds(
  30,
  () => completionRequest(largeDoc, largeCompletionLineIndex, completionCharacter),
  3
);
shared.completionLarge = completionLargeWarm.ms;
if (!Array.isArray(completionSmallWarm.value) || completionSmallWarm.value.length === 0) {
  throw new Error('shared completion benchmark produced no entries');
}

const largeIndex = symbolIndex.buildSymbolIndex(large, { documentId: 'shared-large-index' });
const callNameOffset = large.indexOf('combine_0(10, 20)') + 1;
const definitionOffset = large.indexOf('int function combine_0') + 'int function '.length;
const hoverLine = 'memory.allocate<Cell>(4);';
shared.definition = measureRounds(300, () => symbolIndex.getDefinition(largeIndex, definitionOffset), 5).ms;
shared.references = measureRounds(100, () => symbolIndex.getReferences(largeIndex, callNameOffset, true), 5).ms;
shared.hover = measureRounds(500, () => languageService.findDocumentationForLine(hoverLine, 10), 5).ms;

const completionEntries = completionSmallWarm.value.length;

const results = {
  meta: {
    version: packageInfo.version,
    root,
    node: process.version,
    platform: `${process.platform} ${process.arch}`,
    rounds: ROUNDS,
    date: new Date().toISOString(),
    workloads: {
      small: { units: 8, lines: small.split('\n').length, bytes: small.length },
      large: { units: 300, lines: large.split('\n').length, bytes: large.length }
    },
    modules: {
      semanticTokens: Boolean(semanticTokens),
      formatter: Boolean(formatter),
      signatureHelp: Boolean(signatureHelp),
      foldingRanges: Boolean(foldingRanges),
      selectionRanges: Boolean(selectionRanges)
    }
  },
  shared,
  sharedInfo: { completionEntries },
  editor: null,
  repeated: null,
  edits: null,
  config: null,
  lifecycle: null
};

// ---------------------------------------------------------------------------
// Editor features (0.10.0 only)
// ---------------------------------------------------------------------------

if (semanticTokens || formatter || signatureHelp || foldingRanges || selectionRanges) {
  const editor = {};

  if (semanticTokens) {
    const semanticUse = (index) => {
      const tokens = semanticTokens.computeSemanticTokens(index);
      const encoded = semanticTokens.encodeSemanticTokens(tokens);
      if (tokens.length === 0) {
        throw new Error('semantic benchmark produced no tokens');
      }
      if (encoded.length !== tokens.length * 5) {
        throw new Error(`semantic encoding length mismatch: ${encoded.length}`);
      }
      return { tokenCount: tokens.length, encodedLength: encoded.length };
    };
    const semanticSmall = sampleFresh(small, 'semantic-small', 8, semanticUse);
    const semanticLarge = sampleFresh(large, 'semantic-large', 2, semanticUse);
    editor.semanticSmall = {
      indexBuildMs: semanticSmall.indexBuildMs,
      firstRequestMs: semanticSmall.firstUseMs,
      repeatedRequestMs: semanticSmall.repeatedUseMs,
      tokenCount: semanticSmall.value.tokenCount
    };
    editor.semanticLarge = {
      indexBuildMs: semanticLarge.indexBuildMs,
      firstRequestMs: semanticLarge.firstUseMs,
      repeatedRequestMs: semanticLarge.repeatedUseMs,
      tokenCount: semanticLarge.value.tokenCount
    };
  }

  if (signatureHelp) {
    const signatureOffset = small.indexOf('combine_0(10, ') + 'combine_0(10, '.length;
    const signatureUse = (index) => {
      const help = signatureHelp.getSignatureHelp(index, signatureOffset);
      if (!help || !help.signatures || help.signatures.length !== 1) {
        throw new Error('signature benchmark expected exactly one signature');
      }
      return { activeParameter: help.activeParameter, label: help.signatures[0].label };
    };
    const signatureSmall = sampleFresh(small, 'signature-small', 8, signatureUse);
    editor.signatureSmall = {
      indexBuildMs: signatureSmall.indexBuildMs,
      firstRequestMs: signatureSmall.firstUseMs,
      repeatedRequestMs: signatureSmall.repeatedUseMs,
      activeParameter: signatureSmall.value.activeParameter
    };

    const signatureIndex = symbolIndex.buildSymbolIndex(small, { documentId: 'signature-warm' });
    const callStart = small.indexOf('combine_0(10, 20)');
    const typingOffsets = [
      callStart + 'combine_0('.length,
      callStart + 'combine_0(10'.length,
      callStart + 'combine_0(10, '.length,
      callStart + 'combine_0(10, 20'.length
    ];
    const typingWarm = measureRounds(
      20,
      () => {
        const helps = [];
        for (const offset of typingOffsets) {
          helps.push(signatureHelp.getSignatureHelp(signatureIndex, offset));
        }
        return helps;
      },
      3
    );
    const typingValid = typingWarm.value.every(
      (help) => help && help.signatures && help.signatures.length === 1
    );
    if (!typingValid) {
      throw new Error('signature benchmark while typing lost a verified signature');
    }
    editor.signatureTypingSmall = {
      positions: typingOffsets.length,
      perPositionMs: typingWarm.ms / typingOffsets.length,
      perRequestMs: typingWarm.ms
    };

    const largeSignatureOffset = large.indexOf('combine_0(10, ') + 'combine_0(10, '.length;
    const largeSignatureIndex = symbolIndex.buildSymbolIndex(large, { documentId: 'signature-large' });
    editor.signatureLargeWarm = measureRounds(
      30,
      () => signatureHelp.getSignatureHelp(largeSignatureIndex, largeSignatureOffset),
      5
    ).ms;
  }

  if (foldingRanges) {
    const foldingRequest = (index) =>
      foldingRanges.computeFoldingRanges(index).map((range) => ({ start: range.start, end: range.end }));
    const foldingUse = (index) => {
      const ranges = foldingRequest(index);
      if (ranges.length === 0) {
        throw new Error('folding benchmark produced no ranges');
      }
      return { rangeCount: ranges.length };
    };
    const foldingSmall = sampleFresh(small, 'folding-small', 8, foldingUse);
    const foldingLarge = sampleFresh(large, 'folding-large', 2, foldingUse);
    editor.foldingSmall = {
      indexBuildMs: foldingSmall.indexBuildMs,
      firstRequestMs: foldingSmall.firstUseMs,
      repeatedRequestMs: foldingSmall.repeatedUseMs,
      rangeCount: foldingSmall.value.rangeCount
    };
    editor.foldingLarge = {
      indexBuildMs: foldingLarge.indexBuildMs,
      firstRequestMs: foldingLarge.firstUseMs,
      repeatedRequestMs: foldingLarge.repeatedUseMs,
      rangeCount: foldingLarge.value.rangeCount
    };
  }

  if (selectionRanges) {
    const smallOffsets = [
      small.indexOf('self.value') + 'self.'.length + 1,
      small.indexOf('let T copy') + 'let T '.length + 1,
      small.indexOf('combine_0(10, 20)') + 1,
      small.indexOf('total += step') + 1
    ];
    const largeOffsets = [
      large.indexOf('self.value') + 'self.'.length + 1,
      large.indexOf('let T copy') + 'let T '.length + 1,
      large.indexOf('combine_0(10, 20)') + 1,
      large.indexOf('math.abs(total)') + 1
    ];
    const selectionUse = (index) => {
      let chainLength = 0;
      for (const offset of smallOffsets) {
        const chain = selectionRanges.chainForOffset(index, offset);
        if (chain.length < 2) {
          throw new Error(`selection benchmark chain too short at offset ${offset}`);
        }
        chainLength = chain.length;
      }
      return { lastChainLength: chainLength, positions: smallOffsets.length };
    };
    const selectionSmall = sampleFresh(small, 'selection-small', 8, selectionUse);
    editor.selectionSmall = {
      indexBuildMs: selectionSmall.indexBuildMs,
      firstRequestMs: selectionSmall.firstUseMs,
      repeatedRequestMs: selectionSmall.repeatedUseMs,
      positions: smallOffsets.length,
      perPositionFirstMs: selectionSmall.firstUseMs / smallOffsets.length,
      perPositionRepeatedMs: selectionSmall.repeatedUseMs / smallOffsets.length,
      chainLength: selectionSmall.value.lastChainLength
    };

    const selectionIndex = symbolIndex.buildSymbolIndex(small, { documentId: 'selection-warm' });
    const selectionWarm = measureRounds(
      20,
      () => smallOffsets.map((offset) => selectionRanges.chainForOffset(selectionIndex, offset)),
      3
    );
    editor.selectionSmall.warmPerPositionMs = selectionWarm.ms / smallOffsets.length;

    const largeSelectionIndex = symbolIndex.buildSymbolIndex(large, { documentId: 'selection-large' });
    const selectionLargeWarm = measureRounds(
      5,
      () => largeOffsets.map((offset) => selectionRanges.chainForOffset(largeSelectionIndex, offset)),
      1
    );
    editor.selectionLargeWarm = {
      positions: largeOffsets.length,
      perPositionMs: selectionLargeWarm.ms / largeOffsets.length,
      perRequestMs: selectionLargeWarm.ms
    };
  }

  if (formatter) {
    const unformattedSmall = stripIndent(small);
    const unformattedLarge = stripIndent(large);
    const formatSmallResult = measureRounds(
      20,
      () => formatter.formatDocument(unformattedSmall, FORMAT_OPTIONS),
      3
    );
    if (formatSmallResult.value === unformattedSmall) {
      throw new Error('format benchmark small workload was left untouched');
    }
    editor.formatSmall = { ms: formatSmallResult.ms, changed: true };

    const formatLargeResult = measureRounds(
      3,
      () => formatter.formatDocument(unformattedLarge, FORMAT_OPTIONS),
      1
    );
    if (formatLargeResult.value === unformattedLarge) {
      throw new Error('format benchmark large workload was left untouched');
    }
    editor.formatLarge = { ms: formatLargeResult.ms, changed: true };

    const largeLines = unformattedLarge.split('\n');
    const rangeStart = largeLines.findIndex((line) => line.includes('int function combine_10('));
    const rangeEnd = rangeStart + 12;
    const rangeResult = formatter.formatRange(
      unformattedLarge,
      { start: { line: rangeStart, character: 0 }, end: { line: rangeEnd, character: 0 } },
      FORMAT_OPTIONS
    );
    if (rangeResult === unformattedLarge) {
      throw new Error('format range benchmark was left untouched');
    }
    editor.formatRangeLarge = {
      ms: measureRounds(
        5,
        () =>
          formatter.formatRange(
            unformattedLarge,
            { start: { line: rangeStart, character: 0 }, end: { line: rangeEnd, character: 0 } },
            FORMAT_OPTIONS
          ),
        1
      ).ms,
      lines: rangeEnd - rangeStart
    };

    const smallLines = unformattedSmall.split('\n');
    const copyLine = smallLines.findIndex((line) => line.includes('return copy;'));
    const braceLine = copyLine + 1;
    if (smallLines[braceLine] !== '}') {
      throw new Error('format on-type benchmark could not locate a nested closing brace');
    }
    const onTypeEdits = formatter.formatOnType(
      unformattedSmall,
      { line: braceLine, character: 0 },
      '}',
      FORMAT_OPTIONS
    );
    if (onTypeEdits.length !== 1) {
      throw new Error('format on-type benchmark expected one edit for nested closing brace');
    }
    editor.formatOnType = {
      ms: measureRounds(
        100,
        () => formatter.formatOnType(unformattedSmall, { line: braceLine, character: 0 }, '}', FORMAT_OPTIONS),
        5
      ).ms,
      edits: onTypeEdits.length
    };
  }

  results.editor = editor;

  // -------------------------------------------------------------------------
  // Repeated requests on one unchanged document: five consecutive batches to
  // show whether request cost drifts. Mirrors the providers' hot paths.
  // -------------------------------------------------------------------------

  const batches = 5;
  const repeated = { batches };
  const measureBatches = (iterationsPerBatch, operation) => {
    for (let warmup = 0; warmup < 5; warmup += 1) {
      operation();
    }
    const samples = [];
    for (let batch = 0; batch < batches; batch += 1) {
      const started = nowMs();
      let value;
      for (let index = 0; index < iterationsPerBatch; index += 1) {
        value = operation();
      }
      samples.push((nowMs() - started) / iterationsPerBatch);
      void value;
    }
    return {
      iterationsPerBatch,
      firstBatchMs: samples[0],
      lastBatchMs: samples[samples.length - 1],
      medianBatchMs: median(samples),
      samples
    };
  };

  if (semanticTokens) {
    const index = symbolIndex.buildSymbolIndex(small, { documentId: 'repeat-index' });
    repeated.semantic = measureBatches(100, () =>
      semanticTokens.encodeSemanticTokens(semanticTokens.computeSemanticTokens(index))
    );
  }
  if (formatter) {
    const unformattedSmall = stripIndent(small);
    repeated.format = measureBatches(20, () =>
      formatter.formatDocument(unformattedSmall, FORMAT_OPTIONS)
    );
  }
  if (signatureHelp) {
    const index = symbolIndex.buildSymbolIndex(small, { documentId: 'repeat-index' });
    const offset = small.indexOf('combine_0(10, ') + 'combine_0(10, '.length;
    repeated.signature = measureBatches(100, () => signatureHelp.getSignatureHelp(index, offset));
  }
  const repeatedIndex = symbolIndex.buildSymbolIndex(small, { documentId: 'repeat-index' });
  if (foldingRanges) {
    repeated.folding = measureBatches(100, () =>
      foldingRanges.computeFoldingRanges(repeatedIndex).map((range) => ({ start: range.start, end: range.end }))
    );
  }
  if (selectionRanges) {
    const offset = small.indexOf('self.value') + 'self.'.length + 1;
    repeated.selection = measureBatches(100, () => selectionRanges.chainForOffset(repeatedIndex, offset));
  }
  const repeatedAverages = Object.entries(repeated)
    .filter(([key]) => key !== 'batches')
    .map(([, entry]) => entry.medianBatchMs);
  repeated.combinedMedianMs = repeatedAverages.reduce((total, value) => total + value, 0);
  results.repeated = repeated;
}

// ---------------------------------------------------------------------------
// Rapid versioned edits: shared analysis path (both versions) and the full
// editor-provider path (0.10.0 only). Three warmup edits are excluded.
// ---------------------------------------------------------------------------

const EDIT_COUNT = 30;
const EDIT_WARMUPS = 3;
const editBase = large;
function editedText(edit) {
  const left = 10 + edit;
  const right = 20 + edit;
  return editBase.replace('combine_0(10, 20)', `combine_0(${left}, ${right})`);
}

const sharedEditDocument = makeVersionedDocument(editBase, 'bench://shared-edits.nrqba');
documentState.getDocumentAnalysis(sharedEditDocument);
const sharedEditSamples = [];
for (let edit = 0; edit < EDIT_COUNT + EDIT_WARMUPS; edit += 1) {
  sharedEditDocument.replaceText(editedText(edit));
  const started = nowMs();
  const state = documentState.getDocumentAnalysis(sharedEditDocument);
  documentState.getDocumentDiagnostics(sharedEditDocument);
  const elapsed = nowMs() - started;
  if (state.version !== sharedEditDocument.version) {
    throw new Error('shared edit benchmark observed a stale analysis');
  }
  if (edit >= EDIT_WARMUPS) {
    sharedEditSamples.push(elapsed);
  }
}
results.edits = {
  editCount: EDIT_COUNT,
  warmups: EDIT_WARMUPS,
  sharedMedianMs: median(sharedEditSamples),
  sharedAverageMs: average(sharedEditSamples),
  sharedTotalMs: sharedEditSamples.reduce((total, value) => total + value, 0)
};

if (semanticTokens && foldingRanges && signatureHelp && selectionRanges) {
  const editorEditDocument = makeVersionedDocument(editBase, 'bench://editor-edits.nrqba');
  documentState.getDocumentAnalysis(editorEditDocument);
  const editorEditSamples = [];
  for (let edit = 0; edit < EDIT_COUNT + EDIT_WARMUPS; edit += 1) {
    const text = editedText(edit);
    editorEditDocument.replaceText(text);
    const started = nowMs();
    const state = documentState.getDocumentAnalysis(editorEditDocument);
    semanticTokens.encodeSemanticTokens(semanticTokens.computeSemanticTokens(state.index));
    const folding = foldingRanges.computeFoldingRanges(state.index);
    const callOffset = text.indexOf('combine_0(') + 'combine_0('.length;
    const help = signatureHelp.getSignatureHelp(state.index, callOffset);
    const valueOffset = text.indexOf('self.value') + 'self.'.length + 1;
    const chain = selectionRanges.chainForOffset(state.index, valueOffset);
    const elapsed = nowMs() - started;
    if (state.version !== editorEditDocument.version) {
      throw new Error('editor edit benchmark observed a stale analysis');
    }
    if (folding.length === 0 || !help || chain.length < 2) {
      throw new Error('editor edit benchmark produced incomplete provider output');
    }
    if (edit >= EDIT_WARMUPS) {
      editorEditSamples.push(elapsed);
    }
  }
  results.edits.editorMedianMs = median(editorEditSamples);
  results.edits.editorAverageMs = average(editorEditSamples);
  results.edits.editorTotalMs = editorEditSamples.reduce((total, value) => total + value, 0);
}

// ---------------------------------------------------------------------------
// Rapid diagnostics configuration changes on one stable cached document.
// Every uncached option set is computed once per sweep, then requested again
// from the per-options cache; the symbol index must be reused throughout.
// ---------------------------------------------------------------------------

const optionSets = [
  { structural: false },
  { declaration: false },
  { reference: false },
  { showInformation: false },
  { enabled: false },
  { structural: false, reference: false }
];
const configSamplesUncached = [];
const configSamplesCached = [];
let configSemanticRefreshSample = null;
for (let round = 0; round < ROUNDS; round += 1) {
  const document = makeDocument(large, 1, `bench://config-${round}.nrqba`);
  const baseState = documentState.getDocumentAnalysis(document);
  documentState.getDocumentDiagnostics(document);
  const beforeUncached = nowMs();
  for (const options of optionSets) {
    documentState.getDocumentDiagnostics(document, options);
  }
  const afterUncached = nowMs();
  for (const options of optionSets) {
    documentState.getDocumentDiagnostics(document, options);
  }
  const afterCached = nowMs();
  if (documentState.peekDocumentAnalysis(document).index !== baseState.index) {
    throw new Error('configuration benchmark rebuilt the index instead of reusing it');
  }
  configSamplesUncached.push((afterUncached - beforeUncached) / optionSets.length);
  configSamplesCached.push((afterCached - afterUncached) / optionSets.length);
  if (semanticTokens && round === 0) {
    const index = baseState.index;
    const started = nowMs();
    // Simulates switching semantic highlighting back on: the index and
    // structure stay cached, so this is the warm request cost.
    semanticTokens.encodeSemanticTokens(semanticTokens.computeSemanticTokens(index));
    configSemanticRefreshSample = nowMs() - started;
  }
}
results.config = {
  stableDocument: 'large',
  uncachedOptionSets: optionSets.length,
  rounds: ROUNDS,
  uncachedAverageMs: median(configSamplesUncached),
  cachedAverageMs: median(configSamplesCached),
  indexReused: true,
  semanticRefreshMs: configSemanticRefreshSample
};

// ---------------------------------------------------------------------------
// Cache invalidation and open/close cleanup.
// ---------------------------------------------------------------------------

const invalidationSamples = [];
let invalidationIdentityChecked = false;
for (let cycle = 0; cycle < 20; cycle += 1) {
  const document = makeDocument(small, 1, `bench://invalidate-${cycle}.nrqba`);
  const firstState = documentState.getDocumentAnalysis(document);
  const started = nowMs();
  documentState.invalidateDocument(document);
  const cleared = !documentState.hasCachedDocument(document);
  const secondState = documentState.getDocumentAnalysis(document);
  invalidationSamples.push(nowMs() - started);
  if (!cleared || !documentState.hasCachedDocument(document)) {
    throw new Error('invalidation benchmark did not clear and rebuild the cache');
  }
  if (firstState.index === secondState.index) {
    throw new Error('invalidation benchmark reused a stale index');
  }
  invalidationIdentityChecked = true;
}

const CLOSE_CYCLES = 120;
const gcAvailable = typeof global.gc === 'function';
function collectGarbage() {
  if (!gcAvailable) {
    return;
  }
  global.gc();
  global.gc();
}

function openEphemeralDocuments(count) {
  const documents = [];
  let tokenTotal = 0;
  let foldTotal = 0;
  for (let index = 0; index < count; index += 1) {
    const document = makeDocument(small, 1, `bench://close-${index}.nrqba`);
    const state = documentState.getDocumentAnalysis(document);
    if (semanticTokens) {
      tokenTotal += semanticTokens.computeSemanticTokens(state.index).length;
    }
    if (foldingRanges) {
      foldTotal += foldingRanges.computeFoldingRanges(state.index).length;
    }
    documents.push(document);
  }
  return { documents, tokenTotal, foldTotal };
}

// Warm up allocations/JIT before measuring retained heap.
collectGarbage();
const warmupEphemeral = openEphemeralDocuments(20);
for (const document of warmupEphemeral.documents) {
  documentState.invalidateDocument(document);
}
void warmupEphemeral;
collectGarbage();
const heapBefore = gcAvailable ? process.memoryUsage().heapUsed : null;
const ephemeral = openEphemeralDocuments(CLOSE_CYCLES);
const cachedWhileOpen = ephemeral.documents.filter((document) =>
  documentState.hasCachedDocument(document)
).length;
collectGarbage();
const heapWhileOpen = gcAvailable ? process.memoryUsage().heapUsed : null;
for (const document of ephemeral.documents) {
  documentState.invalidateDocument(document);
}
const cachedAfterClose = ephemeral.documents.filter((document) =>
  documentState.hasCachedDocument(document)
).length;
let heapAfterClose = null;
if (gcAvailable) {
  // Drop the strong references held by this scope before forcing GC.
  ephemeral.documents.length = 0;
  collectGarbage();
  heapAfterClose = process.memoryUsage().heapUsed;
}
if (cachedWhileOpen !== CLOSE_CYCLES || cachedAfterClose !== 0) {
  throw new Error(
    `open/close benchmark cache leak: open=${cachedWhileOpen} closed=${cachedAfterClose}`
  );
}

results.lifecycle = {
  invalidationCycles: 20,
  invalidationMedianMs: median(invalidationSamples),
  invalidationClearsCache: invalidationIdentityChecked,
  openCloseCycles: CLOSE_CYCLES,
  cachedWhileOpen,
  cachedAfterClose,
  tokenTotal: ephemeral.tokenTotal,
  foldTotal: ephemeral.foldTotal,
  gcAvailable,
  heapBeforeBytes: heapBefore,
  heapWhileOpenBytes: heapWhileOpen,
  heapAfterCloseBytes: heapAfterClose,
  retainedAfterCloseBytes:
    gcAvailable && heapBefore !== null && heapAfterClose !== null ? heapAfterClose - heapBefore : null
};

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

const unavailable = 'n/a';
const f2 = (value) => (typeof value === 'number' ? value.toFixed(2) : unavailable);
const f3 = (value) => (typeof value === 'number' ? value.toFixed(3) : unavailable);

console.log(`Nirqoba editor benchmark (version ${packageInfo.version}, source ${root})`);
console.log(
  `Node ${process.version}; ${process.platform} ${process.arch}; median of ${ROUNDS} round averages unless noted; milliseconds`
);
console.log(
  `Workloads: small ${results.meta.workloads.small.lines} lines / ${results.meta.workloads.small.bytes} bytes; large ${results.meta.workloads.large.lines} lines / ${results.meta.workloads.large.bytes} bytes`
);
console.log(
  `Editor modules: ${Object.entries(results.meta.modules)
    .map(([name, present]) => `${name}=${present ? 'yes' : 'no'}`)
    .join(', ')}`
);
console.log('');
console.log('Shared operations (available in 0.9.5 and 0.10.0)');
console.log(
  unitTable(
    ['operation', 'small', 'large'],
    [
      ['parse (collectSymbols)', f2(shared.parseSmall), f2(shared.parseLarge)],
      ['index build', f2(shared.indexSmall), f2(shared.indexLarge)],
      ['completion (cached document)', f2(shared.completionSmall), f2(shared.completionLarge)]
    ]
  )
);
console.log(
  `Definition lookup (large prebuilt index): ${f3(shared.definition)} ms; references: ${f3(shared.references)} ms; hover: ${f3(shared.hover)} ms; completion entries (small): ${completionEntries}`
);
console.log('');

if (results.editor) {
  console.log('Editor features (0.10.0)');
  console.log('cold = fresh index build + first provider use + repeat use; first = provider use on an already-indexed document.');
  const editorRows = [];
  const addSemanticRow = (label, entry) => {
    editorRows.push([
      label,
      f2(entry.indexBuildMs),
      f2(entry.firstRequestMs),
      f2(entry.repeatedRequestMs),
      '',
      `${entry.tokenCount} tokens`
    ]);
  };
  if (results.editor.semanticSmall) {
    addSemanticRow('semantic tokens small', results.editor.semanticSmall);
    addSemanticRow('semantic tokens large', results.editor.semanticLarge);
  }
  if (results.editor.signatureSmall) {
    editorRows.push([
      'signature help small',
      f2(results.editor.signatureSmall.indexBuildMs),
      f2(results.editor.signatureSmall.firstRequestMs),
      f2(results.editor.signatureSmall.repeatedRequestMs),
      '',
      `arg ${results.editor.signatureSmall.activeParameter}`
    ]);
    editorRows.push([
      'signature help large (warm)',
      '',
      '',
      '',
      f3(results.editor.signatureLargeWarm),
      ''
    ]);
  }
  if (results.editor.foldingSmall) {
    editorRows.push([
      'folding small',
      f2(results.editor.foldingSmall.indexBuildMs),
      f2(results.editor.foldingSmall.firstRequestMs),
      f2(results.editor.foldingSmall.repeatedRequestMs),
      '',
      `${results.editor.foldingSmall.rangeCount} ranges`
    ]);
    editorRows.push([
      'folding large',
      f2(results.editor.foldingLarge.indexBuildMs),
      f2(results.editor.foldingLarge.firstRequestMs),
      f2(results.editor.foldingLarge.repeatedRequestMs),
      '',
      `${results.editor.foldingLarge.rangeCount} ranges`
    ]);
  }
  if (results.editor.selectionSmall) {
    editorRows.push([
      'selection small (per position)',
      f2(results.editor.selectionSmall.indexBuildMs),
      f3(results.editor.selectionSmall.perPositionFirstMs),
      f3(results.editor.selectionSmall.perPositionRepeatedMs),
      f3(results.editor.selectionSmall.warmPerPositionMs),
      `${results.editor.selectionSmall.positions} positions`
    ]);
    editorRows.push([
      'selection large (per position, warm)',
      '',
      '',
      '',
      f3(results.editor.selectionLargeWarm.perPositionMs),
      `${results.editor.selectionLargeWarm.positions} positions`
    ]);
  }
  console.log(
    unitTable(
      ['feature', 'cold index', 'cold first', 'cold repeat', 'warm/doc', 'size'],
      editorRows
    )
  );
  console.log('');
  if (results.editor.formatSmall) {
    console.log(
      `Formatting: small ${f2(results.editor.formatSmall.ms)} ms; large ${f2(results.editor.formatLarge.ms)} ms; range (${results.editor.formatRangeLarge.lines} lines of large) ${f2(results.editor.formatRangeLarge.ms)} ms; on-type nested brace ${f3(results.editor.formatOnType.ms)} ms (${results.editor.formatOnType.edits} edit)`
    );
  }
  if (results.editor.signatureTypingSmall) {
    console.log(
      `Signature while typing (${results.editor.signatureTypingSmall.positions} positions in one call, warm): ${f3(results.editor.signatureTypingSmall.perPositionMs)} ms per position, ${f3(results.editor.signatureTypingSmall.perRequestMs)} ms per request`
    );
  }
  console.log('');

  console.log(`Repeated requests (${results.repeated.batches} consecutive batches, unchanged small document, warm)`);
  const repeatedRows = [];
  for (const [key, entry] of Object.entries(results.repeated)) {
    if (key === 'batches' || key === 'combinedMedianMs') {
      continue;
    }
    repeatedRows.push([
      key,
      String(entry.iterationsPerBatch),
      f3(entry.firstBatchMs),
      f3(entry.lastBatchMs),
      f3(entry.medianBatchMs)
    ]);
  }
  console.log(
    unitTable(
      ['operation', 'requests/batch', 'first batch', 'last batch', 'median batch'],
      repeatedRows
    )
  );
  console.log(
    `Combined median per-request time across the five provider hot paths: ${f3(results.repeated.combinedMedianMs)} ms`
  );
  console.log('');
}

console.log(
  `Rapid edits (versioned fake document, ${results.meta.workloads.large.lines}-line large workload)`
);
console.log(
  `Shared analysis path: median ${f2(results.edits.sharedMedianMs)} ms, average ${f2(results.edits.sharedAverageMs)} ms over ${results.edits.editCount} edits (${results.edits.warmups} warmups excluded)`
);
if (typeof results.edits.editorMedianMs === 'number') {
  console.log(
    `Analysis plus semantic tokens, folding, signature help and selection: median ${f2(results.edits.editorMedianMs)} ms, average ${f2(results.edits.editorAverageMs)} ms per edit`
  );
}
console.log('');

console.log(
  `Rapid configuration changes (stable cached ${results.meta.workloads.large.lines}-line large document)`
);
console.log(
  `Uncached option sets: ${f2(results.config.uncachedAverageMs)} ms per set; cached option sets: ${f3(results.config.cachedAverageMs)} ms per set across ${results.config.uncachedOptionSets} sets (${results.config.rounds} rounds), index reused: ${results.config.indexReused}`
);
if (typeof results.config.semanticRefreshMs === 'number') {
  console.log(
    `Semantic highlighting re-enabled on the diagnostics-warmed index: ${f2(results.config.semanticRefreshMs)} ms for the first token request`
  );
}
console.log('');

console.log('Cache invalidation and close cleanup');
console.log(
  `Invalidate + reanalyze small document: median ${f3(results.lifecycle.invalidationMedianMs)} ms over ${results.lifecycle.invalidationCycles} cycles; cache cleared and index rebuilt every time: ${results.lifecycle.invalidationClearsCache}`
);
console.log(
  `Open/analyze/close ${results.lifecycle.openCloseCycles} ephemeral documents: cached while open ${results.lifecycle.cachedWhileOpen}, cached after close ${results.lifecycle.cachedAfterClose}; tokens produced ${results.lifecycle.tokenTotal}, folding ranges produced ${results.lifecycle.foldTotal}`
);
if (results.lifecycle.gcAvailable) {
  console.log(
    `Heap after forced GC: before ${(results.lifecycle.heapBeforeBytes / 1048576).toFixed(2)} MB, while open ${(results.lifecycle.heapWhileOpenBytes / 1048576).toFixed(2)} MB, after close ${(results.lifecycle.heapAfterCloseBytes / 1048576).toFixed(2)} MB, retained delta ${(results.lifecycle.retainedAfterCloseBytes / 1048576).toFixed(2)} MB`
  );
} else {
  console.log('Heap deltas skipped: run with --expose-gc to enable forced GC measurements');
}

if (JSON_PATH) {
  fs.mkdirSync(path.dirname(path.resolve(JSON_PATH)), { recursive: true });
  fs.writeFileSync(path.resolve(JSON_PATH), `${JSON.stringify(results, null, 2)}\n`, 'utf8');
  console.log(`JSON written to ${path.resolve(JSON_PATH)}`);
}
