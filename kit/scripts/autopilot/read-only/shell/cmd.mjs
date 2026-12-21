// Reads a cmd.exe command into statements, pipelines and words: double quotes, caret escapes, %variables% and redirects.

import { Unreadable } from '../reasons.mjs';

const ENDS = new Set([' ', '\t', '\r', '\n', '&', '|', '<', '>', '(', ')']);
const REDIRECT = /^([0-9])?(>>|>)(&[0-9])?/;

function readWord(text, start) {
  const word = { kind: 'word', text: '', raw: '', dynamic: false, glob: false, quoted: false, subs: [] };
  let index = start;
  while (index < text.length && !ENDS.has(text[index])) {
    const char = text[index];
    if (char === '^') {
      word.text += text[index + 1] ?? '';
      index += 2;
    } else if (char === '"') {
      const end = text.indexOf('"', index + 1);
      if (end < 0) throw new Unreadable();
      word.text += text.slice(index + 1, end);
      word.quoted = true;
      index = end + 1;
    } else if ((char === '%' || char === '!') && /^([%!])[^%!\s]+\1/.test(text.slice(index))) {
      index = text.indexOf(char, index + 1) + 1;
      word.dynamic = true;
    } else {
      if (char === '*' || char === '?') word.glob = true;
      word.text += char;
      index += 1;
    }
  }
  word.raw = text.slice(start, index);
  return [word, index];
}

/** The statements of a cmd.exe command as items of `{pipeline, sep}`; `&` and parentheses run in sequence. */
export function parseCmd(text) {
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
    else if (rest.startsWith('&&') || rest.startsWith('||')) {
      endStatement(rest.slice(0, 2));
      index += 2;
    } else if (char === '&' || char === '\n' || char === '(' || char === ')') {
      endStatement(';');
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
    else {
      const [word, end] = readWord(text, index);
      command.words.push(word);
      index = end;
    }
  }
  endStatement(null);
  return items;
}
