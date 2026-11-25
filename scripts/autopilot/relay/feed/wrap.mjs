// Breaks a line at word boundaries to the terminal width, keeping its leading whitespace on every continuation.

const MIN_COLUMNS = 4;

const chunks = (chars, size) => Array.from({ length: Math.ceil(chars.length / size) }, (_, index) => chars.slice(index * size, (index + 1) * size).join(''));

export function wrapTo(text, columns) {
  if (!Number.isInteger(columns) || columns < MIN_COLUMNS || Array.from(text).length <= columns) return [text];
  const leading = text.match(/^\s*/)[0];
  const indent = Array.from(leading).length < columns ? leading : '';
  const width = columns - Array.from(indent).length;
  const lines = [];
  let current = '';
  const flush = () => {
    if (current !== '') lines.push(`${indent}${current}`);
    current = '';
  };
  for (const word of text.trim().split(/\s+/)) {
    const size = Array.from(word).length;
    if (size > width) {
      flush();
      const parts = chunks(Array.from(word), width);
      current = parts.pop();
      parts.forEach((part) => lines.push(`${indent}${part}`));
    } else if (current === '') {
      current = word;
    } else if (Array.from(current).length + 1 + size <= width) {
      current = `${current} ${word}`;
    } else {
      flush();
      current = word;
    }
  }
  flush();
  return lines.length > 0 ? lines : [text];
}
