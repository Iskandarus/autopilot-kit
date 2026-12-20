// The record of a run of the checks the kit made itself: one file per issue in <git-common-dir>/autopilot/checks/, tied to its log by the log's SHA-256.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../config/active.mjs';
import { runFolder } from '../run/journal.mjs';

export const OBJECT_ID = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

export const recordsFolder = (root) => join(runFolder(root), 'checks');

export const recordPath = (root, issue) => join(recordsFolder(root), `${issue}.json`);

export const sha256 = (text) => createHash('sha256').update(text).digest('hex');

const withoutPlaceMarks = ({ short, shared, ...rest }) => rest;

/** The hash of every field of the checks configuration that shapes a run, with the steps `remote.before` when there are any; `priority`, `runOn` and the marks `short` and `shared`, which only name a place, do not. */
export function checksConfigHash({ checks, remote } = config()) {
  const { form, always, areas } = checks;
  const before = remote?.before ?? [];
  return sha256(JSON.stringify({
    form,
    always: always.map(withoutPlaceMarks),
    areas: areas.map((area) => ({ ...area, checks: area.checks.map(withoutPlaceMarks) })),
    ...(before.length > 0 ? { before } : {}),
  }));
}

export const logHeader = ({ issue, worktree, commit, tree }) => `# checks of issue ${issue} in ${worktree} at commit ${commit}, tree ${tree}\n\n`;

export function writeRecord(root, record) {
  const path = recordPath(root, record.issue);
  mkdirSync(recordsFolder(root), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(temporary, `${JSON.stringify(record, null, 2)}\n`);
    renameSync(temporary, path);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
  return path;
}

export const isText = (value) => typeof value === 'string' && value !== '';

const isCheck = (check) => check !== null && typeof check === 'object' && isText(check.name) && isText(check.command) && isText(check.log)
  && (check.exitCode === null || Number.isInteger(check.exitCode)) && Number.isInteger(check.durationMs) && check.durationMs >= 0;

function isRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const { issue, worktree, tree, commit, configHash, log, logSha256, checks } = value;
  return Number.isInteger(issue) && isText(worktree) && OBJECT_ID.test(tree ?? '') && OBJECT_ID.test(commit ?? '') && isText(configHash) && isText(log) && isText(logSha256)
    && Array.isArray(checks) && checks.every(isCheck);
}

/** The record of the issue as written, or null when there is none, it does not parse or does not have the shape of a record. */
export function readRecord(root, issue) {
  let value;
  try {
    value = JSON.parse(readFileSync(recordPath(root, issue), 'utf8'));
  } catch {
    return null;
  }
  return isRecord(value) ? value : null;
}
