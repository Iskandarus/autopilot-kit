// Clears the logs folder of the run: keeps the two session copies written last, the check logs of the tasks in the journal's State and the newest baseline log.

import { lstatSync, readFileSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { runFolder } from '../../run/journal.mjs';
import { tasksInFlight } from '../journal.mjs';
import { IN_USE, linkOnTheWay } from './remove.mjs';

const KEPT_SESSIONS = 2;
const KEPT_BASELINES = 1;
const SESSION_COPY = /^session-.+\.jsonl$/;
const READY_LOG = /^ready-(\d+)-.+\.log$/;
const BASELINE_LOG = /^baseline-.+\.log$/;

function newest(folder, names, count) {
  return names.map((name) => ({ name, at: lstatSync(join(folder, name)).mtimeMs })).sort((one, other) => other.at - one.at).slice(0, count).map(({ name }) => name);
}

function outdated(folder, journal) {
  const files = readdirSync(folder).filter((name) => lstatSync(join(folder, name)).isFile());
  const sessions = files.filter((name) => SESSION_COPY.test(name));
  const baselines = files.filter((name) => BASELINE_LOG.test(name));
  const kept = new Set([...newest(folder, sessions, KEPT_SESSIONS), ...newest(folder, baselines, KEPT_BASELINES)]);
  const inFlight = new Set(tasksInFlight(readFileSync(journal, 'utf8')).map(({ issue }) => issue));
  const readyDone = files.filter((name) => {
    const issue = name.match(READY_LOG)?.[1];
    return issue !== undefined && !inFlight.has(Number(issue));
  });
  return [...sessions, ...baselines].filter((name) => !kept.has(name)).concat(readyDone);
}

export function clearLogs(root, journal, { unlink = unlinkSync } = {}) {
  const base = runFolder(root);
  const folder = join(base, 'logs');
  const { missing, link } = linkOnTheWay(base, folder);
  if (missing) return { ok: true, removed: [], busy: [] };
  if (link) return { ok: false, removed: [], busy: [], reason: `A link or not a plain folder on the way to the logs, left as it is: ${link}.` };
  const removed = [];
  const busy = [];
  for (const name of outdated(folder, journal)) {
    const path = join(folder, name);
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
