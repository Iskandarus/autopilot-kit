import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { KIT_V1, commitAll, lockOf, read, run, snapshot } from '../support.mjs';
import { OLD, SKILL, covered, edit, installedProject } from '../in-way/fixture.mjs';
import { foldingDisk, keepingDisk } from './disks.mjs';
import { NEW_OLD, NEW_SKILL, OLD_7, SKILL_7, TAG, sourceRenaming, update } from './fixture.mjs';

const sameSkill = sourceRenaming({ [NEW_SKILL]: KIT_V1[SKILL] });
const changedSkill = sourceRenaming({ [NEW_SKILL]: SKILL_7 });
const changedFolder = sourceRenaming({ [NEW_OLD]: OLD_7 });
const both = sourceRenaming({ [NEW_SKILL]: SKILL_7, [NEW_OLD]: OLD_7 });

const FOLDER = 'scripts/autopilot';
const MINE = `${FOLDER}/dropped/mine.txt`;

const spelled = (root, folder, name) => readdirSync(join(root, folder)).filter((each) => each.toLowerCase() === name);
const locked = (root, path) => Object.keys(lockOf(root).files).filter((each) => each.toLowerCase() === path.toLowerCase());

const contents = [
  { name: 'the same content', source: sameSkill, text: KIT_V1[SKILL] },
  { name: 'changed content', source: changedSkill, text: SKILL_7 },
];

for (const { name, source, text } of contents) {
  test(`TC-update-case-rename-01 an update keeps a file renamed only by letter case, under its new name: ${name}`, () => {
    const root = installedProject(source);

    const { code, err } = update(root, foldingDisk(root));

    assert.equal(code, 0, err.join('\n'));
    assert.deepEqual(spelled(root, FOLDER, 'skill.mjs'), ['Skill.mjs']);
    assert.equal(read(root, NEW_SKILL), text);
    assert.deepEqual(locked(root, SKILL), [NEW_SKILL]);
  });
}

const folders = [
  { name: 'only files of the kit in it', extra: {}, folder: 'Dropped' },
  { name: 'a file of the project in it', extra: { [MINE]: 'mine\n' }, folder: 'dropped' },
];

for (const { name, extra, folder } of folders) {
  test(`TC-update-case-rename-02 an update keeps the file of a folder renamed only by letter case: ${name}`, () => {
    const root = installedProject(changedFolder, extra);

    const { code, err } = update(root, foldingDisk(root));

    assert.equal(code, 0, err.join('\n'));
    assert.deepEqual(spelled(root, FOLDER, 'dropped'), [folder]);
    assert.equal(read(root, `${FOLDER}/${folder}/old.mjs`), OLD_7);
    assert.deepEqual(locked(root, OLD), [NEW_OLD]);
    for (const [path, text] of Object.entries(extra)) assert.equal(read(root, path), text);
  });
}

test('TC-update-case-rename-03 an edited file renamed only by letter case is in the way once, and the permission replaces it', () => {
  const root = installedProject(changedSkill);
  edit(root, SKILL);
  commitAll(root, 'edit a kit file');
  const before = snapshot(root);

  const refused = update(root, foldingDisk(root), '--json');

  assert.equal(refused.code, 1);
  const { inTheWay, canReplace } = JSON.parse(refused.out[0]);
  assert.deepEqual(inTheWay, [covered(SKILL, 'edited', 'removed')]);
  assert.equal(canReplace, true);
  assert.deepEqual(snapshot(root), before);

  const allowed = update(root, foldingDisk(root), '--allow-replace');

  assert.equal(allowed.code, 0, allowed.err.join('\n'));
  assert.deepEqual(spelled(root, FOLDER, 'skill.mjs'), ['Skill.mjs']);
  assert.equal(read(root, NEW_SKILL), SKILL_7);
});

const OWN_TEXT = "export const mine = 'the project';\n";

test('TC-update-case-rename-05 on a disk that keeps letter case an update writes the new name and removes the old one', () => {
  const root = installedProject(sameSkill);
  const disk = keepingDisk(root, NEW_SKILL);

  const { code, err } = update(root, disk);

  assert.equal(code, 0, err.join('\n'));
  assert.equal(disk.readFileSync(join(root, NEW_SKILL), 'utf8'), KIT_V1[SKILL]);
  assert.equal(disk.existsSync(join(root, SKILL)), false);
});

test('TC-update-case-rename-05 on a disk that keeps letter case a file of the project under the new name stays in the way', () => {
  const root = installedProject(sameSkill);
  const disk = keepingDisk(root, NEW_SKILL);
  disk.writeFileSync(join(root, NEW_SKILL), OWN_TEXT);

  const { code, err } = update(root, disk);

  assert.equal(code, 1);
  assert.ok(err.includes(`- ${NEW_SKILL} is new in the kit and already a file of the project`), err.join('\n'));
  assert.equal(disk.readFileSync(join(root, NEW_SKILL), 'utf8'), OWN_TEXT);
  assert.equal(disk.readFileSync(join(root, SKILL), 'utf8'), KIT_V1[SKILL]);
});

const gitMoves = (err) => err.filter((line) => line.includes('git mv'));

test('TC-update-case-rename-06 an update gives the git mv of a file renamed only by letter case, and none on a disk that keeps the case', () => {
  const [folding, keeping] = [installedProject(sameSkill), installedProject(sameSkill)];

  const respelled = update(folding, foldingDisk(folding));
  const apart = update(keeping, keepingDisk(keeping, NEW_SKILL));

  assert.equal(respelled.code, 0, respelled.err.join('\n'));
  assert.deepEqual(gitMoves(respelled.err), [`renamed only by letter case, while git keeps the old name, so a clone on Linux gets that one: ${NEW_SKILL}; before git add run in the project's root: git mv ${SKILL} ${NEW_SKILL}`]);
  assert.equal(apart.code, 0, apart.err.join('\n'));
  assert.deepEqual(gitMoves(apart.err), []);
});

test('TC-update-case-rename-07 an update that renames two files only by letter case gives both git mv in one line PowerShell and bash can run', () => {
  const root = installedProject(both);

  const { code, err } = update(root, foldingDisk(root));

  assert.equal(code, 0, err.join('\n'));
  assert.deepEqual(gitMoves(err), [`renamed only by letter case, while git keeps the old name, so a clone on Linux gets that one: ${NEW_OLD}, ${NEW_SKILL}; before git add run in the project's root: git mv ${OLD} ${NEW_OLD}; git mv ${SKILL} ${NEW_SKILL}`]);
  assert.doesNotMatch(gitMoves(err)[0], /&&/);
});

test('an update gives no git mv for a file renamed only by letter case that git does not hold', () => {
  const root = installedProject(sameSkill);
  run(['rm', '-q', '--cached', SKILL], root);

  const { code, err } = update(root, foldingDisk(root));

  assert.equal(code, 0, err.join('\n'));
  assert.equal(lockOf(root).tag, TAG);
  assert.deepEqual(gitMoves(err), []);
});
