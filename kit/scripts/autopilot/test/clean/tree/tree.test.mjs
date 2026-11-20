import { lstatSync, mkdirSync, utimesSync } from 'node:fs';
import { basename, join } from 'node:path';
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { cleanStep } from '../../../parallel/clean/step.mjs';
import { HOUR_MS, addWorktree, makeRepo, put, touch } from '../support.mjs';

let repos;

beforeEach(() => {
  repos = makeRepo();
});

const age = (path, ageMs) => {
  const when = new Date(Date.now() - ageMs);
  utimesSync(path, when, when);
};

const countingStat = (visited, failing = []) => (path) => {
  visited.push(path);
  if (failing.includes(basename(path))) throw new Error('ENOENT');
  return lstatSync(path);
};

test('TC-kit-clean-worktrees-02 the recency walk stops at the first file inside the recent window', () => {
  const folder = join(repos.wt, 'ops-deep');
  for (let index = 0; index < 50; index += 1) put(join(folder, 'a', `f${index}.bin`), 10);
  age(join(folder, 'a'), HOUR_MS);
  age(folder, HOUR_MS);
  const visited = [];

  const answer = cleanStep({ root: repos.root, stat: countingStat(visited) });

  assert.deepEqual(answer.kept.map(({ reason }) => reason), ['recent']);
  assert.equal(visited.length, 3);
});

test('TC-kit-clean-worktrees-02 a kept folder is not sized and an unknown folder is not walked', () => {
  put(join(repos.wt, 'notes', 'a.txt'), 10);
  put(join(repos.wt, 'ops-new', 'a.txt'), 30);
  const visited = [];

  const answer = cleanStep({ root: repos.root, stat: countingStat(visited) });

  assert.deepEqual(answer.kept.map((item) => [basename(item.path), item.reason, item.bytes]).sort(), [['notes', 'unknown', undefined], ['ops-new', 'recent', undefined]]);
  assert.ok(!visited.some((path) => path.includes('notes')));
});

test('TC-kit-clean-worktrees-02 a file that vanishes during the walk is skipped and the rest is sized', () => {
  put(join(repos.wt, 'ops-old', 'kept.bin'), 100);
  put(join(repos.wt, 'ops-old', 'gone.bin'), 900);
  touch(join(repos.wt, 'ops-old'), HOUR_MS);

  const answer = cleanStep({ root: repos.root, stat: countingStat([], ['gone.bin']) });

  assert.deepEqual(answer.listed.map(({ path, bytes }) => [basename(path), bytes]), [['ops-old', 100]]);
});

test('TC-kit-clean-worktrees-02 a folder that holds a registered worktree is kept and the other leftovers are still removed', () => {
  mkdirSync(join(repos.wt, 'ops-holder'));
  const inner = join(repos.wt, 'ops-holder', 'inner');
  addWorktree(repos, join('ops-holder', 'inner'), '-b', 'ops/inner');
  put(join(repos.wt, 'ops-old', 'a.bin'), 10);
  touch(join(repos.wt, 'ops-old'), HOUR_MS);
  touch(join(repos.wt, 'ops-holder'), HOUR_MS);

  const answer = cleanStep({ root: repos.root }, ['--yes']);

  assert.equal(answer.ok, true);
  assert.deepEqual(answer.kept.map((item) => [basename(item.path), item.reason]), [['ops-holder', 'holds a worktree']]);
  assert.deepEqual(answer.removed.map((path) => basename(path)), ['ops-old']);
  assert.equal(lstatSync(inner).isDirectory(), true);
});
