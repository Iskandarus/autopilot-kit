// Drops from the leftovers ledger the entries of the paths clean removed, under the ledger's lock.

import { lstatSync } from 'node:fs';
import { resolve } from 'node:path';
import { updateLedger } from '../../../leftovers/ledger.mjs';
import { formRefusal } from './guard.mjs';

const key = (path) => resolve(path).replace(/\\/g, '/').replace(/\/$/, '').toLowerCase();

const onDisk = (path) => {
  try {
    return lstatSync(path) !== null;
  } catch {
    return false;
  }
};

/** Null when the entries of `removed` are dropped from the ledger `file`, else why they are not. */
export function dropRemoved(file, removed) {
  const keys = new Set(removed.map(key));
  const gone = (entry) => formRefusal(entry?.path) === null && keys.has(key(entry.path)) && !onDisk(entry.path);
  try {
    updateLedger(file, (entries) => {
      const left = entries.filter((entry) => !gone(entry));
      return { entries: left.length === entries.length ? undefined : left };
    });
    return null;
  } catch (error) {
    return `${file} is not updated: ${error.message.slice(0, 300)}`;
  }
}
