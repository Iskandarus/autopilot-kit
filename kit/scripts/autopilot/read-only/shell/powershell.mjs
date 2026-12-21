// Reads a PowerShell command into statements, pipelines and words: quotes, here-strings, escapes, comments, redirects, and the code inside parentheses, subexpressions and script blocks as commands of their own.

import { Unreadable } from '../reasons.mjs';

const ENDS = new Set([' ', '\t', '\r', '\n', ';', '|', '&', '<', '>', ')', '}']);
const PAIRS = { '(': ')', '{': '}' };

const newWord = () => ({ kind: 'word', text: '', raw: '', dynamic: false, glob: false, quoted: false, subs: [] });

function closeSingle(text, start) {
  for (let index = start; index < text.length; index += 1) {
    if (text[index] !== "'") continue;
    if (text[index + 1] !== "'") return index;
    index += 1;
  }
  throw new Unreadable();
}

function closeDouble(text, start) {
  for (let index = start; index < text.length; index += 1) {
    if (text[index] === '`') index += 1;
    else if (text[index] === '$' && text[index + 1] === '(') index = closeGroup(text, index + 2, '(');
    else if (text[index] === '"') {
      if (text[index + 1] !== '"') return index;
      index += 1;
    }
  }
  throw new Unreadable();
}

/** The index of the bracket that closes `open`, whose inside starts at `start`. */
function closeGroup(text, start, open) {
  const close = PAIRS[open];
  let depth = 1;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (char === '`') index += 1;
    else if (char === "'") index = closeSingle(text, index + 1);
    else if (char === '"') index = closeDouble(text, index + 1);
    else if (char === open) depth += 1;
    else if (char === close && --depth === 0) return index;
  }
  throw new Unreadable();
}

function readVariable(text, start, word) {
  const next = text[start + 1];
  if (next === '(') {
    const end = closeGroup(text, start + 2, '(');
    word.subs.push(text.slice(start + 2, end));
    word.dynamic = true;
    return end + 1;
  }
  if (next === '{') {
    const end = text.indexOf('}', start + 2);
    if (end < 0) throw new Unreadable();
    word.dynamic = true;
    return end + 1;
  }
  const name = /^[\w:?^$]+/.exec(text.slice(start + 1));
  if (!name) {
    word.text += '$';
    return start + 1;
  }
  word.dynamic = true;
  return start + 1 + name[0].length;
}

function readExpandable(text, start, end, word) {
  for (let index = start; index < end; ) {
    const char = text[index];
    if (char === '`') {
      word.text += text[index + 1] ?? '';
      index += 2;
    } else if (char === '$') index = readVariable(text, index, word);
    else if (char === '"' && text[index + 1] === '"') {
      word.text += '"';
      index += 2;
    } else {
      word.text += char;
      index += 1;
    }
  }
}

function readHereString(text, start, word) {
  const quote = text[start + 1];
  const end = text.indexOf(`\n${quote}@`, start + 2);
  if (end < 0) throw new Unreadable();
  const body = text.slice(text.indexOf('\n', start) + 1, end).replace(/\r$/, '');
  if (quote === "'") word.text += body;
  else readExpandable(body, 0, body.length, word);
  word.quoted = true;
  return end + 3;
}

function readWord(text, start) {
  const word = newWord();
  let index = start;
  while (index < text.length && !(ENDS.has(text[index]) && !(text[index] === '&' && index === start))) {
    const char = text[index];
    const next = text[index + 1];
    if (char === '&') {
      word.text += char;
      index += 1;
      break;
    }
    if (char === '`') {
      word.text += next ?? '';
      word.quoted = true;
      index += 2;
    } else if (char === "'") {
      const end = closeSingle(text, index + 1);
      word.text += text.slice(index + 1, end).replace(/''/g, "'");
      word.quoted = true;
      index = end + 1;
    } else if (char === '"') {
      const end = closeDouble(text, index + 1);
      readExpandable(text, index + 1, end, word);
      word.quoted = true;
      index = end + 1;
    } else if (char === '@' && (next === "'" || next === '"') && /^\r?\n/.test(text.slice(index + 2))) index = readHereString(text, index, word);
    else if (char === '$') index = readVariable(text, index, word);
    else if (char === '(' || char === '{' || (char === '@' && next === '(')) {
      const open = char === '@' ? '(' : char;
      const inside = char === '@' ? index + 2 : index + 1;
      const end = closeGroup(text, inside, open);
      word.subs.push(text.slice(inside, end));
      word.dynamic = true;
      index = end + 1;
    } else {
      if (char === '*' || char === '?') word.glob = true;
      word.text += char;
      index += 1;
    }
  }
  word.raw = text.slice(start, index);
  return [word, index];
}

const REDIRECT = /^([0-9*])?(>>|>)(&[0-9])?/;

/** The statements of a PowerShell command as items of `{pipeline, sep}`, each pipeline a list of simple commands. */
export function parsePowerShell(text) {
  const items = [];
  let pipeline = [];
  let command = { kind: 'simple', words: [], redirects: [] };
  const endCommand = () => {
    const empty = command.words.length === 0 && command.redirects.length === 0;
    if (empty && pipeline.length > 0) throw new Unreadable();
    if (!empty) pipeline.push(command);
    command = { kind: 'simple', words: [], redirects: [] };
  };
  const endStatement = (sep) => {
    endCommand();
    if (pipeline.length > 0) items.push({ pipeline, sep, conditional: false });
    pipeline = [];
  };
  const target = (start) => {
    let index = start;
    while (text[index] === ' ' || text[index] === '\t') index += 1;
    const [word, end] = readWord(text, index);
    if (word.raw === '') throw new Unreadable();
    return [word, end];
  };
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    const rest = text.slice(index, index + 4);
    const redirect = REDIRECT.exec(rest);
    if (' \t\r'.includes(char)) index += 1;
    else if (char === '`' && /^`\r?\n/.test(rest)) index += rest[1] === '\r' ? 3 : 2;
    else if (rest.startsWith('<#')) {
      const end = text.indexOf('#>', index + 2);
      if (end < 0) throw new Unreadable();
      index = end + 2;
    } else if (char === '#') {
      while (index < text.length && text[index] !== '\n') index += 1;
    } else if (rest.startsWith('&&') || rest.startsWith('||')) {
      endStatement(rest.slice(0, 2));
      index += 2;
    } else if (char === '\n' || char === ';') {
      endStatement(char);
      index += 1;
    } else if (char === '|') {
      endCommand();
      if (pipeline.length === 0) throw new Unreadable();
      index += 1;
    } else if (redirect) {
      index += redirect[0].length;
      if (redirect[3]) continue;
      const [word, end] = target(index);
      command.redirects.push({ op: '>', fd: redirect[1] ?? null, target: word });
      index = end;
    } else if (char === '<') index = target(index + 1)[1];
    else if (char === ')' || char === '}') throw new Unreadable();
    else {
      const [word, end] = readWord(text, index);
      command.words.push(word);
      index = end;
    }
  }
  endStatement(null);
  return items;
}
