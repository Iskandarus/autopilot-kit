// The month files of the machine's history, `resources-history/<YYYY-MM>.jsonl`, and the sweep that keeps the six newest.

import { readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { appendOnce, once, readFrom, retried } from './files.mjs';

export const MONTHS_FOLDER = 'resources-history';
export const KEPT_MONTHS = 6;
const MONTH = /^\d{4}-(?:0[1-9]|1[0-2])$/;
const SUFFIX = '.jsonl';
const LINE_END = 10;

export const monthsFolder = (dir) => join(dir, MONTHS_FOLDER);
const monthFile = (dir, month) => join(monthsFolder(dir), `${month}${SUFFIX}`);

/** The UTC month of an ISO time as `YYYY-MM`, or null when it names none. */
export function monthOf(at) {
  const time = typeof at === 'string' ? Date.parse(at) : NaN;
  const month = Number.isFinite(time) ? new Date(time).toISOString().slice(0, 7) : '';
  return MONTH.test(month) ? month : null;
}

/** The months that have a file, oldest first. */
export function monthsIn(dir, attempt = retried) {
  let found;
  try {
    found = attempt(() => readdirSync(monthsFolder(dir), { withFileTypes: true }));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  return found
    .filter((entry) => entry.isFile() && entry.name.endsWith(SUFFIX))
    .map((entry) => entry.name.slice(0, -SUFFIX.length))
    .filter((name) => MONTH.test(name))
    .sort();
}

/** The lines of `bytes` that are not blank, each with its own bytes and its text, without the line end. */
export function rowsOf(bytes) {
  const rows = [];
  for (let start = 0; start < bytes.length;) {
    const found = bytes.indexOf(LINE_END, start);
    const end = found < 0 ? bytes.length : found;
    const text = bytes.toString('utf8', start, end);
    if (text.trim()) rows.push({ bytes: bytes.subarray(start, end), text });
    start = end + 1;
  }
  return rows;
}

export const readMonth = (dir, month, attempt = retried) => rowsOf(readFrom(monthFile(dir, month), 0, attempt) ?? Buffer.alloc(0));

/** Appends whole lines to the file of `month`, on a line of their own when a stopped writer left the last one half written. */
export function appendToMonth(dir, month, lines, { flush = false, attempt = retried } = {}) {
  const file = monthFile(dir, month);
  const last = readFrom(file, -1, attempt);
  const halfWritten = last !== null && last.length > 0 && last[0] !== LINE_END;
  const lineEnd = Buffer.from('\n');
  const bytes = Buffer.concat([...(halfWritten ? [lineEnd] : []), ...lines.flatMap((line) => [line, lineEnd])]);
  appendOnce(file, bytes, { flush, attempt });
}

/** Deletes the month files past the newest `KEPT_MONTHS`, counted on the disk and not from the clock, and never `monthNow`, the clock's own. */
export function sweepMonths(dir, monthNow) {
  const past = monthsIn(dir, once).slice(0, -KEPT_MONTHS);
  for (const month of past.filter((name) => name !== monthNow)) unlinkSync(monthFile(dir, month));
}
