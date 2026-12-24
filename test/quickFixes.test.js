'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { buildSymbolIndex } = require('../src/symbolIndex');
const { analyze, diagnoseIndex } = require('../src/diagnostics');
const {
  buildQuickFixes,
  computeLineStarts,
  positionAtOffset,
  offsetAtPosition
} = require('../src/quickFixes');

function offsetForPosition(text, position) {
  let line = 0;
  let offset = 0;
  while (line < position.line && offset < text.length) {
    if (text.charCodeAt(offset) === 10) {
      line += 1;
    }
    offset += 1;
  }
  return Math.min(offset + position.character, text.length);
}

function applyEdits(text, edits) {
  const resolved = edits
    .map((edit) => ({
      start: offsetForPosition(text, edit.range.start),
      end: offsetForPosition(text, edit.range.end),
      newText: edit.newText
    }))
    .sort((left, right) => right.start - left.start);
  let result = text;
  for (const edit of resolved) {
    assert.ok(edit.start <= edit.end, 'edit range must be ordered');
    result = result.slice(0, edit.start) + edit.newText + result.slice(edit.end);
  }
  return result;
}

function fixesFor(text) {
  const index = buildSymbolIndex(text);
  const diagnostics = diagnoseIndex(index);
  return { index, diagnostics, fixes: buildQuickFixes(index, diagnostics) };
}

function singleFix(text, code) {
  const { diagnostics, fixes } = fixesFor(text);
  assert.deepEqual(diagnostics.map((diagnostic) => diagnostic.code), [code]);
  assert.equal(fixes.length, 1);
  return { diagnostic: diagnostics[0], fix: fixes[0] };
}

test('quick fixes remove duplicate and conflicting visibility modifiers exactly', () => {
  const duplicateText = 'module app;\npublic public int function value() { return 1; }';
  const duplicate = singleFix(duplicateText, 'NRQ1009');
  assert.equal(duplicate.fix.title, "Remove duplicate visibility modifier 'public'");
  assert.equal(
    applyEdits(duplicateText, duplicate.fix.edits),
    'module app;\npublic int function value() { return 1; }'
  );
  assert.deepEqual(duplicate.fix.edits[0].range, {
    start: { line: 1, character: 7 },
    end: { line: 1, character: 14 }
  });

  const conflictText = 'module app;\nprivate public int function value() { return 1; }';
  const conflict = singleFix(conflictText, 'NRQ1008');
  assert.equal(conflict.fix.title, "Remove conflicting visibility modifier 'public'");
  assert.equal(
    applyEdits(conflictText, conflict.fix.edits),
    'module app;\nprivate int function value() { return 1; }'
  );

  const multiline = 'module app;\npublic\npublic int function value() { return 1; }';
  const multilineFix = singleFix(multiline, 'NRQ1009');
  assert.equal(
    applyEdits(multiline, multilineFix.fix.edits),
    'module app;\npublic\nint function value() { return 1; }'
  );
});

test('quick fixes remove visibility modifiers used in disallowed positions', () => {
  const cases = [
    [
      'module app;\nvoid function f() {\n    public let int x = 0;\n}',
      'module app;\nvoid function f() {\n    let int x = 0;\n}'
    ],
    [
      'module app;\nenum E {\n    public A,\n    B\n}',
      'module app;\nenum E {\n    A,\n    B\n}'
    ],
    [
      'module app;\ninterface I {\n    public int function f();\n}',
      'module app;\ninterface I {\n    int function f();\n}'
    ],
    [
      'module app;\nstruct S { public int x; }\npublic impl I for S { }',
      'module app;\nstruct S { public int x; }\nimpl I for S { }'
    ],
    [
      'module app;\nvoid function f() {\n    protected int local = 0;\n}',
      'module app;\nvoid function f() {\n    int local = 0;\n}'
    ]
  ];

  for (const [text, expected] of cases) {
    const { diagnostic, fix } = singleFix(text, 'NRQ2014');
    const token = text.slice(
      offsetForPosition(text, diagnostic.range.start),
      offsetForPosition(text, diagnostic.range.end)
    );
    assert.equal(fix.title, `Remove visibility modifier '${token}'`);
    assert.equal(applyEdits(text, fix.edits), expected);
  }
});

test('quick fixes remove unexpected commas from parameter lists', () => {
  const trailing = 'module app;\nint function f(int a,) { return a; }';
  const trailingFix = singleFix(trailing, 'NRQ1012');
  assert.equal(trailingFix.fix.title, "Remove unexpected ','");
  assert.equal(
    applyEdits(trailing, trailingFix.fix.edits),
    'module app;\nint function f(int a) { return a; }'
  );

  const leading = 'module app;\nint function f(, int a) { return a; }';
  const leadingFix = singleFix(leading, 'NRQ1012');
  assert.equal(
    applyEdits(leading, leadingFix.fix.edits),
    'module app;\nint function f(int a) { return a; }'
  );

  const middle = 'module app;\nint function f(int a, , int b) { return a; }';
  const middleFix = singleFix(middle, 'NRQ1012');
  assert.equal(
    applyEdits(middle, middleFix.fix.edits),
    'module app;\nint function f(int a, int b) { return a; }'
  );
});

test('quick fixes insert missing parameter lists after the name or generics', () => {
  const plain = 'module app;\nint function missing { return 1; }';
  const plainFix = singleFix(plain, 'NRQ1012');
  assert.equal(plainFix.fix.title, "Add missing parameter list '()'");
  assert.deepEqual(plainFix.fix.edits[0].range, {
    start: { line: 1, character: 20 },
    end: { line: 1, character: 20 }
  });
  const fixedPlain = applyEdits(plain, plainFix.fix.edits);
  assert.equal(fixedPlain, 'module app;\nint function missing() { return 1; }');
  assert.deepEqual(
    analyze(fixedPlain).map((diagnostic) => diagnostic.code),
    []
  );

  const generic = 'module app;\nint function generic<T> { return 0; }';
  const genericFix = singleFix(generic, 'NRQ1012');
  const fixedGeneric = applyEdits(generic, genericFix.fix.edits);
  assert.equal(fixedGeneric, 'module app;\nint function generic<T>() { return 0; }');
  assert.deepEqual(analyze(fixedGeneric), []);
});

test("quick fixes move register before let or var when directly adjacent", () => {
  const varText = 'module app;\nint function main() {\n    var register int i = 0;\n    return i;\n}';
  const varFix = singleFix(varText, 'NRQ1014');
  assert.equal(varFix.fix.title, "Move 'register' before 'var'");
  assert.equal(
    applyEdits(varText, varFix.fix.edits),
    'module app;\nint function main() {\n    register var int i = 0;\n    return i;\n}'
  );

  const letText = 'module app;\nint function main() {\n    let register int base = 1;\n    return base;\n}';
  const letFix = singleFix(letText, 'NRQ1014');
  assert.equal(letFix.fix.title, "Move 'register' before 'let'");
  assert.equal(
    applyEdits(letText, letFix.fix.edits),
    'module app;\nint function main() {\n    register let int base = 1;\n    return base;\n}'
  );

  const tabText = 'module app;\nint function main() {\n\tvar\tregister int i = 0;\n\treturn i;\n}';
  const tabFix = singleFix(tabText, 'NRQ1014');
  assert.equal(
    applyEdits(tabText, tabFix.fix.edits),
    'module app;\nint function main() {\n\tregister\tvar int i = 0;\n\treturn i;\n}'
  );

  for (const ambiguous of [
    'module app;\nint function main() {\n    var /* keep */ register int i = 0;\n    return i;\n}',
    'module app;\nint function main() {\n    var\n    register int i = 0;\n    return i;\n}'
  ]) {
    const { diagnostics, fixes } = fixesFor(ambiguous);
    assert.deepEqual(diagnostics.map((diagnostic) => diagnostic.code), ['NRQ1014']);
    assert.deepEqual(fixes, []);
  }
});

test('quick fixes remove later conflicting ownership qualifiers', () => {
  const sharedText = 'module app;\nowned shared ptr int p = nullptr;';
  const sharedFix = singleFix(sharedText, 'NRQ1017');
  assert.equal(sharedFix.fix.title, "Remove conflicting ownership qualifier 'shared'");
  assert.equal(applyEdits(sharedText, sharedFix.fix.edits), 'module app;\nowned ptr int p = nullptr;');

  const afterPointer = 'module app;\nowned ptr shared Node p = nullptr;';
  const pointerFix = singleFix(afterPointer, 'NRQ1017');
  assert.equal(pointerFix.fix.title, "Remove conflicting ownership qualifier 'shared'");
  assert.equal(
    applyEdits(afterPointer, pointerFix.fix.edits),
    'module app;\nowned ptr Node p = nullptr;'
  );
});

test('quick fixes replace trait only when its body is signature-only', () => {
  const signatureOnly = [
    'module app;',
    'trait Named {',
    '    string function name();',
    '    int function size<T>(T value);',
    '}'
  ].join('\n');
  const traitFix = singleFix(signatureOnly, 'NRQ1007');
  assert.equal(traitFix.fix.title, "Replace 'trait' with 'interface'");
  const fixed = applyEdits(signatureOnly, traitFix.fix.edits);
  assert.equal(fixed, signatureOnly.replace('trait', 'interface'));

  for (const ambiguous of [
    'module app;\ntrait Named {\n    string function name() { return 1; }\n}',
    'module app;\ntrait Named {\n    int value;\n}',
    'module app;\ntrait Named;',
    'module app;\nint function main() { let x = trait; return 0; }'
  ]) {
    const { diagnostics, fixes } = fixesFor(ambiguous);
    assert.deepEqual(diagnostics.map((diagnostic) => diagnostic.code), ['NRQ1007']);
    assert.deepEqual(fixes, []);
  }
});

test('quick fixes skip unsupported diagnostics and accept diagnostic code objects', () => {
  const unsupported = [
    ['module app;\nint function dup() { return 1; }\nint function dup() { return 2; }', 'NRQ2001'],
    ['module app;\nstruct Box<T { public int x; }', 'NRQ1006'],
    ['module app;\nint function main(int argc) { return 0; }', 'NRQ2021']
  ];
  for (const [text, code] of unsupported) {
    const { diagnostics, fixes } = fixesFor(text);
    assert.ok(diagnostics.some((diagnostic) => diagnostic.code === code));
    assert.deepEqual(fixes, []);
  }

  const text = 'module app;\npublic public int function value() { return 1; }';
  const index = buildSymbolIndex(text);
  const diagnostics = diagnoseIndex(index).map((diagnostic) => ({
    ...diagnostic,
    code: { value: diagnostic.code }
  }));
  const fixes = buildQuickFixes(index, diagnostics);
  assert.equal(fixes.length, 1);
  assert.equal(fixes[0].title, "Remove duplicate visibility modifier 'public'");
});

test('quick fixes handle overlapping diagnostics and adjacent edits deterministically', () => {
  const overlapText = 'module app;\nowned borrow;';
  const overlay = fixesFor(overlapText);
  assert.deepEqual(
    overlay.diagnostics.map((diagnostic) => diagnostic.code),
    ['NRQ1016', 'NRQ1017']
  );
  assert.deepEqual(overlay.diagnostics[0].range, overlay.diagnostics[1].range);
  assert.equal(overlay.fixes.length, 1);
  assert.equal(overlay.fixes[0].code, 'NRQ1017');
  assert.equal(applyEdits(overlapText, overlay.fixes[0].edits), 'module app;\nowned;');

  const duplicateDiagnostics = buildQuickFixes(overlay.index, [
    overlay.diagnostics[1],
    overlay.diagnostics[1],
    overlay.diagnostics[1]
  ]);
  assert.equal(duplicateDiagnostics.length, 1);
  assert.equal(duplicateDiagnostics[0].title, "Remove conflicting ownership qualifier 'borrow'");

  const adjacentText = 'module app;\nint function pair(int first, , , int second) { return first; }';
  const adjacent = fixesFor(adjacentText);
  assert.deepEqual(
    adjacent.diagnostics.map((diagnostic) => diagnostic.code),
    ['NRQ1012', 'NRQ1012']
  );
  assert.equal(adjacent.fixes.length, 2);
  assert.deepEqual(
    adjacent.fixes.map((fix) => fix.title),
    ["Remove unexpected ','", "Remove unexpected ','"]
  );
  const combined = applyEdits(
    adjacentText,
    adjacent.fixes.flatMap((fix) => fix.edits)
  );
  assert.equal(
    combined,
    'module app;\nint function pair(int first, int second) { return first; }'
  );
  assert.deepEqual(analyze(combined), []);

  const mixedText = [
    'module app;',
    'int function dup() { return 1; }',
    'int function dup() { return 2; }',
    'public public int function value() { return 1; }'
  ].join('\n');
  const mixed = fixesFor(mixedText);
  assert.deepEqual(
    mixed.diagnostics.map((diagnostic) => diagnostic.code),
    ['NRQ2001', 'NRQ1009']
  );
  assert.equal(mixed.fixes.length, 1);
  assert.equal(mixed.fixes[0].code, 'NRQ1009');
});

test('quick fixes respect nested scopes and multiline declarations', () => {
  const nestedText = [
    'module app;',
    'void function outer() {',
    '    void function inner() {',
    '        public let int hidden = 1;',
    '    }',
    '    protected int visible = 2;',
    '}'
  ].join('\n');
  const nested = fixesFor(nestedText);
  assert.deepEqual(
    nested.diagnostics.map((diagnostic) => diagnostic.code),
    ['NRQ2014', 'NRQ2014']
  );
  assert.equal(nested.fixes.length, 2);
  const nestedFixed = applyEdits(
    nestedText,
    nested.fixes.flatMap((fix) => fix.edits)
  );
  assert.equal(
    nestedFixed,
    [
      'module app;',
      'void function outer() {',
      '    void function inner() {',
      '        let int hidden = 1;',
      '    }',
      '    int visible = 2;',
      '}'
    ].join('\n')
  );
  assert.deepEqual(analyze(nestedFixed), []);

  const multilineParams = [
    'module app;',
    'int function multi(',
    '    ,',
    '    int first',
    ') { return first; }'
  ].join('\n');
  const paramFix = singleFix(multilineParams, 'NRQ1012');
  assert.equal(paramFix.diagnostic.range.start.line, 2);
  assert.equal(
    applyEdits(multilineParams, paramFix.fix.edits),
    [
      'module app;',
      'int function multi(',
      '   ',
      '    int first',
      ') { return first; }'
    ].join('\n')
  );
  assert.deepEqual(
    analyze(applyEdits(multilineParams, paramFix.fix.edits)),
    []
  );

  const multilineVisibility = [
    'module app;',
    'public',
    '',
    'public int function value() { return 1; }'
  ].join('\n');
  const visibilityFix = singleFix(multilineVisibility, 'NRQ1009');
  assert.equal(visibilityFix.diagnostic.range.start.line, 3);
  assert.equal(
    applyEdits(multilineVisibility, visibilityFix.fix.edits),
    ['module app;', 'public', '', 'int function value() { return 1; }'].join('\n')
  );

  const multilineTrait = [
    'module app;',
    'trait Named<',
    '    T',
    '> {',
    '    string function name(',
    '        T value',
    '    );',
    '}'
  ].join('\n');
  const traitFix = singleFix(multilineTrait, 'NRQ1007');
  assert.equal(traitFix.fix.title, "Replace 'trait' with 'interface'");
  const traitFixed = applyEdits(multilineTrait, traitFix.fix.edits);
  assert.equal(traitFixed, multilineTrait.replace('trait', 'interface'));
  assert.deepEqual(analyze(traitFixed), []);
});

test('quick fixes ignore keywords in comments and strings', () => {
  const inertText = [
    'module app;',
    '// public public int function value() { return 1; }',
    'const string TEXT = "public public trait T { string function name(); }";',
    'void function f() {',
    '    /* register let int x = 1; */',
    '    let string comment_like = "var register int y = 0;";',
    '    /* owned shared ptr int p = nullptr; */',
    '}'
  ].join('\n');
  const inert = fixesFor(inertText);
  assert.deepEqual(inert.diagnostics, []);
  assert.deepEqual(inert.fixes, []);

  const commentAdjacent = [
    'module app;',
    'public /* keep */ public int function value() { return 1; }'
  ].join('\n');
  const commentFix = singleFix(commentAdjacent, 'NRQ1009');
  assert.equal(commentFix.diagnostic.range.start.character, 18);
  assert.equal(
    applyEdits(commentAdjacent, commentFix.fix.edits),
    'module app;\npublic /* keep */ int function value() { return 1; }'
  );

  const commentKeepsRegisterAmbiguous =
    'module app;\nint function main() {\n    var /* keep */ register int i = 0;\n    return i;\n}';
  const ambiguous = fixesFor(commentKeepsRegisterAmbiguous);
  assert.deepEqual(ambiguous.diagnostics.map((diagnostic) => diagnostic.code), ['NRQ1014']);
  assert.deepEqual(ambiguous.fixes, []);
});

test('line-start offset mapping and CRLF quick-fix edits stay exact', () => {
  assert.deepEqual(computeLineStarts(''), [0]);
  const mixed = 'a\r\nb\n\nc';
  const starts = computeLineStarts(mixed);
  assert.deepEqual(starts, [0, 3, 5, 6]);
  for (let offset = 0; offset <= mixed.length; offset += 1) {
    const position = positionAtOffset(starts, offset);
    assert.equal(offsetAtPosition(mixed, position), offset);
  }
  assert.deepEqual(positionAtOffset(starts, mixed.length), { line: 3, character: 1 });
  assert.equal(offsetAtPosition(mixed, { line: 0, character: 99 }), mixed.length);
  assert.equal(offsetAtPosition(mixed, { line: 99, character: 0 }), mixed.length);
  assert.equal(offsetAtPosition('', { line: 4, character: 2 }), 0);

  const crlfText =
    'module app;\r\npublic public int function value() {\r\n    return 1;\r\n}';
  const crlf = singleFix(crlfText, 'NRQ1009');
  assert.equal(
    applyEdits(crlfText, crlf.fix.edits),
    'module app;\r\npublic int function value() {\r\n    return 1;\r\n}'
  );

  const emptyIndex = buildSymbolIndex('module app;\nint function main() { return 0; }');
  assert.deepEqual(buildQuickFixes(emptyIndex, []), []);
  assert.deepEqual(buildQuickFixes(emptyIndex, undefined), []);
});

test('quick fixes stay exact on large diagnostic-heavy documents', () => {
  const units = 120;
  const parts = ['module app;'];
  for (let index = 0; index < units; index += 1) {
    parts.push(`public public int function value_${index}() { return ${index}; }`);
    parts.push(`int function pair_${index}(int first, , int second) { return first; }`);
  }
  const text = parts.join('\n');
  const { diagnostics, fixes } = fixesFor(text);
  assert.equal(diagnostics.length, units * 2);
  assert.equal(fixes.length, units * 2);
  assert.equal(fixes[0].code, 'NRQ1009');
  assert.equal(fixes.at(-1).code, 'NRQ1012');

  const fixed = applyEdits(text, fixes.flatMap((fix) => fix.edits));
  const expected = parts
    .map((line) =>
      line
        .replace('public public', 'public')
        .replace('int first, , int second', 'int first, int second')
    )
    .join('\n');
  assert.equal(fixed, expected);
  assert.deepEqual(analyze(fixed), []);
  assert.deepEqual(buildQuickFixes(buildSymbolIndex(fixed), analyze(fixed)), []);
});

test('repeated duplicate visibility fixes converge to clean source', () => {
  let text = 'module app;\npublic public public int function value() { return 1; }';
  const rounds = [];
  for (let count = 0; count < 4; count += 1) {
    const index = buildSymbolIndex(text);
    const diagnostics = diagnoseIndex(index);
    const fixes = buildQuickFixes(index, diagnostics);
    if (diagnostics.length === 0) {
      break;
    }
    assert.deepEqual(diagnostics.map((diagnostic) => diagnostic.code), ['NRQ1009']);
    assert.equal(fixes.length, 1);
    rounds.push(fixes[0].title);
    text = applyEdits(text, fixes[0].edits);
  }
  assert.equal(rounds.length, 2);
  assert.equal(text, 'module app;\npublic int function value() { return 1; }');
  assert.deepEqual(analyze(text), []);
});
