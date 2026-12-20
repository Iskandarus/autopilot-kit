// Clears the logs folder of the run: keeps the two session copies written last, the check logs of the tasks in the journal's State and the newest baseline log; drops the checks records of the tasks not in State.

import { lstatSync, readFileSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { recordsFolder } from '../../checks/record.mjs';
import { runFolder } from '../../run/journal.mjs';
import { tasksInFlight } from '../../run/in-flight/tasks.mjs';
import { IN_USE, linkOnTheWay } from './remove.mjs';

const KEPT_SESSIONS = 2;
const KEPT_BASELINES = 1;
const SESSION_COPY = /^session-.+\.jsonl$/;
const TASK_LOG = /^(?:ready|checks)-(\d+)-.+\.log$/;
const RECORD = /^(\d+)\.json$/;
const BASELINE_LOG = /^baseline-.+\.log$/;

function newest(folder, names, count) {
  return names.map((name) => ({ name, at: lstatSync(join(folder, name)).mtimeMs })).sort((one, other) => other.at - one.at).slice(0, count).map(({ name }) => name);
}

const filesIn = (folder) => readdirSync(folder).filter((name) => lstatSync(join(folder, name)).isFile());

const notInFlight = (names, pattern, inFlight) => names.filter((name) => {
  const issue = name.match(pattern)?.[1];
  return issue !== undefined && !inFlight.has(Number(issue));
});

function outdated(folder, inFlight) {
  const files = filesIn(folder);
  const sessions = files.filter((name) => SESSION_COPY.test(name));
  const baselines = files.filter((name) => BASELINE_LOG.test(name));
  const kept = new Set([...newest(folder, sessions, KEPT_SESSIONS), ...newest(folder, baselines, KEPT_BASELINES)]);
  return [...sessions, ...baselines].filter((name) => !kept.has(name)).concat(notInFlight(files, TASK_LOG, inFlight)).map((name) => ({ name, path: join(folder, name) }));
}

function outdatedRecords(base, folder, inFlight) {
  const { missing, link } = linkOnTheWay(base, folder);
  if (missing || link) return [];
  return notInFlight(filesIn(folder), RECORD, inFlight).map((name) => ({ name: `checks/${name}`, path: join(folder, name) }));
}

export function clearLogs(root, journal, { unlink = unlinkSync } = {}) {
  const base = runFolder(root);
  const folder = join(base, 'logs');
  const { missing, link } = linkOnTheWay(base, folder);
  if (missing) return { ok: true, removed: [], busy: [] };
  if (link) return { ok: false, removed: [], busy: [], reason: `A link or not a plain folder on the way to the logs, left as it is: ${link}.` };
  const inFlight = new Set(tasksInFlight(readFileSync(journal, 'utf8')).map(({ issue }) => issue));
  const removed = [];
  const busy = [];
  for (const { name, path } of [...outdated(folder, inFlight), ...outdatedRecords(base, recordsFolder(root), inFlight)]) {
    try {
      unlink(path);
      removed.push(name);
    } catch (error) {
      if (!IN_USE.has(error.code)) throw error;
      busy.push(path);
    }
  }
  return { ok: true, removed, busy };
}
