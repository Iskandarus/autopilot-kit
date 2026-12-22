// The world of the files in an update's way: a project at v1 with its own edits, the entries a refusal lists, and a run that must change nothing.

import { TEMP } from '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { appendFileSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { commitAll, kit, porcelain, read, run, sampleProject, snapshot } from '../support.mjs';

export const GATES = 'scripts/autopilot/gates.mjs';
export const SKILL = 'scripts/autopilot/skill.mjs';
export const OLD = 'scripts/autopilot/dropped/old.mjs';
export const NEXT = 'scripts/autopilot/run/next.mjs';
export const HOOK = '.githooks/commit-msg';
export const HEADER = 'kit: update refused, nothing changed:';
export const WAYS = "a kit file is changed only in the kit: either make it a kit task, the same for every project, that reaches this project with a kit tag, or move the behaviour into the project's own files and put the kit file back as the kit ships it (see .claude/rules/autopilot-kit.md)";

export const editedCause = (path) => `${path} of the kit was edited in the project: its hash differs from the lock`;
export const removedCause = (path) => `${path} of the kit was removed in the project`;
export const ownedCause = (path) => `the kit ships ${path}, which the project owns`;
export const alreadyThereCause = (path) => `${path} is new in the kit and already a file of the project`;
export const uncommittedCause = (path) => `${path} has changes git does not hold: commit them first, then run the update again`;

export const covered = (path, kind, outcome) => ({ path, kind, blockedBy: null, outcome });
export const blocked = (path, kind, blockedBy) => ({ path, kind, blockedBy, outcome: null });

export const linesOf = (text) => text.trimEnd().split(/\r?\n/);
export const edit = (root, path) => appendFileSync(join(root, path), 'export const local = true;\n');

export const statusIsClean = (root) => assert.equal(run(['status', '--porcelain'], root), '');

/** Edits a digit of a committed file so that git, told to compare only size and time, calls the file unchanged. */
export function editWithTheOldTime(root, path) {
  const file = join(root, path);
  const old = new Date('2001-01-01T00:00:00Z');
  run(['config', 'core.trustctime', 'false'], root);
  run(['config', 'core.checkStat', 'minimal'], root);
  utimesSync(file, old, old);
  run(['update-index', '--refresh'], root);
  writeFileSync(file, read(root, path).replace('1', '9'));
  utimesSync(file, old, old);
  statusIsClean(root);
}

/** A committed project with the kit of `source` at `tag`. */
export function installedProject(source, extra = {}, tag = 'v1') {
  const root = sampleProject(extra);
  const install = kit(root, 'install', '--from', source.url, '--ref', tag);
  assert.equal(install.code, 0, install.stderr);
  commitAll(root, `install the kit at ${tag}`);
  return root;
}

const stateOf = (root, status) => ({ files: snapshot(root), status: status ? porcelain(root) : null, temp: readdirSync(TEMP).sort() });

/** The answer of a kit command that must leave the project, its git status and the temp folder as they were; `status: false` for a project git does not hold. */
export function runUnchanged(root, args, { status = true } = {}) {
  const before = stateOf(root, status);
  const result = kit(root, ...args);
  assert.deepEqual(stateOf(root, status), before);
  return result;
}

/** The one JSON document of an answer. */
export function documentOf(result) {
  assert.equal(linesOf(result.stdout).length, 1, result.stdout);
  return JSON.parse(result.stdout);
}
