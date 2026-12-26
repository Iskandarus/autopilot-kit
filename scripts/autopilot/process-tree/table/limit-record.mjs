// What the end of a check at its limit found, written beside the pid file the moment that end returns, so a supervisor cut before it answers still says that the limit had passed.

import { readFileSync } from 'node:fs';
import { writeCheckFile } from '../end.mjs';

const recordFile = (pidFile) => `${pidFile}.limit`;

/** Records the run time and what the end at the limit answered; a record that cannot be written is left out, since the answer of the supervisor holds the same. */
export function recordLimit(pidFile, record) {
  try {
    writeCheckFile(recordFile(pidFile), record);
  } catch {}
}

/** The record of the end at the limit, null when the limit had not passed or the record cannot be read. */
export function readLimitRecord(pidFile) {
  try {
    const record = JSON.parse(readFileSync(recordFile(pidFile), 'utf8'));
    return Array.isArray(record?.ended) ? record : null;
  } catch {
    return null;
  }
}
