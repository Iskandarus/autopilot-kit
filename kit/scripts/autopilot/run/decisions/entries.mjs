// The entries of a decisions file: lines starting "- " with their indented continuation lines.

const NAME_LENGTH = 100;

export function entriesOf(text) {
  const entries = [];
  for (const line of text.split('\n')) {
    if (line.startsWith('- ')) entries.push([line]);
    else if (entries.length > 0 && line !== '') entries.at(-1).push(line);
  }
  return entries.map((lines) => lines.join('\n'));
}

export const nameOf = (entry) => entry.slice(2).split('\n')[0].slice(0, NAME_LENGTH);
export const bytesOf = (entry) => Buffer.byteLength(`${entry}\n`);
