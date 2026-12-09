// The shared ledger of temporary folders and files: its path, a strict read, and writes under the lock of the machine's resources files.

import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dropLock, resourcesDir, takeLock } from '../resources/store.mjs';

export const LEDGER_FILE = 'leftovers.json';
const BUSY = ['EPERM', 'EACCES', 'EBUSY'];
const RETRY_MS = 3000;

/** Options of the ledger lock; a test sets a fake clock and wait here. */
export const lockOptions = {};

export class LedgerError extends Error {}

export const ledgerPath = (env = process.env) => join(resourcesDir(env), LEDGER_FILE);

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function retried(action) {
  const deadline = Date.now() + RETRY_MS;
  for (;;) {
    try {
      return action();
    } catch (error) {
      if (!BUSY.includes(error.code) || Date.now() > deadline) throw error;
      pause(5 + Math.floor(Math.random() * 15));
    }
  }
}

/** The entries of the ledger: none when the file is absent, a refusal naming the file when it is not a JSON array. */
export function readLedger(file) {
  let text;
  try {
    text = retried(() => readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  let entries;
  try {
    entries = JSON.parse(text);
  } catch (error) {
    throw new LedgerError(`${file} is not JSON (${error.message}); it is left as it is`);
  }
  if (!Array.isArray(entries)) throw new LedgerError(`${file} does not hold a JSON array; it is left as it is`);
  return entries;
}

function writeLedger(file, entries) {
  const text = JSON.stringify(entries, null, 2);
  const temp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    writeFileSync(temp, text);
    retried(() => renameSync(temp, file));
  } finally {
    try {
      unlinkSync(temp);
    } catch {}
  }
}

/** Calls `change(entries)` under the lock; writes what it returns when that is an array, and returns `result` of the call. */
export function updateLedger(file, change) {
  mkdirSync(join(file, '..'), { recursive: true });
  const lock = `${file}.lock`;
  const nonce = takeLock(lock, lockOptions);
  try {
    const { entries, result } = change(readLedger(file));
    if (entries) writeLedger(file, entries);
    return result;
  } finally {
    dropLock(lock, nonce);
  }
}
