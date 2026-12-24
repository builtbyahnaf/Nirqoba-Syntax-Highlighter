'use strict';

const CATALOG = {
  NRQ1001: {
    severity: 'error',
    category: 'structural',
    title: 'Unclosed delimiter',
    description: 'A delimiter was opened but no matching closer was found before the end of the document.'
  },
  NRQ1002: {
    severity: 'error',
    category: 'structural',
    title: 'Unexpected closing delimiter',
    description: 'A closing delimiter has no matching opener.'
  },
  NRQ1003: {
    severity: 'error',
    category: 'structural',
    title: 'Mismatched closing delimiter',
    description: 'A closing delimiter does not match the innermost open delimiter.'
  },
  NRQ1004: {
    severity: 'error',
    category: 'structural',
    title: 'Unterminated literal',
    description: 'A string or character literal has no closing quote on the same line.'
  },
  NRQ1005: {
    severity: 'error',
    category: 'structural',
    title: 'Missing declaration name',
    description: 'A declaration keyword is followed by something other than an identifier.'
  },
  NRQ1006: {
    severity: 'error',
    category: 'structural',
    title: 'Unclosed generic parameter list',
    description: 'A declaration generic list starts with < and reaches a body or terminator without a matching >.'
  },
  NRQ1007: {
    severity: 'error',
    category: 'structural',
    title: 'Reserved trait keyword',
    description: 'The trait keyword is reserved for post-1.0 extensions; use interface with impl instead.'
  },
  NRQ1008: {
    severity: 'error',
    category: 'structural',
    title: 'Conflicting visibility modifiers',
    description: 'A declaration prefix contains two different visibility modifiers.'
  },
  NRQ1009: {
    severity: 'information',
    category: 'structural',
    title: 'Duplicate visibility modifier',
    description: 'A declaration prefix repeats the same visibility modifier.'
  },
  NRQ1010: {
    severity: 'error',
    category: 'structural',
    title: 'Malformed generic parameter list',
    description: 'A generic parameter list contains an empty segment or a parameter that is neither a name nor const Name: Type.'
  },
  NRQ1011: {
    severity: 'error',
    category: 'structural',
    title: 'Duplicate generic parameter',
    description: 'A generic parameter name is declared more than once in the same generic list.'
  },
  NRQ1012: {
    severity: 'error',
    category: 'structural',
    title: 'Malformed function signature',
    description: 'A function or method header is missing its parameter list or contains an empty parameter segment.'
  },
  NRQ1013: {
    severity: 'error',
    category: 'structural',
    title: 'Duplicate function parameter',
    description: 'A function or method parameter name is declared more than once in the same parameter list.'
  },
  NRQ1014: {
    severity: 'error',
    category: 'structural',
    title: 'Invalid register placement',
    description: 'The register qualifier must be followed by let or var.'
  },
  NRQ1015: {
    severity: 'error',
    category: 'structural',
    title: 'Invalid mut placement',
    description: 'The mut qualifier is only valid immediately after borrow.'
  },
  NRQ1016: {
    severity: 'error',
    category: 'structural',
    title: 'Invalid borrow qualifier',
    description: 'The borrow qualifier must apply to ptr T or an array_view<T> type.'
  },
  NRQ1017: {
    severity: 'error',
    category: 'structural',
    title: 'Conflicting ownership qualifiers',
    description: 'Two ownership qualifiers are combined in one declaration or type prefix.'
  },
  NRQ1018: {
    severity: 'error',
    category: 'structural',
    title: 'Unterminated block comment',
    description: 'A block comment starts with /* but reaches the end of the document without a closing */.'
  },
  NRQ2001: {
    severity: 'error',
    category: 'declaration',
    title: 'Duplicate declaration',
    description: 'Two or more navigable declarations have the same name in the same parent scope.'
  },
  NRQ2002: {
    severity: 'error',
    category: 'declaration',
    title: 'Malformed impl declaration',
    description: 'An impl header with a body requires an interface, the for keyword and a target type.'
  },
  NRQ2003: {
    severity: 'error',
    category: 'declaration',
    title: 'Type alias missing equals',
    description: 'A type alias declaration ends with a semicolon but has no equals sign.'
  },
  NRQ2014: {
    severity: 'error',
    category: 'declaration',
    title: 'Visibility modifier not allowed here',
    description: 'A visibility modifier appears where the language only permits it on a declaration or field prefix.'
  },
  NRQ2015: {
    severity: 'error',
    category: 'declaration',
    title: 'Interface method has a body',
    description: 'A method signature declared directly inside an interface must end with a semicolon.'
  },
  NRQ2016: {
    severity: 'error',
    category: 'declaration',
    title: 'Method requires a body',
    description: 'A non-extern method declared in a struct, class or impl block must provide a body.'
  },
  NRQ2017: {
    severity: 'error',
    category: 'declaration',
    title: 'Module declaration outside top level',
    description: 'A module declaration may only appear at the top level of a file.'
  },
  NRQ2018: {
    severity: 'error',
    category: 'declaration',
    title: 'Import outside top level',
    description: 'An import declaration may only appear at the top level of a file.'
  },
  NRQ2019: {
    severity: 'error',
    category: 'declaration',
    title: 'Duplicate module declaration',
    description: 'Only one top-level module declaration is allowed in a file.'
  },
  NRQ2020: {
    severity: 'warning',
    category: 'declaration',
    title: 'Import after declaration',
    description: 'Import declarations must appear before top-level declarations.'
  },
  NRQ2021: {
    severity: 'error',
    category: 'declaration',
    title: 'Invalid main signature',
    description: 'The top-level main entry point must return int or void and declare no parameters.'
  },
  NRQ3001: {
    severity: 'error',
    category: 'reference',
    title: 'Self outside a method',
    description: 'The self keyword is only valid inside a method of a class, struct, interface or impl block.'
  }
};

module.exports = { CATALOG };
