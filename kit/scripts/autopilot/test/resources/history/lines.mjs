// Reads the history of the machine's resources as it stands on the disk of a test: the month files and a single file a test or a foreign writer wrote, the lines of places apart from those of runs.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const RUN_EVENTS = ['started', 'finished'];
const COUNTED = ['passed', 'failed', 'timedOut'];

const linesOf = (file) => readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));

/** The month files of the history, oldest first. */
export function monthFiles(dir) {
  const folder = join(dir, 'resources-history');
  return existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith('.jsonl')).sort().map((name) => join(folder, name)) : [];
}

const allLines = (dir) => {
  const single = join(dir, 'resources-history.jsonl');
  return [...monthFiles(dir), ...(existsSync(single) ? [single] : [])].flatMap(linesOf);
};

/** The lines of every month, and after them those of the single file, but the lines of runs. */
export const historyLines = (dir) => allLines(dir).filter((line) => !RUN_EVENTS.includes(line.event));

/** The `started` and `finished` lines of runs, in the order they stand. */
export const runLines = (dir) => allLines(dir).filter((line) => RUN_EVENTS.includes(line.event));

const onThisComputer = (line) => !String(line.resource ?? '').startsWith('cloud:') && !String(line.machine ?? '').includes('/');

/** The finished runs as the older `history.json` held them: `{ outcome, ms, at }` by `<kind> :: <command>`, a free run by its kind alone, only those on this computer that ended by themselves or by their limit. */
export function runsByCheck(dir) {
  const byCheck = {};
  for (const line of runLines(dir).filter((run) => run.event === 'finished' && COUNTED.includes(run.result) && onThisComputer(run))) {
    const key = line.command === undefined ? line.kind : `${line.kind} :: ${line.command}`;
    (byCheck[key] ??= []).push({ outcome: line.result, ms: line.ms, at: line.at });
  }
  return byCheck;
}
