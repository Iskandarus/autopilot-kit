// The full tables of the report, folded under details: Russian headings, every row kept, token counts written short.

import { escape, shortTokens } from '../../format.mjs';
import { label } from './labels.mjs';

const TOKEN_COLUMNS = new Set(['Input', 'Output', 'Cache writes', 'Cache reads']);

const cellsOf = (row, head) => row.map((cell, index) => (TOKEN_COLUMNS.has(head[index]) && typeof cell === 'number' ? shortTokens(cell) : cell));

function tableHtml({ title, head, rows }) {
  const line = (tag, cells) => `<tr>${cells.map((cell) => `<${tag}>${escape(cell ?? 'n/a')}</${tag}>`).join('')}</tr>`;
  const grid = `<div class="wide"><table>${line('th', head.map(label))}${rows.map((row) => line('td', cellsOf(row, head))).join('')}</table></div>`;
  return `<details><summary>${escape(label(title))}</summary>${grid}</details>`;
}

export const tablesHtml = (tables) => tables.map(tableHtml).join('');
