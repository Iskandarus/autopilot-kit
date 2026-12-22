import { TEMP } from '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { writeFiles } from '../../config/support.mjs';
import { commitAll, kitSource, run } from '../support.mjs';
import { GATES, NEXT, SKILL, blocked, covered, documentOf, edit, installedProject, linesOf, runUnchanged, uncommittedCause } from './fixture.mjs';

const source = kitSource();
const NEXT_FOLDER = 'scripts/autopilot/run';
const OWN_NEXT = 'export const next = "own";\n';
const SKILL_COVERED = covered(SKILL, 'edited', 'replaced');

const withFlag = (flag) => (root) => {
  run(['update-index', flag, GATES], root);
  edit(root, GATES);
};

function ignoredNext(root) {
  appendFileSync(join(root, '.gitignore'), `${NEXT_FOLDER}/\n`);
  commitAll(root, 'ignore the folder');
  writeFiles(root, { [NEXT]: OWN_NEXT });
}

const uncommitted = [
  { name: 'modified', path: GATES, kind: 'edited', arrange: (root) => edit(root, GATES) },
  { name: 'modified and staged', path: GATES, kind: 'edited', arrange: (root) => { edit(root, GATES); run(['add', GATES], root); } },
  { name: 'modified under assume-unchanged', path: GATES, kind: 'edited', arrange: withFlag('--assume-unchanged') },
  { name: 'modified under skip-worktree', path: GATES, kind: 'edited', arrange: withFlag('--skip-worktree') },
  { name: 'untracked', path: NEXT, kind: 'already-there', arrange: (root) => writeFiles(root, { [NEXT]: OWN_NEXT }) },
  { name: 'ignored by .gitignore', path: NEXT, kind: 'already-there', arrange: ignoredNext },
];

function projectWithSkillEdited() {
  const root = installedProject(source);
  edit(root, SKILL);
  commitAll(root, 'edit a kit file');
  return root;
}

const allowed = ['update', '--ref', 'v2', '--allow-replace', '--json'];

for (const { name, path, kind, arrange } of uncommitted) {
  test(`TC-update-replaces-allowed-04 a file with changes git does not hold refuses an allowed update, the covered file beside it stays too: ${name}`, () => {
    const root = projectWithSkillEdited();
    arrange(root);

    const result = runUnchanged(root, allowed);

    const answer = documentOf(result);
    assert.equal(result.code, 1);
    assert.equal(answer.result, 'refused');
    assert.equal(answer.canReplace, false);
    assert.deepEqual(answer.inTheWay, [blocked(path, kind, 'uncommitted'), SKILL_COVERED].sort((a, b) => (a.path < b.path ? -1 : 1)));
    assert.ok(answer.reasons.includes(uncommittedCause(path)), result.stderr);
    assert.ok(linesOf(result.stderr).includes(`- ${uncommittedCause(path)}`), result.stderr);
  });
}

test('TC-update-replaces-allowed-04 in a project whose .git is gone every edited file refuses an allowed update', () => {
  const root = projectWithSkillEdited();
  edit(root, GATES);
  rmSync(join(root, '.git'), { recursive: true, force: true, maxRetries: 3 });

  const result = runUnchanged(root, allowed, { status: false });

  assert.equal(result.code, 1);
  assert.deepEqual(documentOf(result).inTheWay, [blocked(GATES, 'edited', 'uncommitted'), blocked(SKILL, 'edited', 'uncommitted')]);
  assert.deepEqual(linesOf(result.stderr).slice(1), [`- ${uncommittedCause(GATES)}`, `- ${uncommittedCause(SKILL)}`]);
});

test('TC-update-replaces-allowed-04 a folder at the path of a new kit file refuses an allowed update', () => {
  const root = projectWithSkillEdited();
  mkdirSync(join(root, NEXT), { recursive: true });

  const result = runUnchanged(root, allowed);

  assert.equal(result.code, 1);
  assert.deepEqual(documentOf(result).inTheWay, [blocked(NEXT, 'already-there', 'not-a-file'), SKILL_COVERED]);
  assert.deepEqual(documentOf(result).reasons, [`${NEXT} is a folder or lies under a file in the project`]);
});

test('TC-update-replaces-allowed-04 a file behind a junction to a folder outside refuses an allowed update, and the outside file keeps its bytes', () => {
  const root = projectWithSkillEdited();
  const outside = mkdtempSync(join(TEMP, 'outside-'));
  writeFiles(outside, { 'next.mjs': OWN_NEXT });
  symlinkSync(outside, join(root, NEXT_FOLDER), 'junction');

  const result = runUnchanged(root, allowed);

  assert.equal(result.code, 1);
  assert.deepEqual(documentOf(result).inTheWay, [blocked(NEXT, 'already-there', 'symlink'), SKILL_COVERED]);
  assert.deepEqual(documentOf(result).reasons, [`${NEXT} lies behind the symlink ${NEXT_FOLDER} in the project`]);
  assert.equal(readFileSync(join(outside, 'next.mjs'), 'utf8'), OWN_NEXT);
});

test('without the permission an uncommitted edit is listed as blocked while the text keeps its line', () => {
  const root = installedProject(source);
  edit(root, GATES);

  const result = runUnchanged(root, ['update', '--ref', 'v2', '--json']);

  assert.deepEqual(documentOf(result).inTheWay, [blocked(GATES, 'edited', 'uncommitted')]);
  assert.equal(documentOf(result).canReplace, false);
  assert.ok(!result.stderr.includes('git does not hold'), result.stderr);
});

test('an uncommitted edit refuses an allowed run at the tag already installed', () => {
  const root = projectWithSkillEdited();
  edit(root, GATES);

  const result = runUnchanged(root, ['update', '--ref', 'v1', '--allow-replace', '--json']);

  assert.equal(result.code, 1);
  assert.deepEqual(documentOf(result).inTheWay, [blocked(GATES, 'edited', 'uncommitted'), SKILL_COVERED]);
});
