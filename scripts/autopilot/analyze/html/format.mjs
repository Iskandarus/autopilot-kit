// Small formatters of the HTML report: escaping, short token counts, dates, durations and shares.

import { text } from '../../service/texts.mjs';

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const UNITS = [[1e9, 'B', 2], [1e6, 'M', 1], [1e3, 'K', 1]];
const DATE_LENGTH = 10;
const MINUTE_END = 16;

export const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ENTITIES[char]);

export function shortTokens(count) {
  if (!Number.isFinite(count)) return 'n/a';
  for (const [size, unit, digits] of UNITS) {
    if (count >= size) return `${(count / size).toFixed(digits)} ${unit}`;
  }
  return String(count);
}

export const dateOf = (iso) => String(iso).slice(0, DATE_LENGTH);
export const dateTimeOf = (iso) => `${dateOf(iso)} ${String(iso).slice(DATE_LENGTH + 1, MINUTE_END)}`;
export const percentOf = (value) => (value === null || value === undefined ? text('captionUnknownValue') : `${Math.round(value * 10) / 10}%`);
export const ratioPercent = (ratio) => (ratio === null || ratio === undefined ? text('captionUnknownValue') : `${Math.round(ratio * 100)}%`);
export const minutesOf = (count) => (count === null || count === undefined ? text('reportDurationUnknown') : text('reportDuration', { count }));
export const issueLabel = (key, titles) => (titles[key] ? `#${key} ${titles[key]}` : `#${key}`);
export const unknown = () => text('captionUnknownValue');
