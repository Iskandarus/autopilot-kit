// Reads the YAML frontmatter of a skill or an agent file: maps, lists, flow lists and scalars, the subset these files use.

const indentOf = (line) => line.length - line.trimStart().length;

function scalar(text) {
  const value = text.trim();
  if (value === '') return null;
  if (/^\[.*\]$/.test(value)) return value.slice(1, -1).split(',').map((item) => scalar(item)).filter((item) => item !== null);
  if (/^"(.*)"$/.test(value)) return JSON.parse(value);
  if (/^'(.*)'$/.test(value)) return value.slice(1, -1).replace(/''/g, "'");
  if (value === 'true' || value === 'false') return value === 'true';
  if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  return value;
}

function block(lines, start, indent) {
  const first = lines[start];
  if (first !== undefined && indentOf(first) === indent && first.trimStart().startsWith('- ')) return list(lines, start, indent);
  return map(lines, start, indent);
}

function entry(lines, index, indent, text, target) {
  const colon = text.indexOf(':');
  const key = text.slice(0, colon).trim();
  const rest = text.slice(colon + 1);
  if (rest.trim() !== '') {
    target[key] = scalar(rest);
    return index + 1;
  }
  const next = lines[index + 1];
  if (next === undefined || indentOf(next) < indent || (indentOf(next) === indent && !next.trimStart().startsWith('- '))) {
    target[key] = null;
    return index + 1;
  }
  const [value, end] = block(lines, index + 1, indentOf(next));
  target[key] = value;
  return end;
}

function map(lines, start, indent) {
  const result = {};
  let index = start;
  while (index < lines.length && indentOf(lines[index]) === indent && !lines[index].trimStart().startsWith('- ')) index = entry(lines, index, indent, lines[index].trim(), result);
  return [result, index];
}

function list(lines, start, indent) {
  const result = [];
  let index = start;
  while (index < lines.length && indentOf(lines[index]) === indent && lines[index].trimStart().startsWith('- ')) {
    const text = lines[index].trimStart().slice(2);
    if (!/^[\w-]+:/.test(text)) {
      result.push(scalar(text));
      index += 1;
      continue;
    }
    const item = {};
    const inner = indent + 2;
    index = entry(lines, index, inner, text, item);
    while (index < lines.length && indentOf(lines[index]) === inner && !lines[index].trimStart().startsWith('- ')) index = entry(lines, index, inner, lines[index].trim(), item);
    result.push(item);
  }
  return [result, index];
}

/** The frontmatter of `text` as an object, or null when it has none. */
export function frontmatter(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines[0] !== '---') return null;
  const end = lines.indexOf('---', 1);
  if (end < 0) return null;
  const body = lines.slice(1, end).filter((line) => line.trim() !== '' && !line.trimStart().startsWith('#'));
  return map(body, 0, 0)[0];
}
