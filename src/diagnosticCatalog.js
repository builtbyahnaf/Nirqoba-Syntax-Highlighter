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
  NRQ3001: {
    severity: 'error',
    category: 'reference',
    title: 'Self outside a method',
    description: 'The self keyword is only valid inside a method of a class, struct, interface or impl block.'
  }
};

module.exports = { CATALOG };
