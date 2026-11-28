import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { ROOT_VARIABLE } from '../../../parallel/worktrees/folder.mjs';
import { replaceRunner } from '../../../shell.mjs';
import { steps } from '../../../skill.mjs';
import { gitIn, snapshot } from '../../clean/support.mjs';
import { caseFolder, initRepo, servedProject, withRoot } from './support.mjs';

const MERGED = 7300;
const PR = 7205;
const SHARED = 'ops/shared';
const KEPT = 'ops/kept';
const START = process.cwd();

let service;

afterEach(async () => {
  process.chdir(START);
  replaceRunner(null);
  await service?.close();
  service = null;
});

async function mergedProject(branch) {
  const t = caseFolder();
  const root = join(t, 'autopilot-repo-x', 'main');
  const project = await servedProject(root, {
    rows: [{ issue: MERGED, title: 'Merged task', status: 'owner' }],
    issues: { [MERGED]: { state: 'OPEN', labels: [] } },
    board: { [MERGED]: 'Waiting for owner' },
    pulls: { [PR]: { branch, closes: [MERGED] } },
  });
  ({ service } = project);
  const folder = join(t, 'machine', 'example-wt');
  return { ...project, t, root, machine: join(t, 'machine'), path: join(folder, branch.replace('/', '-')) };
}

function closeByMerge(context, value) {
  return withRoot(value, () => {
    service.addEvent('merge', { issue: MERGED, pr: PR, data: { ok: true, sha: 'abc1234', refusal: null, reason: null } });
    return steps.next(context);
  });
}

const branchThere = (root, branch) => gitIn(root, 'branch', '--list', branch) !== '';
const listed = (root) => gitIn(root, 'worktree', 'list', '--porcelain').replace(/\\/g, '/').toLowerCase();
const removalsOf = (github) => github.commands.filter((line) => line.startsWith('git worktree remove'));

test('TC-machine-worktrees-root-08 a worktree of another repository at the computed path is left as it is and comes back with its path', async () => {
  const { t, root, machine, path, context, github } = await mergedProject(SHARED);
  const other = initRepo(join(t, 'other-repo', 'main'));
  gitIn(other.root, 'worktree', 'add', '-q', '-b', SHARED, path, 'main');
  mkdirSync(join(path, '.scratch'));
  writeFileSync(join(path, '.scratch', 'task-notes.md'), 'notes of the other repository');
  writeFileSync(join(path, 'work.txt'), 'work of the other repository');
  gitIn(root, 'branch', SHARED, 'origin/main');
  const before = snapshot(path);

  const next = await closeByMerge(context, machine);

  const stuck = next.merged[0].worktreeNotRemoved;
  assert.equal(stuck.path, path);
  assert.ok(stuck.reason.includes(path), stuck.reason);
  assert.equal(snapshot(path), before);
  assert.equal(existsSync(join(path, '.scratch', 'task-notes.md')), true);
  assert.equal(existsSync(join(path, 'work.txt')), true);
  assert.deepEqual(removalsOf(github), []);
  assert.ok(listed(other.root).includes('ops-shared'));
  assert.equal(branchThere(root, SHARED), false);
});

test('TC-machine-worktrees-root-08 a folder at the computed path with no .git is still removed with the branch', async () => {
  const { root, machine, path, context } = await mergedProject(SHARED);
  mkdirSync(join(path, '.scratch'), { recursive: true });
  writeFileSync(join(path, '.scratch', 'task-notes.md'), 'notes of a failed close');
  writeFileSync(join(path, 'work.txt'), 'left by a failed close');
  gitIn(root, 'branch', SHARED, 'origin/main');

  const next = await closeByMerge(context, machine);

  assert.equal(next.merged[0].worktreeNotRemoved, undefined);
  assert.equal(existsSync(path), false);
  assert.equal(branchThere(root, SHARED), false);
});

async function keptWorktree() {
  const project = await mergedProject(KEPT);
  gitIn(project.root, 'worktree', 'add', '-q', '-b', KEPT, project.path, 'origin/main');
  writeFileSync(join(project.path, 'kept.txt'), 'kept work\n');
  gitIn(project.path, 'add', '.');
  gitIn(project.path, 'commit', '-q', '-m', 'Keep work');
  return { ...project, before: snapshot(project.path) };
}

const REFUSED = 'relative-wt';

for (const unreadable of [false, true]) {
  const when = unreadable ? 'and git worktree list cannot be read' : 'and git worktree list is readable';
  test(`TC-machine-worktrees-root-09 the merge close with the variable refused ${when} removes nothing and answers the variable's reason`, async () => {
    const { t, root, path, context, github, before } = await keptWorktree();
    if (unreadable) github.failing.add('git worktree list');
    process.chdir(t);

    const next = await closeByMerge(context, REFUSED);

    assert.equal(next.merged[0].worktreeNotRemoved.reason, `${ROOT_VARIABLE} must be an absolute path: ${REFUSED}.`);
    assert.equal(snapshot(path), before);
    assert.ok(listed(root).includes('ops-kept'));
    assert.equal(branchThere(root, KEPT), true);
    assert.deepEqual(removalsOf(github), []);
    assert.equal(existsSync(join(t, REFUSED)), false);
  });
}
