// The UX reports of a change: one file per patch id in <git-common-dir>/autopilot/ux/, with the newest report of each tester group and of the reviewer.

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TESTER_GROUPS } from '../../../config/devices/lists.mjs';
import { dropLock, takeLock } from '../../../resources/store.mjs';
import { runFolder } from '../../../run/journal.mjs';
import { FAIL, NOT_CHECKED, PASS, isReason } from './report.mjs';

export const REVIEWER = 'reviewer';

const SOURCES = [...TESTER_GROUPS, REVIEWER];

const recordPath = (root, patchId) => join(runFolder(root), 'ux', `${patchId}.json`);

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const isRule = (rule) => isObject(rule) && ([PASS, FAIL].includes(rule.state) || (rule.state === NOT_CHECKED && isReason(rule.reason)));

const isReport = ([source, report]) => SOURCES.includes(source) && isObject(report) && isObject(report.rules)
  && Object.keys(report.rules).length > 0 && Object.values(report.rules).every(isRule);

/** The reports on the change `patchId` by who gave them, each `{head, at, rules}`; none when there is no record or it does not have the shape of one. */
export function readReports(root, patchId) {
  let record;
  try {
    record = JSON.parse(readFileSync(recordPath(root, patchId), 'utf8'));
  } catch {
    return {};
  }
  return isObject(record) && isObject(record.reports) && Object.entries(record.reports).every(isReport) ? record.reports : {};
}

function write(path, record) {
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(temporary, `${JSON.stringify(record, null, 2)}\n`);
    renameSync(temporary, path);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

/** Keeps the report of `source` on the change `patchId` in place of its older one, under a lock, so two reports given at once are both kept. */
export function keepReport(root, source, { patchId, head, rules }) {
  const path = recordPath(root, patchId);
  mkdirSync(join(path, '..'), { recursive: true });
  const lock = `${path}.lock`;
  const nonce = takeLock(lock);
  try {
    write(path, { patchId, reports: { ...readReports(root, patchId), [source]: { head, at: new Date().toISOString(), rules } } });
  } finally {
    dropLock(lock, nonce);
  }
}
