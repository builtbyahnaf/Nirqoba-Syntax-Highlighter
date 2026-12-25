'use strict';

/**
 * Conservative, document-scoped explicit type resolution.
 *
 * The resolver only follows facts the document states explicitly: declared
 * local/parameter/field types, direct struct-literal initialization, direct
 * local aliases and supported `impl Interface for Type` headers. It never
 * guesses from identifier spelling, call return types or arbitrary
 * expressions, and returns no result when a fact cannot be proven.
 */

const {
  structureOf,
  ensureStructure,
  resolveLocalName,
  resolveGenericName
} = require('./structure');

const TYPE_KINDS = new Set(['struct', 'class', 'interface', 'enum', 'type']);
const TYPE_GENERIC_KINDS = new Set(['type']);
const FIELD_MODIFIERS = new Set(['public', 'private', 'protected', 'static']);
const caches = new WeakMap();
const EMPTY_SUBSTITUTION = new Map();

function indexApi() {
  return require('./symbolIndex');
}

function cacheFor(index) {
  let cache = caches.get(index);
  if (!cache) {
    cache = {
      implDescriptors: undefined,
      implsByTarget: undefined,
      memberCache: new Map(),
      fieldTypeCache: new Map()
    };
    caches.set(index, cache);
  }
  return cache;
}

function collapse(text) {
  return text.replace(/\s+/g, ' ').trim();
}

function isAngleCloseRun(value) {
  if (!value || value.length === 0) {
    return false;
  }
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) !== 62) {
      return false;
    }
  }
  return true;
}

function splitTopLevel(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '<') {
      depth += 1;
    } else if (character === '>') {
      depth = Math.max(0, depth - 1);
    } else if (character === ',' && depth === 0) {
      parts.push(text.slice(start, index).trim());
      start = index + 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts;
}

function parseTypeRef(text) {
  if (typeof text !== 'string') {
    return undefined;
  }
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  const literalMatch = /^[A-Za-z_][A-Za-z0-9_]*$/.exec(trimmed);
  if (literalMatch) {
    return { name: trimmed, args: [] };
  }
  let depth = 0;
  let open = -1;
  for (let index = 0; index < trimmed.length; index += 1) {
    const character = trimmed[index];
    if (character === '<') {
      if (depth === 0 && open !== -1) {
        return undefined;
      }
      if (depth === 0) {
        open = index;
      }
      depth += 1;
    } else if (character === '>') {
      depth -= 1;
      if (depth < 0) {
        return undefined;
      }
    }
  }
  if (depth !== 0 || open <= 0 || !trimmed.endsWith('>')) {
    return undefined;
  }
  const name = trimmed.slice(0, open).trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
    return undefined;
  }
  const inner = trimmed.slice(open + 1, -1);
  if (inner.trim().length === 0) {
    return undefined;
  }
  const args = [];
  for (const part of splitTopLevel(inner)) {
    const parsed = parseTypeRef(part);
    if (!parsed) {
      return undefined;
    }
    args.push(parsed);
  }
  return { name, args };
}

function formatTypeRef(ref) {
  if (!ref) {
    return '';
  }
  if (!ref.args || ref.args.length === 0) {
    return ref.name;
  }
  return `${ref.name}<${ref.args.map(formatTypeRef).join(', ')}>`;
}

function sameTypeRef(left, right) {
  if (!left || !right || left.name !== right.name) {
    return false;
  }
  if (left.args.length !== right.args.length) {
    return false;
  }
  for (let index = 0; index < left.args.length; index += 1) {
    if (!sameTypeRef(left.args[index], right.args[index])) {
      return false;
    }
  }
  return true;
}

function applySubstitution(ref, substitution, visited = new Set()) {
  if (!ref) {
    return undefined;
  }
  if (ref.args.length === 0 && substitution && substitution.has(ref.name)) {
    if (visited.has(ref.name)) {
      return { name: ref.name, args: [] };
    }
    visited.add(ref.name);
    const replacement = substitution.get(ref.name);
    const result = applySubstitution(replacement, substitution, visited);
    visited.delete(ref.name);
    return result || { name: ref.name, args: [] };
  }
  return {
    name: ref.name,
    args: ref.args.map((arg) => applySubstitution(arg, substitution, visited) || arg)
  };
}

function aliasTargetRef(index, record) {
  const cache = cacheFor(index);
  if (cache.aliasTargets && cache.aliasTargets.has(record.id)) {
    return cache.aliasTargets.get(record.id);
  }
  if (!cache.aliasTargets) {
    cache.aliasTargets = new Map();
  }
  const tokens = index.codeTokens;
  const nameIndex = index.tokenIndexByStart.get(record.selection.startOffset);
  let result;
  if (nameIndex !== undefined) {
    let cursor = nameIndex + 1;
    while (cursor < tokens.length && tokens[cursor].value !== '=' && tokens[cursor].value !== ';') {
      cursor += 1;
    }
    if (tokens[cursor] && tokens[cursor].value === '=') {
      let depth = 0;
      let start = cursor + 1;
      let end = cursor;
      for (let scan = cursor + 1; scan < tokens.length; scan += 1) {
        const value = tokens[scan].value;
        if (value === ';' && depth === 0) {
          break;
        }
        if (value === '<') {
          depth += 1;
        } else if (value === '>') {
          depth = Math.max(0, depth - 1);
        } else if (isAngleCloseRun(value)) {
          depth = Math.max(0, depth - value.length);
        }
        end = scan;
      }
      if (end >= start && tokens[start] && tokens[end]) {
        result = parseTypeRef(collapse(index.text.slice(tokens[start].start, tokens[end].end)));
      }
    }
  }
  cache.aliasTargets.set(record.id, result);
  return result;
}

function genericMapping(index, record, ref) {
  const structure = structureOf(index, record);
  const generics = structure ? structure.generics : [];
  if (ref.args.length === 0) {
    return { substitution: new Map(), compatible: true };
  }
  if (generics.length !== ref.args.length) {
    return { substitution: new Map(), compatible: false };
  }
  const substitution = new Map();
  for (let indexGeneric = 0; indexGeneric < generics.length; indexGeneric += 1) {
    substitution.set(generics[indexGeneric].name, ref.args[indexGeneric]);
  }
  return { substitution, compatible: true };
}

function resolveNamedType(index, ref, offset, visitedAliases = new Set()) {
  if (!ref) {
    return undefined;
  }
  const record = indexApi().resolveSimple(index, ref.name, offset, TYPE_KINDS, {
    ignoreBindings: true
  });
  if (!record) {
    return { ref, record: undefined, substitution: new Map(), aliasPath: [] };
  }
  if (record.kind !== 'type') {
    const mapping = genericMapping(index, record, ref);
    if (!mapping.compatible) {
      return undefined;
    }
    return { ref, record, substitution: mapping.substitution, aliasPath: [] };
  }
  if (visitedAliases.has(record.id)) {
    return undefined;
  }
  const target = aliasTargetRef(index, record);
  if (!target) {
    return {
      ref,
      record: undefined,
      aliasRecord: record,
      substitution: new Map(),
      aliasPath: [record]
    };
  }
  const aliasMapping = genericMapping(index, record, ref);
  if (!aliasMapping.compatible) {
    return undefined;
  }
  visitedAliases.add(record.id);
  const substitutedTarget = applySubstitution(target, aliasMapping.substitution);
  const resolved = resolveNamedType(index, substitutedTarget, record.declaration.startOffset, visitedAliases);
  visitedAliases.delete(record.id);
  if (!resolved || !resolved.record) {
    return resolved
      ? { ...resolved, aliasPath: [record, ...resolved.aliasPath] }
      : undefined;
  }
  return {
    ...resolved,
    aliasPath: [record, ...resolved.aliasPath]
  };
}

function resolveTypeReference(index, ref, offset, substitution = EMPTY_SUBSTITUTION) {
  const applied = applySubstitution(ref, substitution);
  const structure = ensureStructure(index);
  if (applied.args.length === 0) {
    const generic = resolveGenericName(index, applied.name, offset);
    if (generic) {
      return {
        ref: applied,
        record: undefined,
        substitution: new Map(),
        aliasPath: [],
        genericParam: generic.name
      };
    }
  }
  const resolved = resolveNamedType(index, applied, offset);
  if (!resolved) {
    return undefined;
  }
  const aliasPath = resolved.aliasPath || [];
  const targetRef = resolved.ref;
  return {
    ...resolved,
    ref: aliasPath.length > 0 ? applied : targetRef,
    substitution: resolved.substitution || new Map(),
    aliasPath
  };
}

function fieldTypeRef(index, record) {
  const cache = cacheFor(index);
  if (cache.fieldTypeCache.has(record.id)) {
    return cache.fieldTypeCache.get(record.id);
  }
  const tokens = index.codeTokens;
  const structure = structureOf(index, record);
  const header = structure ? structure.header : undefined;
  const nameIndex = index.tokenIndexByStart.get(record.selection.startOffset);
  let result;
  if (header && nameIndex !== undefined) {
    let start = header.startIndex;
    while (
      start < nameIndex &&
      tokens[start] &&
      tokens[start].type === 'keyword' &&
      FIELD_MODIFIERS.has(tokens[start].value)
    ) {
      start += 1;
    }
    if (start < nameIndex && tokens[nameIndex - 1]) {
      result = parseTypeRef(collapse(index.text.slice(tokens[start].start, tokens[nameIndex - 1].end)));
    }
  }
  cache.fieldTypeCache.set(record.id, result);
  return result;
}

function initializerLiteralRef(index, binding) {
  if (typeof binding.initializerStartOffset !== 'number') {
    return undefined;
  }
  const tokens = index.codeTokens;
  const position = index.tokenIndexByStart.get(binding.initializerStartOffset);
  if (position === undefined) {
    return undefined;
  }
  const first = tokens[position];
  if (!first || first.type !== 'identifier') {
    return undefined;
  }
  let cursor = position;
  let angle = 0;
  let last = first;
  while (cursor < tokens.length) {
    const token = tokens[cursor];
    const value = token.value;
    if (value === '<') {
      angle += 1;
    } else if (value === '>') {
      angle = Math.max(0, angle - 1);
    } else if (isAngleCloseRun(value)) {
      angle = Math.max(0, angle - value.length);
    }
    if (angle === 0 && value === '{') {
      break;
    }
    if (
      value === ';' ||
      value === '=' ||
      value === ')' ||
      value === '}' ||
      value === '.'
    ) {
      return undefined;
    }
    if (
      token.type !== 'identifier' &&
      value !== '<' &&
      value !== '>' &&
      !isAngleCloseRun(value) &&
      value !== ','
    ) {
      return undefined;
    }
    last = token;
    cursor += 1;
  }
  if (!tokens[cursor] || tokens[cursor].value !== '{' || cursor <= position) {
    return undefined;
  }
  const ref = parseTypeRef(index.text.slice(first.start, last.end));
  if (!ref) {
    return undefined;
  }
  return { ref, braceOffset: tokens[cursor].start };
}

function initializerAliasName(index, binding) {
  if (typeof binding.initializerStartOffset !== 'number') {
    return undefined;
  }
  const tokens = index.codeTokens;
  const position = index.tokenIndexByStart.get(binding.initializerStartOffset);
  if (position === undefined) {
    return undefined;
  }
  const first = tokens[position];
  if (!first || first.type !== 'identifier') {
    return undefined;
  }
  const next = tokens[position + 1];
  if (next && next.value !== ';' && next.value !== '}') {
    return undefined;
  }
  return first;
}

function bindingKey(local) {
  return `${local.kind || 'variable'}|${local.startOffset}`;
}

function resolveLocalType(index, local, referenceOffset, visited = new Set()) {
  if (!local) {
    return undefined;
  }
  const key = bindingKey(local);
  if (visited.has(key)) {
    return undefined;
  }
  visited.add(key);
  try {
    if (local.kind === 'parameter') {
      if (!local.typeText) {
        return undefined;
      }
      const ref = parseTypeRef(local.typeText);
      const baseProvenance = [
        {
          kind: 'declared',
          source: 'parameter',
          name: local.name,
          offset: local.startOffset,
          typeText: local.typeText
        }
      ];
      if (!ref) {
        return {
          kind: 'parameter',
          local,
          binding: local,
          declaredTypeText: local.typeText,
          declared: true,
          confidence: 'declared',
          provenance: baseProvenance,
          substitution: new Map(),
          aliasPath: []
        };
      }
      const resolved = resolveTypeReference(index, ref, local.startOffset);
      if (!resolved) {
        return undefined;
      }
      return {
        kind: 'parameter',
        local,
        binding: local,
        declaredTypeRef: ref,
        typeRef: resolved.ref,
        typeRecord: resolved.record,
        substitution: resolved.substitution,
        aliasPath: resolved.aliasPath,
        genericParam: resolved.genericParam,
        declared: true,
        confidence: 'declared',
        provenance: baseProvenance
      };
    }

    if (local.hasType && local.typeText) {
      const ref = parseTypeRef(local.typeText);
      const baseProvenance = [
        {
          kind: 'declared',
          source: local.keyword,
          name: local.name,
          offset: local.startOffset,
          typeText: local.typeText
        }
      ];
      if (!ref) {
        return {
          kind: 'local',
          local,
          binding: local,
          declaredTypeText: local.typeText,
          declared: true,
          confidence: 'declared',
          provenance: baseProvenance,
          substitution: new Map(),
          aliasPath: []
        };
      }
      const resolved = resolveTypeReference(index, ref, local.startOffset);
      if (!resolved) {
        return undefined;
      }
      return {
        kind: 'local',
        local,
        binding: local,
        declaredTypeRef: ref,
        typeRef: resolved.ref,
        typeRecord: resolved.record,
        substitution: resolved.substitution,
        aliasPath: resolved.aliasPath,
        genericParam: resolved.genericParam,
        declared: true,
        confidence: 'declared',
        provenance: baseProvenance
      };
    }

    const literal = initializerLiteralRef(index, local);
    if (literal) {
      const resolved = resolveNamedType(index, literal.ref, local.startOffset);
      if (!resolved || !resolved.record) {
        return undefined;
      }
      return {
        kind: 'local',
        local,
        binding: local,
        typeRef: resolved.ref,
        typeRecord: resolved.record,
        substitution: resolved.substitution,
        aliasPath: resolved.aliasPath,
        declared: false,
        confidence: 'inferred',
        provenance: [
          {
            kind: 'inferred',
            source: 'struct-literal',
            name: local.name,
            offset: local.startOffset,
            initializerOffset: literal.braceOffset
          }
        ]
      };
    }

    const aliasToken = initializerAliasName(index, local);
    if (aliasToken) {
      const target = resolveLocalName(index, aliasToken.value, aliasToken.start);
      if (!target || target.startOffset === local.startOffset) {
        return undefined;
      }
      const resolved = resolveLocalType(index, target, target.startOffset, visited);
      if (!resolved || !resolved.typeRef || (!resolved.typeRecord && !resolved.declaredTypeText)) {
        return undefined;
      }
      return {
        kind: 'local',
        local,
        binding: local,
        typeRef: resolved.typeRef,
        typeRecord: resolved.typeRecord,
        substitution: resolved.substitution,
        aliasPath: resolved.aliasPath,
        genericParam: resolved.genericParam,
        declared: false,
        confidence: 'inferred',
        provenance: [
          ...resolved.provenance,
          {
            kind: 'inferred',
            source: 'local-alias',
            name: local.name,
            from: target.name,
            aliasOperation: 'alias',
            offset: local.startOffset,
            aliasOffset: aliasToken.start
          }
        ]
      };
    }

    return undefined;
  } finally {
    visited.delete(key);
  }
}

function implTargetDescriptor(index, impl) {
  const cache = cacheFor(index);
  if (cache.implDescriptors && cache.implDescriptors.has(impl.id)) {
    return cache.implDescriptors.get(impl.id);
  }
  if (!cache.implDescriptors) {
    cache.implDescriptors = new Map();
  }
  let descriptor;
  const match = /^(.+?) for (.+)$/.exec(impl.name);
  if (match) {
    const targetRef = parseTypeRef(match[2]);
    if (targetRef) {
      const resolved = resolveNamedType(index, targetRef, impl.declaration.startOffset);
      if (resolved && resolved.record) {
        const structure = structureOf(index, impl);
        const implGenerics = new Set(
          (structure && structure.generics ? structure.generics : []).map((generic) => generic.name)
        );
        descriptor = {
          impl,
          targetRecord: resolved.record,
          targetRef,
          targetSubstitution: resolved.substitution,
          implGenerics
        };
      }
    }
  }
  cache.implDescriptors.set(impl.id, descriptor);
  return descriptor;
}

function implDescriptorsFor(index, targetRecord) {
  const cache = cacheFor(index);
  if (cache.implsByTarget) {
    return cache.implsByTarget.get(targetRecord) || [];
  }
  cache.implsByTarget = new Map();
  for (const record of index.records) {
    if (record.kind !== 'impl') {
      continue;
    }
    const descriptor = implTargetDescriptor(index, record);
    if (!descriptor) {
      continue;
    }
    const list = cache.implsByTarget.get(descriptor.targetRecord);
    if (list) {
      list.push(descriptor);
    } else {
      cache.implsByTarget.set(descriptor.targetRecord, [descriptor]);
    }
  }
  return cache.implsByTarget.get(targetRecord) || [];
}

function implSubstitutionFor(index, descriptor, receiverResolution) {
  const substitution = new Map(
    receiverResolution && receiverResolution.substitution ? receiverResolution.substitution : []
  );
  const targetRecord = descriptor.targetRecord;
  const structure = structureOf(index, targetRecord);
  const targetGenerics = structure ? structure.generics : [];
  if (descriptor.targetRef.args.length === 0) {
    return substitution;
  }
  if (descriptor.targetRef.args.length !== targetGenerics.length) {
    return undefined;
  }
  for (let index = 0; index < targetGenerics.length; index += 1) {
    const genericName = targetGenerics[index].name;
    const implArg = descriptor.targetRef.args[index];
    const concrete = receiverResolution && receiverResolution.substitution
      ? receiverResolution.substitution.get(genericName)
      : undefined;
    if (descriptor.implGenerics.has(implArg.name) && implArg.args.length === 0) {
      if (concrete) {
        substitution.set(implArg.name, concrete);
      }
      continue;
    }
    if (!concrete) {
      return undefined;
    }
    if (!sameTypeRef(concrete, implArg)) {
      return undefined;
    }
  }
  return substitution;
}

function directMemberRecords(record) {
  if (!record) {
    return [];
  }
  return (record.children || []).filter(
    (child) =>
      (child.kind === 'field' || child.kind === 'method' || child.kind === 'variant') &&
      !child.ambiguous
  );
}

function resolvedMembers(index, resolution) {
  if (!resolution || !resolution.typeRecord) {
    return { members: [], byName: new Map(), ambiguous: new Set() };
  }
  const cache = cacheFor(index);
  const key = `${resolution.typeRecord.id}|${resolution.kind === 'self' && resolution.container ? resolution.container.record.id : 'type'}|${resolution.typeRef ? formatTypeRef(resolution.typeRef) : ''}`;
  if (cache.memberCache.has(key)) {
    return cache.memberCache.get(key);
  }

  const sources = [];
  const ownRecord =
    resolution.kind === 'self' && resolution.container ? resolution.container.record : undefined;
  if (ownRecord && ownRecord !== resolution.typeRecord) {
    sources.push({
      priority: 'own',
      records: directMemberRecords(ownRecord),
      substitution: resolution.substitution instanceof Map ? resolution.substitution : new Map()
    });
  }
  sources.push({
    priority: 'target',
    records: directMemberRecords(resolution.typeRecord),
    substitution: resolution.substitution instanceof Map ? resolution.substitution : new Map()
  });
  for (const descriptor of implDescriptorsFor(index, resolution.typeRecord)) {
    if (ownRecord && descriptor.impl === ownRecord) {
      continue;
    }
    const substitution = implSubstitutionFor(index, descriptor, resolution);
    if (!substitution) {
      continue;
    }
    sources.push({
      priority: ownRecord && descriptor.impl === ownRecord ? 'own' : 'impl',
      records: directMemberRecords(descriptor.impl),
      substitution
    });
  }

  const groups = new Map();
  for (const source of sources) {
    for (const record of source.records) {
      const group = groups.get(record.name);
      const entry = { record, substitution: source.substitution, priority: source.priority };
      if (group) {
        if (!group.some((candidate) => candidate.record === record)) {
          group.push(entry);
        }
      } else {
        groups.set(record.name, [entry]);
      }
    }
  }

  const members = [];
  const byName = new Map();
  const ambiguous = new Set();
  for (const [name, group] of groups) {
    if (group.length === 1) {
      byName.set(name, group[0]);
      members.push(group[0]);
      continue;
    }
    if (resolution.kind === 'self' && ownRecord) {
      const own = group.filter((entry) => entry.priority === 'own');
      if (own.length === 1 && own[0].record.parent === ownRecord) {
        byName.set(name, own[0]);
        members.push(own[0]);
        continue;
      }
      if (own.length > 1) {
        ambiguous.add(name);
        continue;
      }
    }
    ambiguous.add(name);
  }
  const result = { members, byName, ambiguous };
  cache.memberCache.set(key, result);
  return result;
}

function resolveMember(index, resolution, name) {
  if (!resolution || !resolution.typeRecord) {
    return undefined;
  }
  const table = resolvedMembers(index, resolution);
  if (table.ambiguous.has(name)) {
    return undefined;
  }
  return table.byName.get(name);
}

function memberListForResolution(index, resolution) {
  if (!resolution || !resolution.typeRecord) {
    return [];
  }
  return resolvedMembers(index, resolution).members.map((entry) => ({
    record: entry.record,
    substitution: entry.substitution
  }));
}

function resolveSelf(index, offset) {
  const container = indexApi().selfContainer(index, offset);
  if (!container) {
    return undefined;
  }
  const target = container.target || container.record;
  const ownRecord = container.record;
  let typeRef;
  let substitution = new Map();
  if (target !== ownRecord) {
    const descriptor = implTargetDescriptor(index, ownRecord);
    if (descriptor && descriptor.targetRecord === target) {
      typeRef = descriptor.targetRef;
      const structure = structureOf(index, target);
      const generics = structure ? structure.generics : [];
      if (typeRef.args.length === generics.length) {
        for (let indexGeneric = 0; indexGeneric < generics.length; indexGeneric += 1) {
          substitution.set(generics[indexGeneric].name, typeRef.args[indexGeneric]);
        }
      }
    }
  }
  if (!typeRef) {
    const structure = structureOf(index, target);
    const generics = structure ? structure.generics : [];
    const args = generics.map((generic) => ({ name: generic.name, args: [] }));
    typeRef = { name: target.name, args };
    for (const generic of generics) {
      substitution.set(generic.name, { name: generic.name, args: [] });
    }
  }
  return {
    kind: 'self',
    container,
    typeRef,
    typeRecord: target,
    substitution,
    declared: false,
    confidence: 'exact',
    provenance: [
      {
        kind: 'self',
        source: 'enclosing-type',
        owner: target.name,
        offset
      }
    ]
  };
}

function resolveTypeReceiver(index, record, offset) {
  if (!record) {
    return undefined;
  }
  const structure = structureOf(index, record);
  const generics = structure ? structure.generics : [];
  const args = generics.map((generic) => ({ name: generic.name, args: [] }));
  const substitution = new Map();
  for (const generic of generics) {
    substitution.set(generic.name, { name: generic.name, args: [] });
  }
  return {
    kind: 'type',
    typeRecord: record,
    typeRef: { name: record.name, args },
    substitution,
    declared: true,
    confidence: 'declared',
    provenance: [{ kind: 'type', source: 'type-receiver', name: record.name, offset }]
  };
}

function fieldAccessResolution(index, base, memberName, memberOffset) {
  const member = resolveMember(index, base, memberName);
  if (!member || member.record.kind !== 'field') {
    return undefined;
  }
  const ref = fieldTypeRef(index, member.record);
  if (!ref) {
    return undefined;
  }
  const resolved = resolveTypeReference(index, ref, member.record.declaration.startOffset, member.substitution);
  if (!resolved) {
    return undefined;
  }
  return {
    kind: 'field',
    member: member.record,
    owner: base,
    typeRef: resolved.ref,
    typeRecord: resolved.record,
    substitution: resolved.substitution,
    aliasPath: resolved.aliasPath,
    genericParam: resolved.genericParam,
    declared: true,
    confidence: 'declared',
    provenance: [
      ...(base.provenance || []),
      {
        kind: 'field',
        source: 'field-type',
        name: member.record.name,
        offset: memberOffset
      }
    ]
  };
}

function resolveReceiverAt(index, tokenIndex, referenceOffset) {
  const tokens = index.codeTokens;
  if (tokenIndex < 0 || tokenIndex >= tokens.length) {
    return undefined;
  }
  const token = tokens[tokenIndex];
  if (!token) {
    return undefined;
  }
  if (token.value === 'self') {
    return resolveSelf(index, referenceOffset === undefined ? token.start : referenceOffset);
  }
  if (token.type !== 'identifier') {
    return undefined;
  }
  const previous = tokens[tokenIndex - 1];
  if (previous && (previous.value === '.' || previous.value === '::') && tokenIndex >= 2) {
    const baseToken = tokens[tokenIndex - 2];
    let base;
    if (baseToken.value === 'self') {
      base = resolveSelf(index, referenceOffset === undefined ? token.start : referenceOffset);
    } else if (baseToken.type === 'identifier') {
      base = resolveReceiverAt(index, tokenIndex - 2, referenceOffset);
    }
    if (!base || base.kind === 'type') {
      return undefined;
    }
    return fieldAccessResolution(index, base, token.value, token.start);
  }
  const local = resolveLocalName(index, token.value, token.start);
  if (local) {
    return resolveLocalType(index, local, referenceOffset === undefined ? token.start : referenceOffset);
  }
  if (resolveGenericName(index, token.value, token.start)) {
    return undefined;
  }
  const record = indexApi().resolveSimple(index, token.value, token.start, TYPE_KINDS, {
    ignoreBindings: true
  });
  if (record) {
    return resolveTypeReceiver(index, record, token.start);
  }
  return undefined;
}

function describeType(resolution) {
  if (!resolution) {
    return undefined;
  }
  if (resolution.declaredTypeText) {
    return resolution.declaredTypeText;
  }
  if (resolution.typeRef) {
    return formatTypeRef(resolution.typeRef);
  }
  return undefined;
}

function describeProvenance(resolution) {
  if (!resolution || !resolution.provenance) {
    return undefined;
  }
  const last = resolution.provenance[resolution.provenance.length - 1];
  if (!last) {
    return undefined;
  }
  if (resolution.declared) {
    return 'declared';
  }
  if (last.source === 'struct-literal') {
    return 'inferred from struct literal';
  }
  if (last.source === 'local-alias') {
    return `inferred from \`${last.from}\``;
  }
  if (resolution.kind === 'self') {
    return 'enclosing type';
  }
  return resolution.confidence;
}

function stripSubstitutedGenerics(index, record, substitution) {
  if (!substitution || substitution.size === 0) {
    return new Map();
  }
  const effective = new Map(substitution);
  const structure = structureOf(index, record);
  if (structure) {
    for (const generic of structure.generics) {
      effective.delete(generic.name);
    }
  }
  return effective;
}

function substituteTypeText(text, substitution) {
  if (!text || !substitution || substitution.size === 0) {
    return text;
  }
  return text.replace(/[A-Za-z_][A-Za-z0-9_]*/g, (word) => {
    if (!substitution.has(word)) {
      return word;
    }
    const replacement = substitution.get(word);
    if (!replacement || (replacement.name === word && replacement.args.length === 0)) {
      return word;
    }
    return formatTypeRef(replacement);
  });
}

function substituteParameterLabel(parameter, substitution) {
  if (!parameter) {
    return '';
  }
  if (!parameter.hasName) {
    return substituteTypeText(parameter.text, substitution);
  }
  const typeText = substituteTypeText(parameter.typeText, substitution);
  const tail = parameter.text.slice(parameter.typeText.length);
  return `${typeText}${tail}`;
}

function signatureWithSubstitution(index, record, substitution = EMPTY_SUBSTITUTION) {
  const structure = structureOf(index, record);
  if (!structure) {
    return { label: record ? record.name : '', parameters: [] };
  }
  const effective = stripSubstitutedGenerics(index, record, substitution || new Map());
  const parameters = structure.parameters.map((parameter) => ({
    label: substituteParameterLabel(parameter, effective),
    documentation: undefined
  }));
  if (effective.size === 0) {
    return {
      label: structure.signature,
      parameters: structure.parameters.map((parameter) => ({ label: parameter.text })),
      documentation: undefined
    };
  }
  const signature = structure.signature;
  const open = signature.indexOf('(');
  let label = signature;
  if (open !== -1) {
    let depth = 0;
    let close = -1;
    for (let cursor = open; cursor < signature.length; cursor += 1) {
      if (signature[cursor] === '(') {
        depth += 1;
      } else if (signature[cursor] === ')') {
        depth -= 1;
        if (depth === 0) {
          close = cursor;
          break;
        }
      }
    }
    const prefix = substituteTypeText(signature.slice(0, open), effective);
    label = `${prefix}(${parameters.map((parameter) => parameter.label).join(', ')})${close === -1 ? '' : signature.slice(close + 1)}`;
  } else {
    label = substituteTypeText(signature, effective);
  }
  return { label, parameters, documentation: undefined };
}

module.exports = {
  parseTypeRef,
  formatTypeRef,
  sameTypeRef,
  applySubstitution,
  resolveTypeReference,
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
};
