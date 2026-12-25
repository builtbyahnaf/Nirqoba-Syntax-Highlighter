'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSymbolIndex } = require('../src/symbolIndex');
const {
  parseTypeRef,
  formatTypeRef,
  resolveLocalType,
  resolveSelf,
  resolveReceiverAt,
  resolveMember,
  memberListForResolution,
  describeType,
  describeProvenance,
  fieldTypeRef,
  signatureWithSubstitution,
  substituteTypeText,
  implTargetDescriptor
} = require('../src/typeResolver');
const { resolveLocalName } = require('../src/structure');

function offsetAt(text, needle, extra = 0, occurrence = 0) {
  let position = -1;
  for (let count = 0; count <= occurrence; count += 1) {
    position = text.indexOf(needle, position + 1);
  }
  assert.notEqual(position, -1, `missing needle: ${needle}`);
  return position + extra;
}

function tokenIndexAt(index, offset) {
  const tokenIndex = index.tokenIndexByStart.get(offset);
  assert.notEqual(tokenIndex, undefined, `no token at ${offset}`);
  return tokenIndex;
}

function receiverAt(index, text, needle, occurrence = 0, referenceOffset = undefined) {
  const offset = offsetAt(text, needle, 0, occurrence);
  return resolveReceiverAt(index, tokenIndexAt(index, offset), referenceOffset === undefined ? offset : referenceOffset);
}

function memberAt(index, text, needle, member, referenceOffset = undefined, occurrence = 0) {
  const resolution = receiverAt(index, text, needle, occurrence, referenceOffset);
  return { resolution, member: resolveMember(index, resolution, member) };
}

function bindingAt(text, name) {
  const declaration = text.indexOf(`let ${name}`);
  assert.notEqual(declaration, -1, `missing let binding: ${name}`);
  return declaration + 'let '.length;
}

test('parseTypeRef accepts only conservative single-identifier generic type references', () => {
  assert.deepEqual(parseTypeRef('Point'), { name: 'Point', args: [] });
  assert.deepEqual(parseTypeRef('Box<int>'), {
    name: 'Box',
    args: [{ name: 'int', args: [] }]
  });
  assert.deepEqual(parseTypeRef('Pair<Box<List<int>>, string>'), {
    name: 'Pair',
    args: [
      {
        name: 'Box',
        args: [{ name: 'List', args: [{ name: 'int', args: [] }] }]
      },
      { name: 'string', args: [] }
    ]
  });
  assert.equal(formatTypeRef(parseTypeRef('Pair<Box<int>, string>')), 'Pair<Box<int>, string>');

  assert.equal(parseTypeRef(''), undefined);
  assert.equal(parseTypeRef('   '), undefined);
  assert.equal(parseTypeRef('ptr int'), undefined);
  assert.equal(parseTypeRef('app.Point'), undefined);
  assert.equal(parseTypeRef('Box<int, >'), undefined);
  assert.equal(parseTypeRef('Box<>'), undefined);
  assert.equal(parseTypeRef('Box<int'), undefined);
  assert.equal(parseTypeRef('&Point'), undefined);
  assert.equal(parseTypeRef('fn(int) -> int'), undefined);
});

test('declared parameters and bindings retain confidence and provenance', () => {
  const text = [
    'module declared;',
    'struct Point { public int x; public int y; }',
    'struct Box<T> { public T value; }',
    'int function run(Point origin, Box<int> explicit) {',
    '    let Point declared = Point { x: 1, y: 2 };',
    '    var int count = 1;',
    '    let inferred = Point { x: 3, y: 4 };',
    '    return origin.x + declared.y + explicit.value + count + inferred.x;',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text);

  const parameter = resolveLocalName(index, 'origin', offsetAt(text, 'origin.x'));
  const parameterResolution = resolveLocalType(index, parameter, offsetAt(text, 'origin.x'));
  assert.equal(parameterResolution.typeRecord.name, 'Point');
  assert.equal(parameterResolution.declared, true);
  assert.equal(parameterResolution.confidence, 'declared');
  assert.equal(describeType(parameterResolution), 'Point');
  assert.equal(describeProvenance(parameterResolution), 'declared');
  assert.deepEqual(parameterResolution.provenance[0], {
    kind: 'declared',
    source: 'parameter',
    name: 'origin',
    offset: offsetAt(text, 'Point origin') + 'Point '.length,
    typeText: 'Point'
  });

  const declared = resolveLocalName(index, 'declared', offsetAt(text, 'declared.y'));
  const declaredResolution = resolveLocalType(index, declared, offsetAt(text, 'declared.y'));
  assert.equal(declaredResolution.typeRecord.name, 'Point');
  assert.equal(declaredResolution.declared, true);
  assert.deepEqual(declaredResolution.provenance[0], {
    kind: 'declared',
    source: 'let',
    name: 'declared',
    offset: offsetAt(text, 'Point declared') + 'Point '.length,
    typeText: 'Point'
  });

  const explicit = resolveLocalName(index, 'explicit', offsetAt(text, 'explicit.value'));
  const explicitResolution = resolveLocalType(index, explicit, offsetAt(text, 'explicit.value'));
  assert.equal(explicitResolution.typeRecord.name, 'Box');
  assert.deepEqual(
    [...explicitResolution.substitution.entries()].map(([name, ref]) => `${name}=${formatTypeRef(ref)}`),
    ['T=int']
  );
  assert.equal(describeType(explicitResolution), 'Box<int>');

  const count = resolveLocalName(index, 'count', offsetAt(text, 'count +'));
  const countResolution = resolveLocalType(index, count, offsetAt(text, 'count +'));
  assert.equal(countResolution.typeRecord, undefined);
  assert.equal(describeType(countResolution), 'int');
  assert.equal(memberListForResolution(index, countResolution).length, 0);
});

test('unannotated locals are inferred only from unambiguous direct initialization', () => {
  const text = [
    'module inferred;',
    'struct Point { public int x; }',
    'struct Box<T> { public T value; }',
    'int function make() { return 1; }',
    'int function run() {',
    '    let literal = Point { x: 1 };',
    '    let boxed = Box<int> { value: 2 };',
    '    let fromCall = make();',
    '    let fromField = literal.x;',
    '    let fromCast = 1 as Point;',
    '    let fromNull = nullptr;',
    '    let grouped = (Point { x: 3 });',
    '    return literal.x + boxed.value;',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text);

  const literalResolution = receiverAt(index, text, 'literal.x');
  assert.equal(literalResolution.typeRecord.name, 'Point');
  assert.equal(literalResolution.declared, false);
  assert.equal(literalResolution.confidence, 'inferred');
  assert.equal(describeType(literalResolution), 'Point');
  assert.equal(describeProvenance(literalResolution), 'inferred from struct literal');
  assert.equal(literalResolution.provenance[0].source, 'struct-literal');
  assert.equal(literalResolution.provenance[0].initializerOffset, offsetAt(text, 'Point { x: 1 }') + 'Point '.length);
  assert.equal(resolveMember(index, literalResolution, 'x').record.name, 'x');

  const boxedResolution = receiverAt(index, text, 'boxed.value');
  assert.equal(boxedResolution.typeRecord.name, 'Box');
  assert.equal(describeType(boxedResolution), 'Box<int>');
  assert.equal(describeProvenance(boxedResolution), 'inferred from struct literal');
  const valueMember = resolveMember(index, boxedResolution, 'value');
  assert.equal(valueMember.record.name, 'value');
  assert.equal(formatTypeRef(valueMember.substitution.get('T')), 'int');

  for (const name of ['fromCall', 'fromField', 'fromCast', 'fromNull', 'grouped']) {
    const offset = bindingAt(text, name) + name.length;
    const local = resolveLocalName(index, name, offset);
    const resolution = resolveLocalType(index, local, offset);
    assert.equal(resolution, undefined, `${name} must not be inferred`);
  }
});

test('local aliases follow direct bindings and cycles resolve without inventing types', () => {
  const text = [
    'module aliases;',
    'struct Point { public int x; }',
    'struct Box<T> { public T value; }',
    'int function run(Point source, Box<int> boxed) {',
    '    let direct = source;',
    '    let chained = direct;',
    '    let flattened = chained;',
    '    let fromBox = boxed;',
    '    var cycle = cycle;',
    '    let a = b;',
    '    let b = a;',
    '    return flattened.x + fromBox.value;',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text);

  const flattened = receiverAt(index, text, 'flattened.x');
  assert.equal(flattened.typeRecord.name, 'Point');
  assert.equal(flattened.declared, false);
  assert.equal(flattened.confidence, 'inferred');
  assert.equal(describeProvenance(flattened), 'inferred from `chained`');
  assert.equal(flattened.provenance.at(-1).source, 'local-alias');
  assert.equal(flattened.provenance.at(-1).from, 'chained');

  const boxed = receiverAt(index, text, 'fromBox.value');
  assert.equal(boxed.typeRecord.name, 'Box');
  assert.deepEqual(
    [...boxed.substitution.entries()].map(([name, ref]) => `${name}=${formatTypeRef(ref)}`),
    ['T=int']
  );
  assert.equal(describeProvenance(boxed), 'inferred from `boxed`');

  const selfCycle = resolveLocalName(index, 'cycle', offsetAt(text, 'cycle = cycle') + 8);
  assert.equal(resolveLocalType(index, selfCycle, offsetAt(text, 'cycle = cycle')), undefined);
  const aLocal = resolveLocalName(index, 'a', offsetAt(text, 'let a = b;') + 4);
  assert.equal(resolveLocalType(index, aLocal, offsetAt(text, 'let a = b;') + 4), undefined);

  const cycleUse = offsetAt(text, 'cycle = cycle;') + 8;
  assert.equal(receiverAt(index, text, 'cycle;')?.typeRecord, undefined);
  const bAtCycle = resolveLocalName(index, 'b', text.indexOf('let b = a;') + 'let b = a;'.length);
  assert.ok(bAtCycle);
  assert.equal(resolveLocalType(index, bAtCycle, cycleUse), undefined);
  assert.equal(resolveLocalName(index, 'b', offsetAt(text, 'let a = b;') + 'let a = '.length), undefined);
  const aAtCycle = resolveLocalName(index, 'a', offsetAt(text, 'let b = a;') + 'let b = '.length);
  assert.ok(aAtCycle);
  assert.equal(resolveLocalType(index, aAtCycle, cycleUse), undefined);
});

test('shadowing and nested scopes select the nearest provable binding', () => {
  const text = [
    'module shadow;',
    'struct Point { public int x; }',
    'struct Other { public int x; }',
    'int function run(Point outer) {',
    '    let Other other = Other { x: 2 };',
    '    {',
    '        let Other outer = other;',
    '        let int inner = outer.x;',
    '    }',
    '    let int after = outer.x;',
    '    let int Point = 1;',
    '    let int blocked = Point.x;',
    '    return after;',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text);

  const inner = memberAt(index, text, 'outer.x', 'x', text.indexOf('inner = ') + 'inner = '.length);
  assert.equal(inner.resolution.typeRecord.name, 'Other');
  assert.equal(inner.member.record.parent.name, 'Other');

  const afterOffset = text.indexOf('after = ') + 'after = '.length;
  const afterResolution = resolveReceiverAt(index, tokenIndexAt(index, offsetAt(text, 'outer.x', 0, 1)), afterOffset);
  assert.equal(afterResolution.typeRecord.name, 'Point');
  assert.equal(resolveMember(index, afterResolution, 'x').record.parent.name, 'Point');

  const blocked = receiverAt(index, text, 'Point.x');
  assert.ok(blocked);
  assert.equal(blocked.typeRecord, undefined);
  assert.equal(resolveMember(index, blocked, 'x'), undefined);
});

test('field chains resolve declared field types with substitution', () => {
  const text = [
    'module chains;',
    'struct Point { public int x; }',
    'struct Holder<T> { public T item; }',
    'struct Outer { public Holder<Point> holder; public Point point; }',
    'int function run(Outer outer) {',
    '    let int a = outer.point.x;',
    '    let int b = outer.holder.item.x;',
    '    return a + b;',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text);

  const point = receiverAt(index, text, 'point.x', 0);
  assert.equal(point.typeRecord.name, 'Point');
  assert.equal(describeProvenance(point), 'declared');
  assert.equal(point.provenance.at(-1).source, 'field-type');
  assert.equal(resolveMember(index, point, 'x').record.parent.name, 'Point');

  const holder = receiverAt(index, text, 'holder.item');
  assert.equal(holder.typeRecord.name, 'Holder');
  assert.equal(describeType(holder), 'Holder<Point>');
  const item = resolveMember(index, holder, 'item');
  assert.equal(item.record.kind, 'field');

  const nested = receiverAt(index, text, 'item.x');
  assert.equal(nested.typeRecord.name, 'Point');
  assert.equal(resolveMember(index, nested, 'x').record.parent.name, 'Point');

  const outer = resolveLocalName(index, 'outer', offsetAt(text, 'Outer outer') + 6);
  const outerPointField = index.records.find((record) => record.name === 'point' && record.kind === 'field');
  assert.equal(formatTypeRef(fieldTypeRef(index, outerPointField)), 'Point');
  assert.equal(resolveMember(index, resolveLocalType(index, outer, offsetAt(text, 'outer.point')), 'holder').record.classification, undefined);
});

test('interface impl headers attach methods to their target for typed and self receivers', () => {
  const text = [
    'module impls;',
    'interface Sized { int function size(); }',
    'struct Box<T> { public T value; public int count; }',
    'impl<T> Sized for Box<T> {',
    '    public T function fetch(T seed) { return self.value; }',
    '    public int function size() { return self.count; }',
    '}',
    'int function run(Box<int> explicit) {',
    '    let implicit = Box<int> { value: 7, count: 2 };',
    '    let int a = explicit.size();',
    '    let int b = implicit.fetch(1);',
    '    return a + b;',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text);

  const impl = index.records.find((record) => record.kind === 'impl');
  assert.equal(impl.name, 'Sized for Box<T>');
  const descriptor = implTargetDescriptor(index, impl);
  assert.equal(descriptor.targetRecord.name, 'Box');
  assert.deepEqual([...descriptor.implGenerics], ['T']);
  assert.equal(descriptor.targetRef.name, 'Box');

  const explicit = receiverAt(index, text, 'explicit.size');
  assert.equal(explicit.typeRecord.name, 'Box');
  const size = resolveMember(index, explicit, 'size');
  assert.equal(size.record.parent, impl);
  assert.equal(formatTypeRef(size.substitution.get('T')), 'int');
  assert.equal(
    signatureWithSubstitution(index, size.record, size.substitution).label,
    'public int function size()'
  );

  const implicit = receiverAt(index, text, 'implicit.fetch');
  const fetch = resolveMember(index, implicit, 'fetch');
  assert.equal(fetch.record.parent, impl);
  assert.equal(
    signatureWithSubstitution(index, fetch.record, fetch.substitution).label,
    'public int function fetch(int seed)'
  );
  assert.deepEqual(
    signatureWithSubstitution(index, fetch.record, fetch.substitution).parameters.map((parameter) => parameter.label),
    ['int seed']
  );

  const selfValue = resolveReceiverAt(index, tokenIndexAt(index, offsetAt(text, 'self.value')), offsetAt(text, 'self.value'));
  assert.equal(selfValue.typeRecord.name, 'Box');
  assert.equal(describeType(selfValue), 'Box<T>');
  assert.equal(describeProvenance(selfValue), 'enclosing type');
  assert.equal(resolveMember(index, selfValue, 'value').record.name, 'value');

  const selfOffset = offsetAt(text, 'self.count');
  const selfResolution = resolveSelf(index, selfOffset);
  const members = memberListForResolution(index, selfResolution).map(
    (entry) => `${entry.record.name}:${entry.record.kind}`
  );
  assert.deepEqual(members, ['fetch:method', 'size:method', 'value:field', 'count:field']);
});

test('generic impl headers require structurally matching type arguments', () => {
  const text = [
    'module generic_impls;',
    'interface PairLike { int function pair(); }',
    'struct Box<T> { public T value; }',
    'impl<U> PairLike for Box<U> { public int function pair() { return 1; } }',
    'struct Holder { public Box<int> boxed; }',
    'int function run(Box<int> ints, Box<string> strings, Holder holder) {',
    '    let int a = ints.pair();',
    '    let int b = strings.pair();',
    '    let int c = holder.boxed.pair();',
    '    return a + b + c;',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text);

  const ints = receiverAt(index, text, 'ints.pair');
  const pairInts = resolveMember(index, ints, 'pair');
  assert.equal(pairInts.record.name, 'pair');
  assert.equal(formatTypeRef(pairInts.substitution.get('U')), 'int');

  const strings = receiverAt(index, text, 'strings.pair');
  const pairStrings = resolveMember(index, strings, 'pair');
  assert.equal(pairStrings.record.name, 'pair');
  assert.equal(formatTypeRef(pairStrings.substitution.get('U')), 'string');

  const holder = receiverAt(index, text, 'boxed.pair');
  assert.equal(holder.typeRecord.name, 'Box');
  assert.equal(describeType(holder), 'Box<int>');
  assert.equal(resolveMember(index, holder, 'pair').record.name, 'pair');
});

test('generic type aliases substitute target parameters before member lookup', () => {
  const text = [
    'module alias_generics;',
    'interface Sized { int function size(); }',
    'struct Box<T> { public T value; }',
    'type Pair<T> = Box<T>;',
    'impl<T> Sized for Box<T> { public int function size() { return 1; } public T function fetch() { return self.value; } }',
    'int function run(Pair<int> aliased) {',
    '    let int a = aliased.value;',
    '    let int b = aliased.fetch();',
    '    return a + b;',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text);

  const aliased = receiverAt(index, text, 'aliased.value');
  assert.equal(aliased.typeRecord.name, 'Box');
  assert.equal(describeType(aliased), 'Pair<int>');
  assert.equal(aliased.aliasPath[0].name, 'Pair');
  assert.deepEqual(
    [...aliased.substitution.entries()].map(([name, ref]) => `${name}=${formatTypeRef(ref)}`),
    ['T=int']
  );
  const fetch = resolveMember(index, aliased, 'fetch');
  assert.equal(
    signatureWithSubstitution(index, fetch.record, fetch.substitution).label,
    'public int function fetch()'
  );

  const cyclic = [
    'module cyclic;',
    'type A = B;',
    'type B = A;',
    'int function run(A value) {',
    '    let int x = value.missing;',
    '    return x;',
    '}'
  ].join('\n');
  const cyclicIndex = buildSymbolIndex(cyclic);
  const unresolved = receiverAt(cyclicIndex, cyclic, 'value.missing');
  assert.equal(unresolved?.typeRecord, undefined);
  assert.equal(resolveMember(cyclicIndex, unresolved, 'missing'), undefined);
});

test('duplicate and ambiguous implicit impl members are excluded conservatively', () => {
  const text = [
    'module ambiguous_impls;',
    'interface Sized { int function size(); }',
    'struct Box<T> { public int value; }',
    'impl<T> Sized for Box<T> { public int function size() { return 1; } }',
    'impl Sized for Box<int> { public int function size() { return 2; } }',
    'int function run(Box<int> ints, Box<string> strings) {',
    '    let int a = ints.size();',
    '    let int b = strings.size();',
    '    return a + b;',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text);

  const ints = receiverAt(index, text, 'ints.size');
  assert.equal(resolveMember(index, ints, 'size'), undefined);
  assert.equal(memberListForResolution(index, ints).some((entry) => entry.record.name === 'size'), false);

  const strings = receiverAt(index, text, 'strings.size');
  assert.equal(resolveMember(index, strings, 'size').record.name, 'size');
});

test('self members prefer the enclosing impl method over an identically named target member', () => {
  const text = [
    'module self_priority;',
    'interface Show { string function show(); }',
    'struct Box { public int value; public int function show() { return 1; } }',
    'impl Show for Box {',
    '    public string function show() {',
    '        return "box";',
    '    }',
    '    public string function call() {',
    '        return self.show();',
    '    }',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text);

  const selfOffset = offsetAt(text, 'self.show');
  const resolution = resolveSelf(index, selfOffset);
  const show = resolveMember(index, resolution, 'show');
  assert.equal(show.record.parent.kind, 'impl');
  assert.equal(show.record.kind, 'method');

  const boxLocalSource = text.replace(
    '    public string function call() {',
    '    public string function call(Box local) { return local.show(); }\n    public string function unused() {'
  );
  const localIndex = buildSymbolIndex(boxLocalSource);
  const local = receiverAt(localIndex, boxLocalSource, 'local.show');
  const ambiguous = resolveMember(localIndex, local, 'show');
  assert.equal(ambiguous, undefined, 'impl and target duplicate member names stay ambiguous');
});

test('unsupported and malformed impls never invent members or crash', () => {
  const text = [
    'module conservative_impls;',
    'interface Sized { int function size(); }',
    'struct Box<T> { public T value; }',
    'impl Sized {',
    '    int function size() { return 1; }',
    '}',
    'impl<T> Sized for Box<T {',
    '    int function size() { return 2; }',
    '}',
    'impl for Box<int> {',
    '    int function size() { return 3; }',
    '}',
    'impl Sized for ptr int {',
    '    int function size() { return 4; }',
    '}',
    'int function run(Box<int> explicit) {',
    '    let int a = explicit.size();',
    '    return a + explicit.value;',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text);
  const explicit = receiverAt(index, text, 'explicit.size');
  assert.equal(explicit.typeRecord.name, 'Box');
  assert.equal(resolveMember(index, explicit, 'size'), undefined);
  assert.equal(resolveMember(index, explicit, 'value').record.name, 'value');

  for (const record of index.records.filter((candidate) => candidate.kind === 'impl')) {
    const descriptor = implTargetDescriptor(index, record);
    if (descriptor) {
      assert.equal(descriptor.targetRecord.kind === 'struct' || descriptor.targetRecord.kind === 'class' ||
        descriptor.targetRecord.kind === 'interface' || descriptor.targetRecord.kind === 'enum' ||
        descriptor.targetRecord.kind === 'type', true);
    }
  }

  for (const source of ['', 'impl', 'impl<T> for', 'struct Box<T> { public T value;', 'let int x = self.']) {
    const brokenIndex = buildSymbolIndex(source);
    assert.doesNotThrow(() => resolveReceiverAt(brokenIndex, 0, 0));
    assert.doesNotThrow(() => resolveSelf(brokenIndex, 0));
  }
});

test('type text substitution and signature rendering stay deterministic', () => {
  const substitution = new Map([
    ['T', parseTypeRef('Box<int>')],
    ['U', parseTypeRef('string')]
  ]);
  assert.equal(substituteTypeText('U function map(T input) -> U', substitution), 'string function map(Box<int> input) -> string');
  assert.equal(substituteTypeText('plain text', new Map()), 'plain text');

  const text = [
    'module sig;',
    'struct Envelope<T> { public T value; public T function convert(T input, int scale) { return input; } }',
    'int function run(Envelope<int> item) {',
    '    let int n = item.convert(1, 2);',
    '    return n;',
    '}'
  ].join('\n');
  const index = buildSymbolIndex(text);
  const item = receiverAt(index, text, 'item.convert');
  const convert = resolveMember(index, item, 'convert');
  const signature = signatureWithSubstitution(index, convert.record, convert.substitution);
  assert.equal(signature.label, 'public int function convert(int input, int scale)');
  assert.deepEqual(signature.parameters.map((parameter) => parameter.label), ['int input', 'int scale']);
  assert.equal(signature.documentation, undefined);
});
