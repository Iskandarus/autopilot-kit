// The parts of a shell command text, each as its words: split at `&&`, `||`, `;`, `|`, `&`, brackets and line ends outside quotes, the quotes taken off, and redirections, comments and here-document bodies left out.

const SPACES = [' ', '\t', '\r'];
const SEPARATORS = [';', '|', '&', '(', ')'];
const DIGITS = /^\d+$/;

const lineEnd = (text, from) => {
  const found = text.indexOf('\n', from);
  return found < 0 ? text.length : found;
};

/** The text of the quote that opens at `start` with its quote mark taken off, and the index past its end; an unclosed one runs to the end of `text`. */
function quoted(text, start, escape) {
  const mark = text[start];
  let inner = '';
  let index = start + 1;
  while (index < text.length && text[index] !== mark) {
    if (mark === '"' && text[index] === escape && (text[index + 1] === '"' || text[index + 1] === escape)) index += 1;
    inner += text[index];
    index += 1;
  }
  return { inner, next: index + 1 };
}

/** The index past the bodies of the here-documents `delimiters`, read line by line from `from`. */
function pastBodies(text, from, delimiters) {
  let index = from;
  for (const delimiter of delimiters) {
    for (;;) {
      if (index >= text.length) return text.length;
      const end = lineEnd(text, index);
      const line = text.slice(index, end).replace(/\r$/, '').replace(/^\t+/, '');
      index = end + 1;
      if (line === delimiter) break;
    }
  }
  return index;
}

/** The operator of a redirection that starts at `start`: the index past it and what the word after it is, `drop` for a file, `heredoc` for the delimiter of a here-document, or none for one that names a descriptor. */
function redirection(text, start) {
  let index = start;
  if (text.startsWith('<<<', index)) return { next: index + 3, target: 'drop' };
  if (text.startsWith('<<', index)) return { next: index + (text[index + 2] === '-' ? 3 : 2), target: 'heredoc' };
  index += text[index + 1] === text[index] || text[index + 1] === '|' ? 2 : 1;
  if (text[index] !== '&') return { next: index, target: 'drop' };
  index += 1;
  const from = index;
  while (index < text.length && /[\d-]/.test(text[index])) index += 1;
  return { next: index, target: index > from ? null : 'drop' };
}

/** The parts of the command `text`, each a list of its words; `escape` is the character that escapes the next one, `\` in Bash and the backtick in PowerShell. */
export function partsOf(text, escape = '\\') {
  const parts = [];
  const delimiters = [];
  let words = [];
  let word = null;
  let target = null;
  const endWord = () => {
    if (word === null) return;
    if (target === 'heredoc') delimiters.push(word);
    else if (target !== 'drop') words.push(word);
    target = null;
    word = null;
  };
  const endPart = () => {
    endWord();
    target = null;
    if (words.length > 0) parts.push(words);
    words = [];
  };
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (char === escape) {
      if (text[index + 1] !== '\n') word = (word ?? '') + (text[index + 1] ?? '');
      index += 2;
    } else if (char === '"' || char === "'") {
      const { inner, next } = quoted(text, index, escape);
      word = (word ?? '') + inner;
      index = next;
    } else if (char === '\n') {
      endPart();
      index = delimiters.length > 0 ? pastBodies(text, index + 1, delimiters.splice(0)) : index + 1;
    } else if (SPACES.includes(char)) {
      endWord();
      index += 1;
    } else if (SEPARATORS.includes(char)) {
      endPart();
      index += 1;
    } else if (char === '#' && word === null) {
      index = lineEnd(text, index);
    } else if (char === '>' || char === '<') {
      if (word !== null && DIGITS.test(word)) word = null;
      else endWord();
      const found = redirection(text, index);
      target = found.target;
      index = found.next;
    } else {
      word = (word ?? '') + char;
      index += 1;
    }
  }
  endPart();
  return parts;
}
