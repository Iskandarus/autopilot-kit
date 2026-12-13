// The drain of the single history file into the months: foreign writers go on appending to it, and it is only ever read here.

import { randomBytes } from 'node:crypto';
import { renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { naming, once, readFrom, readText, retried } from './files.mjs';
import { appendToMonth, monthOf, monthsFolder, readMonth, rowsOf } from './months.mjs';

export const SINGLE_FILE = 'resources-history.jsonl';
export const SPLIT_FILE = '.split.json';
const LINE_END = 10;
const NOTHING = Buffer.alloc(0);

const singleFile = (dir) => join(dir, SINGLE_FILE);
const splitFile = (dir) => join(monthsFolder(dir), SPLIT_FILE);

/** The object a line of JSON holds, or null when it holds none. */
export function parsed(text) {
  try {
    const value = JSON.parse(text);
    return value !== null && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

function splitText(dir) {
  try {
    return readText(splitFile(dir), once) ?? '';
  } catch {
    return '';
  }
}

/** How far the single file is drained: the byte `offset`, the `month` of the last line taken and the UTC `day` of the last drain; one that cannot be read counts as none, at offset 0. */
export function readSplit(dir) {
  const { offset, month, day } = parsed(splitText(dir)) ?? {};
  return { offset: Number.isSafeInteger(offset) && offset > 0 ? offset : 0, month: monthOf(month), day: day ?? null };
}

function writeSplit(dir, split) {
  const temp = `${splitFile(dir)}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    naming(temp, () => writeFileSync(temp, `${JSON.stringify(split)}\n`, { flush: true }));
    renameSync(temp, splitFile(dir));
  } finally {
    rmSync(temp, { force: true });
  }
}

/** The bytes of the single file that follow the drained ones, and where they start: 0 when the offset does not follow a line end, so the file is not the one that was drained. */
function readTail(dir, offset, attempt) {
  if (offset > 0) {
    const bytes = readFrom(singleFile(dir), offset - 1, attempt);
    if (bytes?.[0] === LINE_END) return { from: offset, bytes: bytes.subarray(1) };
  }
  return { from: 0, bytes: readFrom(singleFile(dir), 0, attempt) ?? NOTHING };
}

/** The whole lines of the single file not drained yet, each with its month: its own, else that of the line before it, else `monthNow`; `from` and `to` are the offsets around them. */
export function undrained(dir, monthNow, attempt = retried) {
  const split = readSplit(dir);
  const { from, bytes } = readTail(dir, split.offset, attempt);
  const whole = bytes.subarray(0, bytes.lastIndexOf(LINE_END) + 1);
  let month = split.month;
  const rows = rowsOf(whole).map((row) => {
    month = monthOf(parsed(row.text)?.at) ?? month ?? monthNow;
    return { ...row, month };
  });
  return { from, to: from + whole.length, month, rows };
}

/** The undrained `rows` that `held`, the rows of the months, does not hold yet; a line the single file holds more often than the months is still owed. */
export function owed(dir, { from, rows }, held, attempt = retried) {
  const texts = new Set(rows.map((row) => row.text));
  const taken = new Map();
  for (const { text } of held) if (texts.has(text)) taken.set(text, (taken.get(text) ?? 0) + 1);
  if (taken.size === 0) return rows;
  const drained = from > 0 ? rowsOf((readFrom(singleFile(dir), 0, attempt) ?? NOTHING).subarray(0, from)) : [];
  for (const { text } of drained) if (taken.has(text)) taken.set(text, taken.get(text) - 1);
  return rows.filter(({ text }) => {
    const left = taken.get(text) ?? 0;
    if (left > 0) taken.set(text, left - 1);
    return left <= 0;
  });
}

/** Copies the new lines of the single file into their months and only then moves the offset and marks `day`, so a stopped drain is repeated without doubling a line; each file step is tried once. */
export function drain(dir, day) {
  const tail = undrained(dir, monthOf(day), once);
  for (const [month, rows] of Map.groupBy(tail.rows, (row) => row.month)) {
    const missing = owed(dir, { from: tail.from, rows }, readMonth(dir, month, once), once);
    if (missing.length > 0) appendToMonth(dir, month, missing.map((row) => row.bytes), { flush: true, attempt: once });
  }
  writeSplit(dir, { offset: tail.to, month: tail.month, day });
}
