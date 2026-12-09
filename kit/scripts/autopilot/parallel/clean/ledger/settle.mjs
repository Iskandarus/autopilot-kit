// Settles the leftovers ledger after clean --yes in one write under its lock: the scanned entries whose paths are gone are dropped, and those whose removal failed are marked refused; an entry that no longer matches its scan stays as it is.

import { lstatSync } from 'node:fs';
import { updateLedger } from '../../../leftovers/ledger.mjs';
import { refusedEntry } from '../../../leftovers/state.mjs';
import { formRefusal } from './guard.mjs';

const REASON_LIMIT = 300;
const REFUSED_BY = 'clean';

/** The whole entry as read, the key that matches an entry of the ledger to its scan. */
const identity = (entry) => JSON.stringify(entry);

const onDisk = (path) => {
  try {
    return lstatSync(path) !== null;
  } catch {
    return false;
  }
};

/** `<code>: <message>` of a failed removal, the code not doubled, `UNKNOWN` without one, at most 300 characters. */
export function refusalReason(error) {
  const code = typeof error?.code === 'string' && error.code !== '' ? error.code : 'UNKNOWN';
  const message = String(error?.message ?? error);
  const reason = message.startsWith(`${code}:`) ? message : `${code}: ${message}`;
  return reason.slice(0, REASON_LIMIT);
}

/** Drops the scanned entries of `drop` whose paths are gone and marks refused, at `at`, those of `failed` (`[{entry, reason}]`) still on disk; `{refused}` names the paths marked, `{reason}` why the ledger `file` is not updated. */
export function settleLedger(file, { drop = [], failed = [], at }) {
  const dropping = new Set(drop.map(identity));
  const failures = new Map(failed.map((item) => [identity(item.entry), item]));
  const plain = (entry) => typeof entry?.path === 'string' && formRefusal(entry.path) === null;
  try {
    const refused = updateLedger(file, (entries) => {
      const marked = new Map();
      const next = entries.flatMap((entry) => {
        if (!plain(entry)) return [entry];
        const scanned = identity(entry);
        if (dropping.has(scanned) && !onDisk(entry.path)) return [];
        const failure = failures.get(scanned);
        if (!failure || !onDisk(entry.path)) return [entry];
        marked.set(scanned, { path: entry.path, reason: failure.reason });
        return [refusedEntry(entry, { reason: failure.reason, at, by: REFUSED_BY })];
      });
      const changed = next.length !== entries.length || marked.size > 0;
      return { entries: changed ? next : undefined, result: [...marked.values()] };
    });
    return { refused };
  } catch (error) {
    return { reason: `${file} is not updated: ${error.message.slice(0, REASON_LIMIT)}` };
  }
}
