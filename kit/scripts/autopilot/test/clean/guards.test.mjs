import { existsSync } from 'node:fs';
import { join, sep } from 'node:path';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { applyPlan } from '../../parallel/clean/apply.mjs';
import { cleanLayout } from '../../parallel/clean/worktree/layout.mjs';
import { addWorktree, makeRepo, put, snapshot, touch, withCaches } from './support.mjs';

let repos;
let live;
let qa;
let restore;

beforeEach(() => {
  repos = makeRepo();
  live = addWorktree(repos, 'flutter-live', '-b', 'flutter/live');
  qa = addWorktree(repos, 'qa-desktop');
  put(join(repos.wt, 'ops-old', 'a.bin'), 10);
  put(join(repos.wt, 'docs-x', '.git'), 5);
  put(join(repos.wt, 'ops-stray', 'a.bin'), 10);
  put(join(repos.wt, 'notes', 'a.bin'), 10);
  put(join(repos.base, 'outside', 'a.bin'), 10);
  put(join(qa, 'app', 'build', 'b.bin'), 10);
  put(join(qa, 'app', '.dart_tool', 'flutter_build', 'x', 'a.bin'), 10);
  put(join(repos.wt, '.hidden'), 1);
  restore = withCaches(['app/.dart_tool/flutter_build']);
});

afterEach(() => restore());

const refusing = [
  ['a folder git names as a worktree', () => ({ path: live, kind: 'folder' }), /git names/],
  ['a folder with a .git', () => ({ path: join(repos.wt, 'docs-x'), kind: 'folder' }), /\.git/],
  ['the main folder', () => ({ path: repos.root, kind: 'folder' }), /main folder/],
  ['a folder that holds the main folder', () => ({ path: repos.base, kind: 'folder' }), /holds/],
  ['a folder outside the worktree folder', () => ({ path: join(repos.base, 'outside'), kind: 'folder' }), /not at the root/],
  ['a folder that is not named for a role', () => ({ path: join(repos.wt, 'notes'), kind: 'folder' }), /not <role>-<slug>/],
  ['a path that is not plain', () => ({ path: [repos.wt, 'ops-old', '..', 'ops-old'].join(sep), kind: 'folder' }), /absolute and plain/],
  ['a file of a registered worktree', () => ({ path: join(live, 'app', 'tracked.txt'), kind: 'file' }), /not at the root/],
  ['a file of a registered worktree named as a cache entry', () => ({ path: join(qa, 'app', 'build', 'b.bin'), kind: 'cache' }), /not a named cache/],
  ['a dotfile at the root', () => ({ path: join(repos.wt, '.hidden'), kind: 'file' }), /dotfile/],
  ['a record whose folder exists', () => ({ path: live, kind: 'record' }), /folder exists/],
  ['a record git does not hold', () => ({ path: join(repos.wt, 'ops-old'), kind: 'record' }), /names no worktree/],
];

for (const [name, item, reason] of refusing) {
  test(`TC-kit-clean-worktrees-02 the guard refuses ${name} and removes nothing, not even the valid item beside it`, () => {
    const layout = cleanLayout(repos.root);
    touch(join(repos.wt, 'ops-old'), 60 * 60 * 1000);
    const before = [repos.root, live, qa, repos.wt, join(repos.base, 'outside')].map(snapshot);

    const answer = applyPlan([{ path: join(repos.wt, 'ops-old'), kind: 'folder', bytes: 10 }, { ...item(), bytes: 1 }], layout);

    assert.equal(answer.ok, false);
    assert.match(answer.refused[0].reason, reason);
    assert.deepEqual(answer.removed, []);
    assert.deepEqual([repos.root, live, qa, repos.wt, join(repos.base, 'outside')].map(snapshot), before);
  });
}

test('TC-kit-clean-worktrees-02 a folder given as a file is refused', () => {
  const layout = cleanLayout(repos.root);

  const answer = applyPlan([{ path: join(repos.wt, 'ops-stray'), kind: 'file', bytes: 1 }], layout);

  assert.match(answer.refused[0].reason, /not a plain file/);
  assert.ok(existsSync(join(repos.wt, 'ops-stray', 'a.bin')));
});

test('TC-kit-clean-worktrees-02 a valid plan removes its items and an entry of a named cache goes', () => {
  const layout = cleanLayout(repos.root);
  const entry = join(qa, 'app', '.dart_tool', 'flutter_build', 'x');

  const answer = applyPlan([{ path: entry, kind: 'cache', bytes: 10 }, { path: join(repos.wt, 'ops-old'), kind: 'folder', bytes: 10 }], layout);

  assert.equal(answer.ok, true);
  assert.equal(answer.freedBytes, 20);
  assert.ok(!existsSync(entry) && !existsSync(join(repos.wt, 'ops-old')));
});
