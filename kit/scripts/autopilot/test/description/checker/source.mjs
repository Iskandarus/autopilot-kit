// What the checker reads in a file of the kit: its text with the comments dropped, the keys of its `steps` table, its exports and its string literals.

const QUOTES = ['"', "'", '`'];

/** The text of `source` with its comments blanked and its strings kept. */
export function withoutComments(source) {
  let out = '';
  for (let at = 0; at < source.length; ) {
    const char = source[at];
    if (QUOTES.includes(char)) {
      let end = at + 1;
      while (end < source.length && source[end] !== char) end += source[end] === '\\' ? 2 : 1;
      out += source.slice(at, end + 1);
      at = end + 1;
    } else if (source.startsWith('//', at) || source.startsWith('/*', at)) {
      const close = source.startsWith('//', at) ? '\n' : '*/';
      const end = source.indexOf(close, at + 2);
      const stop = end === -1 ? source.length : end + (close === '\n' ? 0 : 2);
      out += source.slice(at, stop).replace(/[^\n]/g, ' ');
      at = stop;
    } else {
      out += char;
      at += 1;
    }
  }
  return out;
}

const TABLE = /\bconst steps = \{/;

const ENTRY_KEY = /^\s*(?:'([^']+)'|"([^"]+)"|([A-Za-z_$][\w$]*))\s*(?::|$)/;

/** The keys at the top level of `const steps = {...}`, or an empty list when the file has no such table. */
export function stepKeys(source) {
  const code = withoutComments(source);
  const start = TABLE.exec(code);
  if (!start) return [];
  const entries = [''];
  let depth = 1;
  for (let at = start.index + start[0].length; depth > 0 && at < code.length; at += 1) {
    const char = code[at];
    if ('{[('.includes(char)) depth += 1;
    else if (')]}'.includes(char)) depth -= 1;
    if (depth === 1 && char === ',') entries.push('');
    else if (depth > 0) entries[entries.length - 1] += char;
  }
  return entries.map((entry) => ENTRY_KEY.exec(entry)).filter(Boolean).map((found) => found[1] ?? found[2] ?? found[3]);
}

const DECLARATION = /\bexport\s+(?:async\s+)?(?:const|let|var|function\*?|class)\s+([A-Za-z_$][\w$]*)/g;
const LIST = /\bexport\s*\{([^}]*)\}/g;

/** The names `source` exports. */
export function exportNames(source) {
  const code = withoutComments(source);
  const names = [...code.matchAll(DECLARATION)].map((found) => found[1]);
  for (const [, list] of code.matchAll(LIST)) for (const part of list.split(',')) if (part.trim()) names.push(part.trim().split(/\s+as\s+/).at(-1));
  return names;
}

/** Whether `source` holds `name` as a whole quoted string, with its comments dropped. */
export const holdsLiteral = (source, name) => QUOTES.some((quote) => withoutComments(source).includes(`${quote}${name}${quote}`));
