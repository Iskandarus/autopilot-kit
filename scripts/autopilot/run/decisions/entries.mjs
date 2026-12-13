// The entries of a decisions file: lines starting "- " with their indented continuation lines; a "## " heading ends the entry before it.

const NAME_LENGTH = 100;

export function entrySpans(text) {
  const spans = [];
  let offset = 0;
  let open = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('- ')) {
      spans.push({ start: offset, lines: [line] });
      open = true;
    } else if (line.startsWith('## ')) open = false;
    else if (open && line !== '') spans.at(-1).lines.push(line);
    offset += line.length + 1;
  }
  return spans;
}

export const endOf = (span, text) => Math.min(span.start + span.lines.join('\n').length + 1, text.length);

export const entriesOf = (text) => entrySpans(text).map((span) => span.lines.join('\n'));

export const nameOf = (entry) => entry.slice(2).split('\n')[0].slice(0, NAME_LENGTH);
