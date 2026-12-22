import { TEMP } from '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { applyPlan } from '../../../kit/apply.mjs';
import { KIT_V1, LOCK_FILE, commitAll, read, snapshot } from '../support.mjs';
import { OLD, SKILL, installedProject } from '../in-way/fixture.mjs';
import { foldingDisk } from './disks.mjs';
import { NEW_OLD, NEW_SKILL, OLD_7, SKILL_7, sourceRenaming, update } from './fixture.mjs';

const MEANWHILE = 'export const meanwhile = true;\n';
const changedCause = (path) => `kit: update failed and changed nothing: ${path} changed while the kit ran: run the command again`;

const source = sourceRenaming({ [NEW_SKILL]: SKILL_7, [NEW_OLD]: OLD_7 });

test('TC-update-case-rename-04 an update that fails after a rename by letter case puts back the old bytes and the old spelling', () => {
  const root = installedProject(source);
  const before = snapshot(root);
  const disk = foldingDisk(root);
  const renameSync = (from, to) => {
    if (basename(to) === LOCK_FILE) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
    disk.renameSync(from, to);
  };

  const { code, err } = update(root, { ...disk, renameSync });

  assert.equal(code, 1);
  assert.deepEqual(err, ['kit: update failed and changed nothing: disk full']);
  assert.deepEqual(snapshot(root), before);
});

test('an update fails over a file renamed only by letter case that changes between its plan and its removal, and keeps the new bytes', () => {
  const root = installedProject(source);
  const disk = foldingDisk(root);
  let meanwhile = null;
  const copyFileSync = (...args) => {
    if (!meanwhile) {
      writeFileSync(join(root, SKILL), MEANWHILE);
      meanwhile = snapshot(root);
    }
    return disk.copyFileSync(...args);
  };

  const { code, err } = update(root, { ...disk, copyFileSync });

  assert.equal(code, 1);
  assert.deepEqual(err, [changedCause(SKILL)]);
  assert.deepEqual(snapshot(root), meanwhile);
});

test('an update keeps a file somebody writes between the removal of the old name and the write of the new one, and says what it could not put back', () => {
  const root = installedProject(source);
  const disk = foldingDisk(root);
  const unlinkSync = (path) => {
    disk.unlinkSync(path);
    if (path === join(root, SKILL)) disk.writeFileSync(path, MEANWHILE);
  };

  const { code, err } = update(root, { ...disk, unlinkSync });

  assert.equal(code, 1);
  assert.deepEqual(err, [`kit: update failed and could not put everything back: ${NEW_SKILL} changed while the kit ran: run the command again`, `- could not put back ${SKILL} (EEXIST)`]);
  assert.equal(read(root, SKILL), MEANWHILE);
  assert.equal(read(root, OLD), KIT_V1[OLD]);
});

/** Moves the folder of the renamed file out of the project, puts a link in its place and answers where it went. */
function linkOut(root) {
  const outside = join(mkdtempSync(join(TEMP, 'outside-')), 'dropped');
  const inside = join(root, 'scripts/autopilot/dropped');
  cpSync(inside, outside, { recursive: true });
  rmSync(inside, { recursive: true });
  symlinkSync(outside, inside, 'junction');
  return outside;
}

test('an update refuses a file renamed only by letter case behind a symlink before it removes anything', () => {
  const root = installedProject(source);
  const outside = linkOut(root);
  commitAll(root, 'a link in the place of a folder');
  const before = snapshot(root);
  const removed = [];

  const { code, err } = update(root, { ...foldingDisk(root), unlinkSync: (path) => removed.push(path) });

  assert.equal(code, 1);
  assert.equal(err[0], 'kit: update refused, nothing changed:');
  assert.ok(err.includes(`- ${OLD} lies behind the symlink scripts/autopilot/dropped in the project`), err.join('\n'));
  assert.deepEqual(removed, []);
  assert.deepEqual(snapshot(root), before);
  assert.equal(read(outside, 'old.mjs'), KIT_V1[OLD]);
});

test('a plan with a file renamed only by letter case is refused before any removal when a link came in its way after the plan', () => {
  const root = installedProject(source);
  const plan = {
    writes: [{ path: NEW_SKILL, bytes: Buffer.from(SKILL_7), planned: null }],
    removes: [SKILL, OLD].map((path) => ({ path, planned: Buffer.from(KIT_V1[path]) })),
    renamed: [{ from: SKILL, to: NEW_SKILL }],
  };
  const outside = linkOut(root);
  const before = snapshot(root);

  assert.throws(() => applyPlan(root, plan, mkdtempSync(join(TEMP, 'backups-')), foldingDisk(root)), { message: `${OLD} lies behind the symlink scripts/autopilot/dropped in the project` });

  assert.deepEqual(snapshot(root), before);
  assert.equal(read(outside, 'old.mjs'), KIT_V1[OLD]);
});
