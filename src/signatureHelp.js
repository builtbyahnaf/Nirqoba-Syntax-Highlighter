'use strict';

const { resolveSimple } = require('./symbolIndex');
const {
  structureOf,
  callAt,
  resolveLocalName,
  resolveGenericName
} = require('./structure');
const {
  findDocumentation,
  memberEntries
} = require('./languageData');
const {
  resolveLocalType,
  resolveSelf,
  resolveReceiverAt,
  resolveMember,
  signatureWithSubstitution
} = require('./typeResolver');

function parseSignatureText(signature) {
  if (!signature) {
    return undefined;
  }
  const open = signature.indexOf('(');
  if (open === -1) {
    return { label: signature, parameters: [] };
  }
  let depth = 0;
  let close = -1;
  for (let index = open; index < signature.length; index += 1) {
    const character = signature[index];
    if (character === '(') {
      depth += 1;
    } else if (character === ')') {
      depth -= 1;
      if (depth === 0) {
        close = index;
        break;
      }
    }
  }
  if (close === -1) {
    close = signature.length;
  }
  const inner = signature.slice(open + 1, close);
  const parameters = [];
  let angle = 0;
  let paren = 0;
  let bracket = 0;
  let start = 0;
  for (let index = 0; index <= inner.length; index += 1) {
    const character = inner[index];
    if (character === '<') {
      angle += 1;
    } else if (character === '>') {
      angle = Math.max(0, angle - 1);
    } else if (character === '(') {
      paren += 1;
    } else if (character === ')') {
      paren = Math.max(0, paren - 1);
    } else if (character === '[') {
      bracket += 1;
    } else if (character === ']') {
      bracket = Math.max(0, bracket - 1);
    }
    if (index === inner.length || (character === ',' && angle === 0 && paren === 0 && bracket === 0)) {
      const text = inner.slice(start, index).trim();
      if (text.length > 0) {
        parameters.push({ label: text });
      }
      start = index + 1;
    }
  }
  return { label: signature, parameters };
}

function signatureForRecord(index, record) {
  if (!record || record.ambiguous) {
    return undefined;
  }
  if (record.kind !== 'function' && record.kind !== 'method') {
    return undefined;
  }
  const structure = structureOf(index, record);
  const parameters = structure.parameters.map((parameter) => ({
    label: parameter.text
  }));
  return {
    label: structure.signature,
    parameters,
    documentation: undefined
  };
}

function signatureForResolvedMember(index, member) {
  if (!member || !member.record || member.record.ambiguous) {
    return undefined;
  }
  if (member.record.kind !== 'method') {
    return undefined;
  }
  const signature = signatureWithSubstitution(index, member.record, member.substitution || new Map());
  return {
    label: signature.label,
    parameters: signature.parameters.map((parameter) => ({
      label: parameter.label,
      documentation: undefined
    })),
    documentation: undefined
  };
}

function resolvedMemberSignature(index, resolution, name) {
  if (!resolution) {
    return undefined;
  }
  return signatureForResolvedMember(index, resolveMember(index, resolution, name));
}

function signatureForBuiltinMember(receiver, name) {
  const entries = memberEntries(receiver);
  const entry = entries.find((candidate) => candidate.label === name);
  if (!entry || !entry.signature) {
    return undefined;
  }
  const parsed = parseSignatureText(entry.signature);
  if (!parsed) {
    return undefined;
  }
  return {
    label: parsed.label,
    parameters: parsed.parameters,
    documentation: entry.documentation
  };
}

function signatureForBuiltinFunction(name) {
  const doc = findDocumentation(name);
  if (!doc || doc.kind !== 'builtin' || !doc.signature) {
    return undefined;
  }
  const parsed = parseSignatureText(doc.signature);
  if (!parsed) {
    return undefined;
  }
  return {
    label: parsed.label,
    parameters: parsed.parameters,
    documentation: doc.summary
  };
}

function resolveCallee(index, call, offset) {
  const name = call.calleeToken.value;

  if (call.receiver) {
    const receiver = call.receiver;
    const receiverTokenIndex = call.calleeIndex - 2;
    const previous = receiverTokenIndex >= 1 ? index.codeTokens[receiverTokenIndex - 1] : undefined;
    if (previous && (previous.value === '.' || previous.value === '::')) {
      return resolvedMemberSignature(index, resolveReceiverAt(index, receiverTokenIndex, offset), name);
    }
    if (receiver.value === 'self') {
      return resolvedMemberSignature(index, resolveSelf(index, offset), name);
    }
    if (receiver.type !== 'identifier') {
      return undefined;
    }
    const local = resolveLocalName(index, receiver.value, receiver.start);
    if (local) {
      return resolvedMemberSignature(index, resolveLocalType(index, local, offset), name);
    }
    if (resolveGenericName(index, receiver.value, receiver.start)) {
      return undefined;
    }
    const typeRecord = resolveSimple(index, receiver.value, receiver.start, new Set(['struct', 'class', 'interface', 'enum', 'type']), {
      ignoreBindings: true
    });
    if (typeRecord) {
      const group = index.childrenByName.get(typeRecord);
      const candidates = group ? group.get(name) : undefined;
      const methods = (candidates || []).filter((candidate) => candidate.kind === 'method' && !candidate.ambiguous);
      if (methods.length === 1) {
        return signatureForRecord(index, methods[0]);
      }
      if (methods.length > 1) {
        return undefined;
      }
    }
    return signatureForBuiltinMember(receiver.value, name);
  }

  if (
    resolveLocalName(index, name, call.calleeToken.start) ||
    resolveGenericName(index, name, call.calleeToken.start)
  ) {
    return undefined;
  }
  const record = resolveSimple(
    index,
    name,
    call.calleeToken.start,
    new Set(['function', 'method']),
    { ignoreBindings: true }
  );
  if (record) {
    return signatureForRecord(index, record);
  }
  return signatureForBuiltinFunction(name);
}

function getSignatureHelp(index, offset) {
  const call = callAt(index, offset);
  if (!call) {
    return undefined;
  }
  const resolved = resolveCallee(index, call, offset);
  if (!resolved || resolved.parameters.length === 0) {
    if (!resolved) {
      return undefined;
    }
    return {
      signatures: [
        {
          label: resolved.label,
          parameters: [],
          documentation: resolved.documentation
        }
      ],
      activeSignature: 0,
      activeParameter: 0
    };
  }
  const activeParameter = Math.min(call.activeParameter, resolved.parameters.length - 1);
  return {
    signatures: [
      {
        label: resolved.label,
        parameters: resolved.parameters.map((parameter) => ({
          label: parameter.label,
          documentation: parameter.documentation
        })),
        documentation: resolved.documentation
      }
    ],
    activeSignature: 0,
    activeParameter
  };
}

module.exports = {
  parseSignatureText,
  structureSignature: signatureForRecord,
  getSignatureHelp
};
