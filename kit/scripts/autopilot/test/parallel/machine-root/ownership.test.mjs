import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { replaceRunner } from '../../../shell.mjs';
import { steps } from '../../../skill.mjs';
import { gitIn, snapshot } from '../../clean/support.mjs';
import { caseFolder, initRepo, servedProject, withRoot } from './support.mjs';

const MERGED = 7300;
const PR = 7205;
const SHARED = 'ops/shared';
const NOTES = join('.scratch', 'task-notes.md');

let service;

afterEach(async () => {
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
  const machine = join(t, 'machine');
  const folder = join(machine, 'example-wt');
  return { ...project, t, root, machine, folder, path: join(folder, branch.replace(/\//g, '-')) };
}

function closeByMerge(context, machine) {
  return withRoot(machine, () => {
    service.addEvent('merge', { issue: MERGED, pr: PR, data: { ok: true, sha: 'abc1234', refusal: null, reason: null } });
    return steps.next(context);
  });
}

function leaveWork(path, notes) {
  mkdirSync(join(path, '.scratch'), { recursive: true });
  writeFileSync(join(path, NOTES), notes);
  writeFileSync(join(path, 'work.txt'), 'uncommitted work\n');
}

const same = (path) => path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
const branchThere = (root, branch) => gitIn(root, 'branch', '--list', branch) !== '';
const removalsOf = (github) => github.commands.filter((line) => line.startsWith('git worktree remove'));
const runInside = (github, path) => github.folders.filter(({ cwd }) => cwd && (same(cwd) === same(path) || same(cwd).startsWith(`${same(path)}/`)));
const recordAt = (root, path) => gitIn(root, 'worktree', 'list', '--porcelain').split(/\r?\n\r?\n/).find((block) => same(block.split(/\r?\n/)[0].slice('worktree '.length)) === same(path));
const gitFileOf = (path) => readFileSync(join(path, '.git'), 'utf8').trim();

function assertLeft(next, path, before, ...named) {
  const stuck = next.merged[0].worktreeNotRemoved;
  assert.ok(stuck, 'worktreeNotRemoved is set');
  assert.equal(stuck.path, path);
  for (const part of [path, ...named]) assert.ok(stuck.reason.includes(part), stuck.reason);
  assert.equal(snapshot(path), before);
  assert.equal(existsSync(join(path, NOTES)), true);
  assert.equal(existsSync(join(path, 'work.txt')), true);
}

test('TC-merge-close-own-worktree-01 the task\'s own worktree is removed with its notes, uncommitted work, record and branch', async () => {
  const { root, machine, path, context } = await mergedProject(SHARED);
  gitIn(root, 'worktree', 'add', '-q', '-b', SHARED, path, 'origin/main');
  leaveWork(path, 'notes of ops/shared');

  const next = await closeByMerge(context, machine);

  assert.equal(next.merged[0].worktreeNotRemoved, undefined);
  assert.equal(existsSync(path), false);
  assert.equal(gitIn(root, 'worktree', 'list', '--porcelain').toLowerCase().includes('ops-shared'), false);
  assert.equal(gitIn(root, 'branch', '--list', SHARED), '');
});

test('TC-merge-close-own-worktree-02 a stale record whose folder now holds another repository\'s worktree is left as it is', async () => {
  const { t, root, machine, path, context, github } = await mergedProject(SHARED);
  gitIn(root, 'worktree', 'add', '-q', '-b', SHARED, path, 'origin/main');
  rmSync(path, { recursive: true, force: true });
  const other = initRepo(join(t, 'other-repo', 'main'));
  gitIn(other.root, 'worktree', 'add', '-q', '-b', SHARED, path, 'main');
  leaveWork(path, 'notes of the other repository');
  assert.match(recordAt(root, path) ?? '', new RegExp(`^branch refs/heads/${SHARED}$`, 'm'));
  const before = snapshot(path);
  const head = gitIn(path, 'rev-parse', 'HEAD');

  const next = await closeByMerge(context, machine);

  assertLeft(next, path, before);
  assert.deepEqual(removalsOf(github), []);
  assert.ok(gitIn(other.root, 'worktree', 'list', '--porcelain').toLowerCase().includes('ops-shared'));
  assert.equal(gitIn(path, 'rev-parse', 'HEAD'), head);
  assert.deepEqual(runInside(github, path), []);
});

test('TC-merge-close-own-worktree-03 a live worktree of another branch whose folder name collides is left as it is', async () => {
  const { root, machine, folder, context, github } = await mergedProject('ops-a/b');
  const path = join(folder, 'ops-a-b');
  gitIn(root, 'worktree', 'add', '-q', '-b', 'ops/a-b', path, 'origin/main');
  leaveWork(path, 'notes of ops/a-b');
  gitIn(root, 'branch', 'ops-a/b', 'origin/main');
  const before = snapshot(path);

  const next = await closeByMerge(context, machine);

  assertLeft(next, path, before, 'ops/a-b');
  assert.match(recordAt(root, path) ?? '', /^branch refs\/heads\/ops\/a-b$/m);
  assert.equal(branchThere(root, 'ops/a-b'), true);
  assert.match(gitIn(path, 'status', '--porcelain'), /^\?\? work\.txt$/m);
  assert.deepEqual(removalsOf(github), []);
  assert.equal(branchThere(root, 'ops-a/b'), false);
});

test('TC-merge-close-own-worktree-04 the task\'s own worktree whose admin folder was deleted is removed with its branch', async () => {
  const { root, machine, path, context } = await mergedProject(SHARED);
  gitIn(root, 'worktree', 'add', '-q', '-b', SHARED, path, 'origin/main');
  leaveWork(path, 'notes of ops/shared');
  const admin = join(root, '.git', 'worktrees', 'ops-shared');
  rmSync(admin, { recursive: true, force: true });
  assert.equal(recordAt(root, path), undefined);
  assert.equal(same(gitFileOf(path)), same(`gitdir: ${admin}`));

  const next = await closeByMerge(context, machine);

  assert.equal(next.merged[0].worktreeNotRemoved, undefined);
  assert.equal(existsSync(path), false);
  assert.equal(branchThere(root, SHARED), false);
  assert.equal(existsSync(join(root, 'README.md')), true);
});

const strangers = [
  ['a real worktree of other-repo', (t, root, path) => gitIn(initRepo(join(t, 'other-repo', 'main')).root, 'worktree', 'add', '-q', '-b', SHARED, path, 'main')],
  ['a .git folder made by git init', (t, root, path) => {
    mkdirSync(path, { recursive: true });
    gitIn(path, 'init', '-q');
  }],
  ['a .git file into an existing folder whose path starts with the text of <R>/.git', (t, root, path) => {
    const admin = join(root, '.git2', 'worktrees', 'ops-shared');
    mkdirSync(admin, { recursive: true });
    writeFileSync(join(admin, 'HEAD'), `ref: refs/heads/${SHARED}\n`);
    writeFileSync(join(admin, 'gitdir'), `${join(path, '.git')}\n`);
    mkdirSync(path, { recursive: true });
    writeFileSync(join(path, '.git'), `gitdir: ${admin}\n`);
  }],
];

for (const [name, plant] of strangers) {
  test(`TC-merge-close-own-worktree-05 a folder with no record and a .git outside this project is left as it is: ${name}`, async () => {
    const { t, root, machine, path, context, github } = await mergedProject(SHARED);
    plant(t, root, path);
    leaveWork(path, 'notes of a stranger');
    gitIn(root, 'branch', SHARED, 'origin/main');
    assert.equal(recordAt(root, path), undefined);
    const before = snapshot(path);

    const next = await closeByMerge(context, machine);

    assertLeft(next, path, before);
    assert.deepEqual(removalsOf(github), []);
    assert.equal(branchThere(root, SHARED), false);
  });
}

test('TC-merge-close-own-worktree-06 a folder with no .git left by a failed close is removed with the branch', async () => {
  const { root, machine, path, context } = await mergedProject(SHARED);
  leaveWork(path, 'notes of a failed close');
  gitIn(root, 'branch', SHARED, 'origin/main');

  const next = await closeByMerge(context, machine);

  assert.equal(next.merged[0].worktreeNotRemoved, undefined);
  assert.equal(existsSync(path), false);
  assert.equal(branchThere(root, SHARED), false);
});

test('TC-merge-close-own-worktree-07 a worktree of another branch moved by hand to the task\'s path is left as it is', async () => {
  const { root, machine, folder, path, context, github } = await mergedProject(SHARED);
  const moved = join(folder, 'ops-other');
  gitIn(root, 'worktree', 'add', '-q', '-b', 'ops/other', moved, 'origin/main');
  renameSync(moved, path);
  leaveWork(path, 'notes of ops/other');
  gitIn(root, 'branch', SHARED, 'origin/main');
  const admin = join(root, '.git', 'worktrees', 'ops-other');
  assert.equal(same(gitFileOf(path)), same(`gitdir: ${admin}`));
  assert.equal(readFileSync(join(admin, 'HEAD'), 'utf8').trim(), 'ref: refs/heads/ops/other');
  assert.equal(recordAt(root, path), undefined);
  const before = snapshot(path);

  const next = await closeByMerge(context, machine);

  assertLeft(next, path, before);
  assert.equal(branchThere(root, 'ops/other'), true);
  assert.deepEqual(removalsOf(github), []);
});
