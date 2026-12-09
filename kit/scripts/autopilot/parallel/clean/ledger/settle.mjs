// Settles the leftovers ledger after clean --yes in one write under its lock: the entries of the removed paths go, and those of the paths whose removal failed are marked refused.

import { lstatSync } from 'node:fs';
import { resolve } from 'node:path';
import { updateLedger } from '../../../leftovers/ledger.mjs';
import { refusedEntry } from '../../../leftovers/state.mjs';
import { formRefusal } from './guard.mjs';

const REASON_LIMIT = 300;
const REFUSED_BY = 'clean';

const key = (path) => resolve(path).replace(/\\/g, '/').replace(/\/$/, '').toLowerCase();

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

/** Drops the entries of `removed` that are gone and marks refused, at `at`, the entries of `failed` (`[{path, reason}]`) still on disk; `{refused}` names the paths marked, `{reason}` why the ledger `file` is not updated. */
export function settleLedger(file, { removed = [], failed = [], at }) {
  const removedKeys = new Set(removed.map(key));
  const failures = new Map(failed.map((item) => [key(item.path), item]));
  const plain = (entry) => typeof entry?.path === 'string' && formRefusal(entry.path) === null;
  try {
    const refused = updateLedger(file, (entries) => {
      const marked = new Map();
      const next = entries.flatMap((entry) => {
        if (!plain(entry)) return [entry];
        const path = key(entry.path);
        if (removedKeys.has(path) && !onDisk(entry.path)) return [];
        const failure = failures.get(path);
        if (!failure || !onDisk(entry.path)) return [entry];
        marked.set(path, failure);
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
