// The lines of a run in the machine's history, `started` and `finished` under a key of their own: each appended with one write, with no lock and no housekeeping, and never stopping the run.

import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { openHistory } from './history.mjs';
import { once } from './files.mjs';
import { appendToMonth, monthOf, monthsFolder } from './months.mjs';

export const RUN_EVENTS = ['started', 'finished'];
const STARTED_FIELDS = ['repo', 'project', 'holder', 'agent', 'kind', 'command', 'commit', 'machine', 'resource', 'place'];
const FINISHED_FIELDS = ['result', 'exitCode', 'ms', 'limitMs', 'short', 'capacity', 'containerMs'];

export const isRunLine = (line) => RUN_EVENTS.includes(line?.event);

const writeError = (text) => process.stderr.write(`${text}\n`);

const picked = (fields, names) => Object.fromEntries(names.filter((name) => fields[name] !== undefined).map((name) => [name, fields[name]]));

/** Appends `line` to the file of its month in `dir` at one attempt; one that cannot be written is dropped with one line on `err`. True when it was written. */
export function appendRun(dir, line, err = writeError) {
  try {
    mkdirSync(monthsFolder(dir), { recursive: true });
    appendToMonth(dir, monthOf(line.at), [Buffer.from(JSON.stringify(line))], { attempt: once });
    return true;
  } catch (error) {
    err(`resources history: a run was not written: ${error.code ?? error.message} at ${error.dest ?? error.path ?? dir}`);
    return false;
  }
}

/** Writes the `started` line of a run with `fields` at the time of `now` and answers `{ key, line, finish(end) }`; `finish` writes the `finished` line with the same fields and those of `end`, and answers it, or null when it was not written. */
export function startRun(dir, fields, { now = Date.now, err = writeError } = {}) {
  const key = `run|${randomBytes(6).toString('hex')}`;
  const own = picked(fields, STARTED_FIELDS);
  const at = () => new Date(now()).toISOString();
  const line = { at: at(), event: 'started', key, ...own };
  const written = appendRun(dir, line, err);
  return {
    key,
    written,
    finish(end) {
      const finished = { at: at(), event: 'finished', key, ...own, ...picked(end, FINISHED_FIELDS) };
      return appendRun(dir, finished, err) ? finished : null;
    },
  };
}

/** The `finished` lines of the newest month on the disk and the one before it in `dir`, oldest first; none when the history cannot be read. */
export function finishedRuns(dir, now = Date.now) {
  try {
    return openHistory(dir, { now }).recent().filter((line) => line.event === 'finished' && typeof line.key === 'string');
  } catch {
    return [];
  }
}
