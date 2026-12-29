// The given texts of a plan as HTML: escaped, with code spans, and for a long text its lists.

const CODE_SPAN = /(?<!`)`([^`\n]+)`(?!`)/;
const LINE_END = /\r\n|\r|\n/;
const ITEM = /^\s*- (?:\[[ x]\](?:\s+|$))?(.*)$/s;
const ESCAPED = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };

const escaped = (value) => value.replace(/[&<>"']/g, (character) => ESCAPED[character]);

/** `value` escaped, each code span on one line in `code`. */
export const inline = (value) => value.split(CODE_SPAN).map((piece, index) => (index % 2 === 1 ? `<code>${escaped(piece)}</code>` : escaped(piece))).join('');

export const list = (items) => `<ul>\n${items.map((item) => `<li>${inline(item)}</li>`).join('\n')}\n</ul>`;

const SHOWN = {
  item: (lines) => list(lines.map((line) => ITEM.exec(line)[1])),
  line: (lines) => `<p class="text">${lines.map(inline).join('\n')}</p>`,
  blank: () => '',
};

const kindOf = (line) => {
  if (line.trim() === '') return 'blank';
  return ITEM.test(line) ? 'item' : 'line';
};

/** A text of many lines: each run of list lines a list with its tick boxes left out, every other line as it is. */
export function longText(value) {
  const runs = [];
  for (const line of value.split(LINE_END)) {
    const kind = kindOf(line);
    if (runs.at(-1)?.kind === kind) runs.at(-1).lines.push(line);
    else runs.push({ kind, lines: [line] });
  }
  return runs.map(({ kind, lines }) => SHOWN[kind](lines)).filter(Boolean).join('\n');
}
