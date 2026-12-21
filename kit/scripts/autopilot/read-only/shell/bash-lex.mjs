// Splits a bash command into words, operators and redirects: quotes, escapes, comments, expansions, command substitutions and heredoc bodies as data.

import { Unreadable } from '../reasons.mjs';

const BREAKS = new Set([' ', '\t', '\r', '\n', ';', '&', '|', '(', ')', '<', '>']);
const REDIRECTS = ['&>>', '<<<', '<<-', '&>', '>>', '>|', '>&', '<&', '<>', '<<', '<', '>'];
const OPERATORS = [';;&', '&&', '||', ';;', ';&', '|&', '&', '|', ';', '(', ')'];
const KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'while', 'until', 'do', 'for', 'select', 'time', 'coproc', '!', '{']);

const newWord = () => ({ kind: 'word', text: '', raw: '', dynamic: false, glob: false, quoted: false, subs: [] });

function closeBacktick(text, start) {
  for (let index = start; index < text.length; index += text[index] === '\\' ? 2 : 1) if (text[index] === '`') return index;
  throw new Unreadable();
}

function closeDouble(text, start) {
  let index = start;
  while (index < text.length) {
    const char = text[index];
    if (char === '"') return index;
    if (char === '\\') index += 2;
    else if (char === '`') index = closeBacktick(text, index + 1) + 1;
    else if (char === '$' && text[index + 1] === '(') index = closeParen(text, index + 2) + 1;
    else index += 1;
  }
  throw new Unreadable();
}

/** The index of the `)` that closes the `(` before `start`, past quotes and nested parentheses. */
export function closeParen(text, start) {
  let depth = 1;
  let index = start;
  while (index < text.length) {
    const char = text[index];
    if (char === '\\') index += 2;
    else if (char === "'") {
      const end = text.indexOf("'", index + 1);
      if (end < 0) throw new Unreadable();
      index = end + 1;
    } else if (char === '"') index = closeDouble(text, index + 1) + 1;
    else if (char === '`') index = closeBacktick(text, index + 1) + 1;
    else {
      if (char === '(') depth += 1;
      if (char === ')' && --depth === 0) return index;
      index += 1;
    }
  }
  throw new Unreadable();
}

function closeArithmetic(text, start) {
  let depth = 0;
  for (let index = start; index < text.length; index += 1) {
    if (text[index] === '(') depth += 1;
    else if (text[index] === ')') {
      if (depth === 0 && text[index + 1] === ')') return index;
      depth -= 1;
    }
  }
  throw new Unreadable();
}

function closeBrace(text, start) {
  let depth = 1;
  for (let index = start; index < text.length; index += 1) {
    if (text[index] === '{') depth += 1;
    if (text[index] === '}' && --depth === 0) return index;
  }
  throw new Unreadable();
}

const refuseHidden = (body) => {
  if (/\$\(|`/.test(body)) throw new Unreadable();
};

/** Reads the expansion at `$` into `word`; answers the index after it. */
function readDollar(text, start, word) {
  const next = text[start + 1];
  if (next === "'") {
    let end = start + 2;
    while (end < text.length && text[end] !== "'") end += text[end] === '\\' ? 2 : 1;
    if (end >= text.length) throw new Unreadable();
    word.dynamic = true;
    return end + 1;
  }
  if (next === '"') return start + 1;
  if (text.startsWith('$((', start)) {
    const end = closeArithmetic(text, start + 3);
    refuseHidden(text.slice(start + 3, end));
    word.dynamic = true;
    return end + 2;
  }
  if (next === '(') {
    const end = closeParen(text, start + 2);
    word.subs.push(text.slice(start + 2, end));
    word.dynamic = true;
    return end + 1;
  }
  if (next === '{') {
    const end = closeBrace(text, start + 2);
    refuseHidden(text.slice(start + 2, end));
    word.dynamic = true;
    return end + 1;
  }
  if (next !== undefined && /[A-Za-z_]/.test(next)) {
    let end = start + 1;
    while (end < text.length && /\w/.test(text[end])) end += 1;
    word.dynamic = true;
    return end;
  }
  if (next !== undefined && /[0-9?#@*$!-]/.test(next)) {
    word.dynamic = true;
    return start + 2;
  }
  word.text += '$';
  return start + 1;
}

function readBacktick(text, start, word) {
  const end = closeBacktick(text, start + 1);
  word.subs.push(text.slice(start + 1, end).replace(/\\([`$\\])/g, '$1'));
  word.dynamic = true;
  return end + 1;
}

function readDouble(text, start, word) {
  let index = start;
  while (index < text.length) {
    const char = text[index];
    if (char === '"') return index + 1;
    if (char === '\\' && text[index + 1] === '\n') index += 2;
    else if (char === '\\' && index + 1 < text.length && '$`"\\'.includes(text[index + 1])) {
      word.text += text[index + 1];
      index += 2;
    } else if (char === '`') index = readBacktick(text, index, word);
    else if (char === '$' && text[index + 1] !== '"' && text[index + 1] !== "'") index = readDollar(text, index, word);
    else {
      word.text += char;
      index += 1;
    }
  }
  throw new Unreadable();
}

/** Reads one word from `start`; answers it and the index after it. */
export function readWord(text, start) {
  const word = newWord();
  let brace = -1;
  let list = false;
  let bracket = false;
  let index = start;
  while (index < text.length && !BREAKS.has(text[index])) {
    const char = text[index];
    if (char === '\\') {
      if (text[index + 1] !== '\n') word.text += text[index + 1] ?? '\\';
      word.quoted = true;
      index += 2;
    } else if (char === "'") {
      const end = text.indexOf("'", index + 1);
      if (end < 0) throw new Unreadable();
      word.text += text.slice(index + 1, end);
      word.quoted = true;
      index = end + 1;
    } else if (char === '"') {
      word.quoted = true;
      index = readDouble(text, index + 1, word);
    } else if (char === '`') index = readBacktick(text, index, word);
    else if (char === '$') index = readDollar(text, index, word);
    else {
      if (char === '~' && index === start) word.dynamic = true;
      if (char === '*' || char === '?' || (char === ']' && bracket)) word.glob = true;
      if (char === '[') bracket = true;
      if (char === '{') [brace, list] = [word.text.length, false];
      if (char === ',' && brace >= 0) list = true;
      if (char === '}' && brace >= 0) {
        if (list || word.text.slice(brace).includes('..')) word.dynamic = true;
        brace = -1;
      }
      word.text += char;
      index += 1;
    }
  }
  word.raw = text.slice(start, index);
  return [word, index];
}

/** The command substitutions of an unquoted heredoc body. */
function bodySubs(body) {
  const holder = newWord();
  for (let index = 0; index < body.length; ) {
    if (body[index] === '\\') index += 2;
    else if (body[index] === '`') index = readBacktick(body, index, holder);
    else if (body[index] === '$') index = readDollar(body, index, holder);
    else index += 1;
  }
  return holder.subs;
}

function readBodies(text, start, pending) {
  let index = start;
  while (pending.length > 0) {
    const token = pending.shift();
    const lines = [];
    while (index < text.length) {
      const end = text.indexOf('\n', index) < 0 ? text.length : text.indexOf('\n', index);
      const line = text.slice(index, end).replace(/\r$/, '');
      index = Math.min(end + 1, text.length);
      if ((token.heredoc.strip ? line.replace(/^\t+/, '') : line) === token.heredoc.delimiter) break;
      lines.push(line);
    }
    token.heredoc.body = lines.join('\n');
    token.subs = token.heredoc.quoted ? [] : bodySubs(token.heredoc.body);
  }
  return index;
}

function skipBlanks(text, start) {
  let index = start;
  while (text[index] === ' ' || text[index] === '\t') index += 1;
  return index;
}

/** The tokens of a bash command: `word`, `op`, `redirect` (with its heredoc) and `arith`. */
export function lexBash(text) {
  const tokens = [];
  const pending = [];
  let index = 0;
  let commandStart = true;
  while (index < text.length) {
    const char = text[index];
    if (char === ' ' || char === '\t' || char === '\r') index += 1;
    else if (char === '\\' && text[index + 1] === '\n') index += 2;
    else if (char === '\n') {
      tokens.push({ kind: 'op', op: '\n' });
      index = readBodies(text, index + 1, pending);
      commandStart = true;
    } else if (char === '#') {
      while (index < text.length && text[index] !== '\n') index += 1;
    } else if (commandStart && text.startsWith('((', index)) {
      const end = closeArithmetic(text, index + 2);
      refuseHidden(text.slice(index + 2, end));
      tokens.push({ kind: 'arith' });
      index = end + 2;
      commandStart = false;
    } else if ((char === '<' || char === '>') && text[index + 1] === '(') {
      const end = closeParen(text, index + 2);
      tokens.push({ ...newWord(), text: '/dev/fd/63', raw: text.slice(index, end + 1), dynamic: true, quoted: true, subs: [text.slice(index + 2, end)] });
      index = end + 1;
      commandStart = false;
    } else {
      const fd = /^\d+(?=[<>])/.exec(text.slice(index, index + 12));
      const at = fd ? index + fd[0].length : index;
      const redirect = REDIRECTS.find((op) => text.startsWith(op, at));
      const operator = redirect || fd ? null : OPERATORS.find((op) => text.startsWith(op, index));
      if (redirect) {
        const token = { kind: 'redirect', op: redirect, fd: fd ? Number(fd[0]) : null };
        tokens.push(token);
        index = at + redirect.length;
        if (redirect === '<<' || redirect === '<<-') {
          const [delimiter, end] = readWord(text, skipBlanks(text, index));
          if (delimiter.raw === '') throw new Unreadable();
          token.target = delimiter;
          token.heredoc = { delimiter: delimiter.text, quoted: delimiter.quoted, strip: redirect === '<<-' };
          pending.push(token);
          index = end;
        }
      } else if (operator) {
        tokens.push({ kind: 'op', op: operator });
        index += operator.length;
        commandStart = operator !== ')';
      } else {
        const [word, end] = readWord(text, index);
        tokens.push(word);
        index = end;
        commandStart = !word.quoted && KEYWORDS.has(word.text);
      }
    }
  }
  readBodies(text, index, pending);
  return tokens;
}
