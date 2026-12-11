import { existsSync, lstatSync } from 'node:fs';
import { basename, join } from 'node:path';
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { steps } from '../../skill.mjs';
import { HOUR_MS, addWorktree, gitIn, makeRepo, put, rmQuiet, snapshot, touch } from './support.mjs';

let repos;

beforeEach(() => {
  repos = makeRepo();
});

const names = (items) => items.map(({ path }) => basename(path));
const clean = (...args) => steps.clean(repos.context, args);

test('TC-kit-clean-worktrees-01 clean lists a leftover folder, a stale record and a loose file, and clean --yes removes them and frees 3500 bytes', async () => {
  const gone = addWorktree(repos, 'ops-gone', '-b', 'ops/gone');
  rmQuiet(gone);
  put(join(repos.wt, 'flutter-old-task', 'build.bin'), 3000);
  touch(join(repos.wt, 'flutter-old-task'), HOUR_MS);
  put(join(repos.wt, 'run.log'), 500);

  const listed = await clean();

  assert.equal(listed.ok, true);
  assert.deepEqual(listed.listed.map(({ path, bytes }) => [basename(path), bytes]).sort(), [['flutter-old-task', 3000], ['ops-gone', 0], ['run.log', 500]]);
  assert.ok(existsSync(join(repos.wt, 'flutter-old-task')) && existsSync(join(repos.wt, 'run.log')));
  assert.match(gitIn(repos.root, 'worktree', 'list'), /ops-gone/);

  const removed = await clean('--yes');

  assert.deepEqual(names(removed.removed.map((path) => ({ path }))).sort(), ['flutter-old-task', 'ops-gone', 'run.log']);
  assert.equal(removed.freedBytes, 3500);
  assert.ok(!existsSync(join(repos.wt, 'flutter-old-task')) && !existsSync(join(repos.wt, 'run.log')));
  assert.doesNotMatch(gitIn(repos.root, 'worktree', 'list'), /ops-gone/);

  const again = await clean('--yes');

  assert.deepEqual(again.removed, []);
  assert.equal(again.freedBytes, 0);
});

test('TC-kit-clean-worktrees-02 clean --yes removes only the old task folder and leaves every registered worktree and the main folder as they were', async () => {
  const live = addWorktree(repos, 'flutter-live', '-b', 'flutter/live');
  put(join(live, 'app', 'build', 'out.bin'), 2000);
  put(join(live, 'app', 'tracked.txt'), 40);
  const qa = addWorktree(repos, 'qa-desktop');
  put(join(qa, 'app', 'build', 'qa.bin'), 700);
  put(join(repos.wt, 'notes', 'a.txt'), 10);
  put(join(repos.wt, 'ops-fix-x', 'a.txt'), 20);
  touch(join(repos.wt, 'ops-fix-x'), HOUR_MS);
  put(join(repos.wt, 'ops-new', 'a.txt'), 30);
  put(join(repos.wt, 'docs-x', '.git'), 5);
  touch(join(repos.wt, 'docs-x'), HOUR_MS);
  put(join(repos.wt, '.gitkeep'), 0);
  const before = [repos.root, live, qa].map(snapshot);

  const answer = await clean('--yes');

  assert.deepEqual(answer.removed.map((path) => basename(path)), ['ops-fix-x']);
  assert.deepEqual(answer.kept.map(({ path, reason }) => [basename(path), reason]).sort(), [['notes', 'unknown'], ['ops-new', 'recent']]);
  for (const kept of ['notes', 'ops-new', 'docs-x', '.gitkeep', 'flutter-live', 'qa-desktop']) assert.ok(existsSync(join(repos.wt, kept)), kept);
  assert.deepEqual([repos.root, live, qa].map(snapshot), before);
});

test('TC-kit-clean-scan-vanish-01 a top-level entry whose stat throws is neither listed nor kept and the other leftovers are still listed, with no failure', async () => {
  put(join(repos.wt, 'ops-a', 'a.bin'), 10);
  touch(join(repos.wt, 'ops-a'), HOUR_MS);
  put(join(repos.wt, 'ops-b', 'b.bin'), 20);
  touch(join(repos.wt, 'ops-b'), HOUR_MS);
  const entryStat = (path) => {
    if (basename(path) === 'ops-a') throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    return lstatSync(path);
  };

  const listed = await steps.clean({ ...repos.context, entryStat }, []);

  assert.equal(listed.ok, true);
  assert.deepEqual(listed.listed.map(({ path, bytes }) => [basename(path), bytes]), [['ops-b', 20]]);
  assert.deepEqual(listed.kept, []);

  const removed = await steps.clean({ ...repos.context, entryStat }, ['--yes']);

  assert.equal(removed.ok, true);
  assert.deepEqual(removed.removed.map((path) => basename(path)), ['ops-b']);
  assert.ok(existsSync(join(repos.wt, 'ops-a')));
});
