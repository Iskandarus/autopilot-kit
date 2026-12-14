// The paths a JavaScript file puts together from its own folder: join(HERE, '..', 'x.mjs') and constants made that way, read as text.

import { posix } from 'node:path';

const OWN_FOLDER = ['import.meta.dirname', 'dirname(fileURLToPath(import.meta.url))'];
const CALL = /\b(?:path\.|posix\.)?(?:join|resolve)\(/g;
const CONSTANT = /^(?:export\s+)?const\s+(\w+)\s*=\s*(.+?);?\s*$/gm;
const LITERAL = /^(['"])([^'"\n$`]*)\1$/;

function argumentsAt(text, open) {
  const found = [];
  let depth = 0;
  let quote = null;
  let current = '';
  for (let index = open + 1; index < text.length; index += 1) {
    const char = text[index];
    if (quote) {
      current += char;
      if (char === quote) quote = null;
    } else if ('\'"`'.includes(char)) {
      quote = char;
      current += char;
    } else if (depth === 0 && (char === ',' || char === ')')) {
      found.push(current.trim());
      current = '';
      if (char === ')') return { parts: found.filter(Boolean), end: index };
    } else {
      if ('([{'.includes(char)) depth += 1;
      if (')]}'.includes(char)) depth -= 1;
      current += char;
    }
  }
  return null;
}

function valueOf(expression, known) {
  const text = expression.trim();
  if (OWN_FOLDER.includes(text)) return { path: '.', anchored: true };
  if (known.has(text)) return known.get(text);
  const literal = LITERAL.exec(text);
  if (literal) return { path: literal[2], anchored: false };
  const call = /^(?:path\.|posix\.)?(join|resolve|dirname|fileURLToPath)\(/.exec(text);
  if (!call || !text.endsWith(')')) return null;
  const parts = argumentsAt(text, call[0].length - 1)?.parts;
  if (!parts || call[1] === 'fileURLToPath') return null;
  const values = parts.map((part) => valueOf(part, known));
  if (values.length === 0 || values.includes(null)) return null;
  const anchored = values.some((value) => value.anchored);
  return { path: call[1] === 'dirname' ? posix.join(values[0].path, '..') : posix.join(...values.map((value) => value.path)), anchored };
}

/** The names, relative to the file, of the paths it joins from its own folder and literal parts. */
export function anchoredNames(text) {
  const known = new Map();
  for (const match of text.matchAll(CONSTANT)) {
    const value = valueOf(match[2], known);
    if (value !== null) known.set(match[1], value);
  }
  const names = new Set();
  for (const match of text.matchAll(CALL)) {
    const closed = argumentsAt(text, match.index + match[0].length - 1);
    const value = closed ? valueOf(text.slice(match.index, closed.end + 1), known) : null;
    if (value?.anchored && value.path !== '.') names.add(value.path);
  }
  return [...names].map((name) => (name.startsWith('.') ? name : `./${name}`));
}
