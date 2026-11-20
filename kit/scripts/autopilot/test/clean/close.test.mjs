import { existsSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { closeWorktree } from '../../parallel/worktrees.mjs';
import { replaceRunner, systemRun } from '../../shell.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { addWorktree, gitIn, makeRepo, put } from './support.mjs';

const BRANCH = 'flutter/task';

let repos;
let path;

beforeEach(() => {
  repos = makeRepo();
  path = addWorktree(repos, 'flutter-task', '-b', BRANCH);
  put(join(path, 'app', 'build', 'x.bin'), 2 * 1024 * 1024);
  replaceRunner((command, args, options) => (args.join(' ').startsWith('worktree remove') ? { ok: true, status: 0, stdout: '', stderr: '' } : systemRun(command, args, options)));
});

afterEach(() => replaceRunner(null));

const recorded = () => gitIn(repos.root, 'worktree', 'list', '--porcelain').includes('flutter-task');

test('TC-kit-clean-worktrees-05 the merge cleanup removes the folder git left with its build output and prunes the record', () => {
  const stuck = closeWorktree(repos.root, BRANCH);

  assert.equal(stuck, null);
  assert.ok(!existsSync(path));
  assert.ok(!recorded());
});

test('TC-kit-clean-worktrees-05 when the folder cannot be removed the answer names the path and the reason and the record is still pruned', () => {
  const stuck = closeWorktree(repos.root, BRANCH, () => { throw new Error('EBUSY: resource busy or locked'); });

  assert.equal(stuck.path, path);
  assert.match(stuck.reason, /EBUSY/);
  assert.ok(existsSync(path));
  assert.ok(!recorded());
});

test('TC-kit-clean-worktrees-05 a locked worktree is never removed and the answer names the path and the reason locked', () => {
  gitIn(repos.root, 'worktree', 'lock', path);

  const stuck = closeWorktree(repos.root, BRANCH);

  assert.deepEqual(stuck, { path, reason: 'locked' });
  assert.ok(existsSync(join(path, 'app', 'build', 'x.bin')));
  assert.ok(recorded());
});

test('TC-kit-clean-worktrees-05 when the worktree list cannot be read nothing is removed and the answer names the reason', () => {
  put(join(path, '.scratch', 'task-notes.md'), 10);
  const github = fakeGitHub({ realGit: true });
  github.failing.add('git worktree list');

  const stuck = closeWorktree(repos.root, BRANCH);

  assert.deepEqual(stuck, { path, reason: 'git worktree list failed' });
  assert.ok(existsSync(join(path, 'app', 'build', 'x.bin')));
  assert.ok(existsSync(join(path, '.scratch', 'task-notes.md')));
  assert.match(gitIn(repos.root, 'branch', '--list', BRANCH), /flutter\/task/);
});
