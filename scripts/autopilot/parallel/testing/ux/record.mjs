// The UX reports of a change: one file per patch id in <git-common-dir>/autopilot/ux/, with the newest report of each tester group and of the reviewer.

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TESTER_GROUPS } from '../../../config/devices/lists.mjs';
import { dropLock, takeLock } from '../../../resources/store.mjs';
import { runFolder } from '../../../run/journal.mjs';
import { FAIL, NOT_CHECKED, PASS, isReason } from './report.mjs';

export const REVIEWER = 'reviewer';

export const NOTHING = 'Nothing is recorded.';

const SOURCES = [...TESTER_GROUPS, REVIEWER];

const recordPath = (root, patchId) => join(runFolder(root), 'ux', `${patchId}.json`);

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const isRule = (rule) => isObject(rule) && ([PASS, FAIL].includes(rule.state) || (rule.state === NOT_CHECKED && isReason(rule.reason)));

const isReport = ([source, report]) => SOURCES.includes(source) && isObject(report) && isObject(report.rules)
  && Object.keys(report.rules).length > 0 && Object.values(report.rules).every(isRule);

/** The reports in the record `path`, none when there is no such file, or null when it cannot be read or does not have the shape of a record. */
function reportsIn(path) {
  try {
    const record = JSON.parse(readFileSync(path, 'utf8'));
    return isObject(record) && isObject(record.reports) && Object.entries(record.reports).every(isReport) ? record.reports : null;
  } catch (error) {
    return error.code === 'ENOENT' ? {} : null;
  }
}

/** The reports on the change `patchId` by who gave them, each `{head, at, rules}`; none when there is no record that can be read. */
export const readReports = (root, patchId) => reportsIn(recordPath(root, patchId)) ?? {};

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

/** Keeps the report of `source` on the change `patchId` in place of its older one, under a lock, so two reports given at once are both kept: `{}`, or the `refusal` when the record there cannot be read. */
export function keepReport(root, source, { patchId, head, rules }) {
  const path = recordPath(root, patchId);
  mkdirSync(join(path, '..'), { recursive: true });
  const lock = `${path}.lock`;
  const nonce = takeLock(lock);
  try {
    const reports = reportsIn(path);
    if (!reports) return { refusal: `The UX reports of this change in ${path} cannot be read, and a new one would write over what the others say: restore the file, or remove it and give every report of this change again. ${NOTHING}` };
    write(path, { patchId, reports: { ...reports, [source]: { head, at: new Date().toISOString(), rules } } });
    return {};
  } finally {
    dropLock(lock, nonce);
  }
}
