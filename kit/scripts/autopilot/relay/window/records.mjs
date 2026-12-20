// The record of each running interactive session under <git-common-dir>/autopilot/windows/, and the end of the sessions a killed relay left running.

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runFolder } from '../../run/journal.mjs';
import { bySession, endProcesses, sameProcess, snapshot, treeOf } from '../../process-tree/table/processes.mjs';

export const recordsFolder = (root) => join(runFolder(root), 'windows');

export const recordPath = (folder, id) => join(folder, `${id}.json`);

const identity = ({ pid, created }) => ({ pid, created });

export function recordSession({ path, id, root, take = snapshot, self = process.pid }) {
  const list = take();
  const host = list.find((p) => p.pid === self);
  const [claude] = bySession(treeOf(list, root), id);
  if (!host || !claude) return false;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify({ id, host: identity(host), claude: identity(claude) }));
  return true;
}

function readRecords(folder) {
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((name) => name.endsWith('.json')).map((name) => {
    const file = join(folder, name);
    try {
      return { file, record: JSON.parse(readFileSync(file, 'utf8')) };
    } catch {
      return { file, record: null };
    }
  });
}

function whyNotOurs(list, record) {
  if (!record?.id || !record.claude?.pid) return 'the record is not readable';
  const holder = list.find((p) => p.pid === record.claude.pid);
  if (!holder) return 'gone';
  if (!sameProcess(holder, record.claude)) return `pid ${holder.pid} now belongs to ${holder.name} created ${holder.created}`;
  if (bySession([holder], record.id).length === 0) return `${holder.name} ${holder.pid} was not started with --session-id ${record.id}`;
  return null;
}

const stepOf = ({ ended, skipped, code }) => ({ ended: ended.length, skipped: skipped.map(({ pid, reason }) => ({ pid, reason })), code });

export function closeLeftOvers({ folder, take = snapshot, kill, log }) {
  const records = readRecords(folder);
  if (records.length === 0) return;
  try {
    const list = take();
    for (const { file, record } of records) {
      const session = record?.id ?? null;
      const why = whyNotOurs(list, record);
      if (why) log({ event: 'left_over_skipped', session, reason: why });
      else log({ event: 'left_over_closed', session, ...stepOf(endProcesses([record.host, record.claude].filter(Boolean).map(identity), { take, kill })) });
      rmSync(file, { force: true });
    }
  } catch (error) {
    log({ event: 'left_over_unread', reason: String(error.message).split('\n')[0] });
  }
}
