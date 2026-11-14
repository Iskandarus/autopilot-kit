// Inline SVG bar charts with a title, a description holding the numbers and a text label on every bar; a bar may link to its row.

import { text } from '../../../service/texts.mjs';
import { escape } from '../format.mjs';

const WIDTH = 360;
const ROW = 44;
const TOP = 6;
const BAR_MAX = 290;
const BAR_HEIGHT = 10;
const LABEL_MAX = 40;

const clip = (label) => (label.length > LABEL_MAX ? `${label.slice(0, LABEL_MAX - 3)}...` : label);

function barRow({ label, value, shown, href }, index, peak) {
  const top = TOP + index * ROW;
  const width = value > 0 ? Math.max(Math.round((value / peak) * BAR_MAX), 2) : 0;
  const bar = [
    `<rect class="hit" x="0" y="${top}" width="${WIDTH}" height="${ROW}"/>`,
    `<text class="lbl" x="0" y="${top + 16}">${escape(clip(label))}</text>`,
    `<rect class="bar" x="0" y="${top + 24}" width="${width}" height="${BAR_HEIGHT}" rx="2"/>`,
    `<text class="val" x="${width + 6}" y="${top + 34}">${escape(shown)}</text>`,
  ].join('');
  return href ? `<a href="${escape(href)}">${bar}</a>` : `<g>${bar}</g>`;
}

/** rows: { label, value (number, 0 for unknown), shown (text), href (optional) }; series: 1 to 4. */
export function chart({ id, title, series, rows }) {
  const items = rows.length > 0 ? rows : [{ label: text('reportNoData'), value: 0, shown: '' }];
  const peak = Math.max(...items.map((row) => row.value), 1);
  const numbers = rows.map((row) => `${row.label}: ${row.shown}`).join('; ');
  const body = items.map((row, index) => barRow(row, index, peak)).join('');
  const height = TOP + items.length * ROW;
  const caption = `<figcaption>${escape(title)}</figcaption>`;
  return `<figure class="card">${caption}<svg class="chart s${series}" viewBox="0 0 ${WIDTH} ${height}" role="img" aria-labelledby="${id}-t ${id}-d"><title id="${id}-t">${escape(title)}</title><desc id="${id}-d">${escape(numbers || text('reportNoData'))}</desc>${body}</svg></figure>`;
}
