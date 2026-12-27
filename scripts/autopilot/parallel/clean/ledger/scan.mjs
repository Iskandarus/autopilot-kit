// Finds the entries of the leftovers ledger that earlier sessions of this project left on disk: what clean would remove, and what it keeps and why.

import { existsSync, lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readEvents } from '../../../analyze/read/journal.mjs';
import { projectName } from '../../../config/active.mjs';
import { LedgerError, ledgerPath, readLedger } from '../../../leftovers/ledger.mjs';
import { processAlive } from '../../../leftovers/state.mjs';
import { runFolder } from '../../../run/journal.mjs';
import { currentSession, runtime } from '../../../runtime/active.mjs';
import { treeBytes } from '../tree.mjs';
import { formRefusal, ledgerGuard } from './guard.mjs';
import { settleNesting } from './nest.mjs';

const EVENTS_FILE = /\.events\.jsonl$/;
const KEPT_FOR_OWNER = 'kept for the owner';
const NO_SESSION = 'no session';

/** The sessions the run events of the main folder `root` saw start, all but `current`. */
function earlierSessions(root, current) {
  const folder = runFolder(root);
  const names = existsSync(folder) ? readdirSync(folder).filter((name) => EVENTS_FILE.test(name)).sort() : [];
  const started = names.flatMap((name) => readEvents(join(folder, name)).events)
    .filter((event) => event?.event === 'session_start' && typeof event.session === 'string')
    .map((event) => event.session);
  return new Set(started.filter((session) => session !== current));
}

const statOf = (path, stat) => {
  try {
    return stat(path);
  } catch {
    return null;
  }
};

const inUseBy = (pid) => `in use by process ${pid}`;

function sortEntry(entry, { earlier, current, guard, stat, alive }) {
  if (entry?.project !== projectName() || typeof entry.path !== 'string') return null;
  if (entry.session === current) return null;
  const { path } = entry;
  const form = formRefusal(path);
  if (form) return { kept: { path, reason: form } };
  const own = statOf(path, stat);
  if (!own) return null;
  if (entry.keep !== null && entry.keep !== undefined) return { kept: { path, reason: KEPT_FOR_OWNER } };
  if (typeof entry.session !== 'string' || entry.session === '') return { kept: { path, reason: NO_SESSION } };
  if (!earlier.has(entry.session)) return null;
  if (Number.isInteger(entry.pid) && alive(entry.pid)) return { kept: { path, reason: inUseBy(entry.pid) } };
  const refused = guard(path);
  if (refused) return { kept: { path, reason: refused } };
  return { listed: { path, kind: own.isDirectory() ? 'folder' : 'file', bytes: treeBytes(path, stat) } };
}

function readEntries(file) {
  try {
    return { entries: readLedger(file) };
  } catch (error) {
    return { reason: error instanceof LedgerError ? error.message : `${file} is not readable: ${error.message.slice(0, 300)}` };
  }
}

/** `{file, listed, kept, guard}` of the ledger, or `{file, reason}` when the current session is not known, the ledger cannot be read or the scan fails. */
export function scanLedger(context, layout, env = process.env) {
  const file = ledgerPath(env);
  const current = currentSession(env);
  if (!current) return { file, reason: `the current session is not known: ${runtime().sessionVariable} is not set, so nothing of ${file} is listed` };
  const read = readEntries(file);
  if (read.reason) return { file, reason: read.reason };
  try {
    const guard = ledgerGuard(layout, env);
    const sorting = { earlier: earlierSessions(context.root, current), current, guard, stat: context.stat ?? lstatSync, alive: context.alive ?? processAlive };
    const rows = read.entries.map((entry) => ({ entry, ...sortEntry(entry, sorting) }));
    const settled = settleNesting(rows);
    return { file, guard, listed: settled.listed, kept: [...rows.flatMap(({ kept }) => (kept ? [kept] : [])), ...settled.kept] };
  } catch (error) {
    return { file, reason: `the ledger is not scanned: ${error.message.slice(0, 300)}` };
  }
}
