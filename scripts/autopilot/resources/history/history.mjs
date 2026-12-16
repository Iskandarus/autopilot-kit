// The history of the machine's shared resources: written one file per month, the single file drained and the oldest months swept at the first write of a UTC day.

import { mkdirSync } from 'node:fs';
import { appendToMonth, monthOf, monthsFolder, monthsIn, readMonth, sweepMonths } from './months.mjs';
import { drain, owed, parsed, readSplit, undrained } from './split.mjs';

const LOOKED_UP_MONTHS = 2;

/** What `action`, the `step` of the housekeeping, answers, or false and one line on stderr when it fails: it never stops a place of the queue. */
function housekeeping(step, action) {
  try {
    return action();
  } catch (error) {
    const path = error.dest ?? error.path;
    const what = error.code && path ? `${error.code} at ${path}` : error.message;
    process.stderr.write(`resources history: the ${step} failed: ${what}\n`);
    return false;
  }
}

/** The newest month and the one before it, on the disk and up to `monthNow`, so a month a wrong clock made hides none. */
function lookedUp(months, monthNow) {
  const upToNow = months.filter((month) => month <= monthNow);
  const recent = new Set([...months.slice(-LOOKED_UP_MONTHS), ...upToNow.slice(-LOOKED_UP_MONTHS)]);
  return months.filter((month) => recent.has(month));
}

/** The lines by their time, one without a time staying behind the line before it. */
function inOrder(lines) {
  let at = 0;
  return lines
    .map((line) => {
      const time = Date.parse(line.at);
      at = Number.isFinite(time) ? time : at;
      return { line, at };
    })
    .sort((a, b) => a.at - b.at)
    .map(({ line }) => line);
}

/** The history in `dir` on the given clock; `append` is called under the lock of the state. */
export function openHistory(dir, { now }) {
  const today = () => new Date(now()).toISOString().slice(0, 10);

  function startDay(day) {
    if (readSplit(dir).day === day) return false;
    drain(dir, day);
    return true;
  }

  function linesOf(pickMonths) {
    const monthNow = monthOf(today());
    const tail = undrained(dir, monthNow);
    const held = pickMonths(monthsIn(dir), monthNow).flatMap((month) => readMonth(dir, month));
    return inOrder([...held, ...owed(dir, tail, held)].map((row) => parsed(row.text)).filter(Boolean));
  }

  return {
    /** The lines of the newest month, the one before it and the undrained part of the single file that parse, oldest first and each once. */
    recent: () => linesOf(lookedUp),
    /** The lines of every month and the undrained part of the single file that parse, oldest first and each once. */
    all: () => linesOf((months) => months),
    append(lines) {
      const day = today();
      mkdirSync(monthsFolder(dir), { recursive: true });
      const started = housekeeping('drain', () => startDay(day));
      for (const [month, own] of Map.groupBy(lines, (line) => monthOf(line.at) ?? monthOf(day))) {
        appendToMonth(dir, month, own.map((line) => Buffer.from(JSON.stringify(line))));
      }
      if (started) housekeeping('sweep', () => sweepMonths(dir, monthOf(day)));
    },
  };
}
