import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../config/active.mjs';
import { replaceRunner } from '../../shell.mjs';
import { steps } from '../../skill.mjs';
import { gitIn, snapshot } from '../clean/support.mjs';
import { caseFolder, initRepo, servedProject, withRoot } from './machine-root/support.mjs';

const ISSUE = 7301;
const SHARED = 'ops/shared';
const COPIED = 'local.properties';
const SDK = 'sdk.dir=/sdk\n';
const SCRATCH = /^\.scratch\/$/m;

let service;
let previous = null;

afterEach(async () => {
  replaceRunner(null);
  if (previous) useConfig(previous);
  previous = null;
  await service?.close();
  service = null;
});

async function project() {
  previous = useConfig({ ...config(), worktrees: { ...config().worktrees, folder: '../example-wt', copy: [COPIED] } });
  const t = caseFolder();
  const root = join(t, 'autopilot-repo-x', 'main');
  const served = await servedProject(root, { rows: [{ issue: ISSUE, title: 'A shared task' }], board: { [ISSUE]: 'Todo' } });
  ({ service } = served);
  writeFileSync(join(root, COPIED), SDK);
  const machine = join(t, 'machine');
  const folder = join(machine, 'example-wt');
  return { ...served, t, root, machine, folder, path: join(folder, 'ops-shared') };
}

const beginIn = ({ context, machine }, branch) => withRoot(machine, () => steps.begin(context, [String(ISSUE), branch]));

const same = (path) => path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
const additions = (github) => github.commands.filter((line) => line.startsWith('git worktree add'));
const runInside = (github, path) => github.folders.filter(({ cwd }) => cwd && (same(cwd) === same(path) || same(cwd).startsWith(`${same(path)}/`)));
const recordAt = (root, path) => gitIn(root, 'worktree', 'list', '--porcelain').split(/\r?\n\r?\n/).find((block) => same(block.split(/\r?\n/)[0].slice('worktree '.length)) === same(path));
const excludeOf = (root) => join(root, '.git', 'info', 'exclude');
const readOrNull = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null);

function staleRecord(root, path) {
  gitIn(root, 'worktree', 'add', '-q', '-b', SHARED, path, 'origin/main');
  rmSync(path, { recursive: true, force: true });
}

function assertLeft(begun, path, before, ...named) {
  assert.equal(begun.ok, false);
  for (const part of [path, ...named]) assert.ok(begun.reason.includes(part), begun.reason);
  assert.equal(snapshot(path), before);
  assert.equal(existsSync(join(path, COPIED)), false);
}

const places = [
  ['in the worktree folder', ({ path }) => path],
  ['at the old place where git has it outside the worktree folder', ({ t }) => join(t, 'autopilot-repo-x', 'example-wt', 'ops-shared')],
];

for (const [name, place] of places) {
  test(`TC-begin-own-worktree-01 the task's own worktree is reopened ${name}`, async () => {
    const opened = await project();
    const path = place(opened);
    gitIn(opened.root, 'worktree', 'add', '-q', '-b', SHARED, path, 'origin/main');

    const begun = await beginIn(opened, SHARED);

    assert.equal(begun.ok, true);
    assert.equal(begun.path, path);
    assert.equal(begun.created, false);
    assert.equal(readFileSync(join(path, COPIED), 'utf8'), SDK);
    assert.equal(readFileSync(excludeOf(opened.root), 'utf8').split(/\r?\n/).filter((line) => line.trim() === '.scratch/').length, 1);
    assert.deepEqual(additions(opened.github), []);
  });
}

test('TC-begin-own-worktree-02 a stale record whose folder now holds another repository\'s worktree is refused and left as it is', async () => {
  const opened = await project();
  const { t, root, path, github } = opened;
  staleRecord(root, path);
  const other = initRepo(join(t, 'other-repo', 'main'));
  gitIn(other.root, 'worktree', 'add', '-q', '-b', SHARED, path, 'main');
  mkdirSync(join(path, '.scratch'));
  writeFileSync(join(path, '.scratch', 'task-notes.md'), 'notes of the other repository');
  writeFileSync(join(path, 'work.txt'), 'work of the other repository\n');
  assert.match(recordAt(root, path) ?? '', /^branch refs\/heads\/ops\/shared$/m);
  const before = snapshot(path);
  const otherExclude = readOrNull(excludeOf(other.root));
  const head = gitIn(path, 'rev-parse', 'HEAD');

  const begun = await beginIn(opened, SHARED);

  assertLeft(begun, path, before, 'begin left it as it is');
  assert.equal(readOrNull(excludeOf(other.root)), otherExclude);
  assert.doesNotMatch(otherExclude ?? '', SCRATCH);
  assert.equal(gitIn(path, 'rev-parse', 'HEAD'), head);
  assert.deepEqual(runInside(github, path), []);
  assert.deepEqual(additions(github), []);
  assert.equal(github.board.get(ISSUE), 'Todo');
});

const strangers = [
  ['the worktree of ops/other of this project moved by hand onto it', ({ root, folder, path }) => {
    const moved = join(folder, 'ops-other');
    gitIn(root, 'worktree', 'add', '-q', '-b', 'ops/other', moved, 'origin/main');
    renameSync(moved, path);
  }],
  ['a .git folder made by git init', ({ path }) => {
    mkdirSync(path, { recursive: true });
    gitIn(path, 'init', '-q');
  }],
  ['a .git file into a folder whose path starts with the text of <R>/.git', ({ root, path }) => {
    const admin = join(root, '.git2', 'worktrees', 'ops-shared');
    mkdirSync(admin, { recursive: true });
    writeFileSync(join(admin, 'HEAD'), `ref: refs/heads/${SHARED}\n`);
    writeFileSync(join(admin, 'gitdir'), `${join(path, '.git')}\n`);
    mkdirSync(path, { recursive: true });
    writeFileSync(join(path, '.git'), `gitdir: ${admin}\n`);
  }],
];

for (const [name, plant] of strangers) {
  test(`TC-begin-own-worktree-03 a stale record whose folder holds a stranger's .git is refused and left as it is: ${name}`, async () => {
    const opened = await project();
    const { root, path, github } = opened;
    staleRecord(root, path);
    plant(opened);
    writeFileSync(join(path, 'work.txt'), 'work of a stranger\n');
    assert.match(recordAt(root, path) ?? '', /^branch refs\/heads\/ops\/shared$/m);
    const before = snapshot(path);
    const exclude = readOrNull(excludeOf(root));

    const begun = await beginIn(opened, SHARED);

    assertLeft(begun, path, before);
    assert.equal(readOrNull(excludeOf(root)), exclude);
    assert.deepEqual(additions(github), []);
  });
}

test('TC-begin-own-worktree-04 a live worktree of another branch that shares the folder name is refused and left as it is', async () => {
  const opened = await project();
  const { root, folder, github } = opened;
  const path = join(folder, 'ops-a-b');
  gitIn(root, 'worktree', 'add', '-q', '-b', 'ops/a-b', path, 'origin/main');
  writeFileSync(join(path, 'work.txt'), 'work of ops/a-b\n');
  const before = snapshot(path);

  const begun = await beginIn(opened, 'ops-a/b');

  assertLeft(begun, path, before, 'ops/a-b');
  assert.match(recordAt(root, path) ?? '', /^branch refs\/heads\/ops\/a-b$/m);
  assert.deepEqual(additions(github), []);
});

test('TC-begin-own-worktree-05 a record of the branch whose folder holds no .git is refused and left as it is', async () => {
  const opened = await project();
  const { root, path, github } = opened;
  gitIn(root, 'worktree', 'add', '-q', '-b', SHARED, path, 'origin/main');
  rmSync(join(path, '.git'));
  rmSync(join(path, 'README.md'));
  writeFileSync(join(path, 'work.txt'), 'work left without a repository\n');
  assert.deepEqual(readdirSync(path), ['work.txt']);
  assert.match(recordAt(root, path) ?? '', /^branch refs\/heads\/ops\/shared$/m);
  const before = snapshot(path);
  const exclude = readOrNull(excludeOf(root));

  const begun = await beginIn(opened, SHARED);

  assertLeft(begun, path, before);
  assert.equal(readOrNull(excludeOf(root)), exclude);
  assert.deepEqual(additions(github), []);
});

test('TC-begin-own-worktree-06 a record of another branch that shares the folder name, whose folder holds no .git, is refused and left as it is', async () => {
  const opened = await project();
  const { root, folder, github } = opened;
  const path = join(folder, 'ops-a-b');
  gitIn(root, 'worktree', 'add', '-q', '-b', 'ops/a-b', path, 'origin/main');
  rmSync(join(path, '.git'));
  rmSync(join(path, 'README.md'));
  writeFileSync(join(path, 'work.txt'), 'work of ops/a-b left without a repository\n');
  assert.deepEqual(readdirSync(path), ['work.txt']);
  assert.match(recordAt(root, path) ?? '', /^branch refs\/heads\/ops\/a-b$/m);
  const before = snapshot(path);
  const exclude = readOrNull(excludeOf(root));

  const begun = await beginIn(opened, 'ops-a/b');

  assertLeft(begun, path, before, 'ops/a-b');
  assert.equal(readOrNull(excludeOf(root)), exclude);
  assert.deepEqual(runInside(github, path), []);
  assert.deepEqual(additions(github), []);
});

test('TC-begin-own-worktree-07 a detached record whose folder holds no .git is refused and left as it is', async () => {
  const opened = await project();
  const { root, folder, github } = opened;
  const path = join(folder, 'qa-desktop');
  gitIn(root, 'worktree', 'add', '-q', '--detach', path, 'origin/main');
  rmSync(join(path, '.git'));
  rmSync(join(path, 'README.md'));
  writeFileSync(join(path, 'work.txt'), 'work of a QA folder left without a repository\n');
  assert.deepEqual(readdirSync(path), ['work.txt']);
  assert.match(recordAt(root, path) ?? '', /^detached$/m);
  assert.equal(gitIn(root, 'branch', '--list', 'qa/desktop'), '');
  const before = snapshot(path);
  const exclude = readOrNull(excludeOf(root));

  const begun = await beginIn(opened, 'qa/desktop');

  assertLeft(begun, path, before, 'detached HEAD');
  assert.equal(readOrNull(excludeOf(root)), exclude);
  assert.deepEqual(runInside(github, path), []);
  assert.deepEqual(additions(github), []);
});
