import { existsSync, lstatSync, readdirSync } from 'node:fs';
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

const vanished = (code) => Object.assign(new Error(code), { code });

test('TC-clean-folder-vanish-01 a worktree folder that cannot be read is empty and the stale record is still listed, with no failure', async () => {
  rmQuiet(addWorktree(repos, 'ops-gone', '-b', 'ops/gone'));
  put(join(repos.wt, 'ops-old', 'o.bin'), 10);
  touch(join(repos.wt, 'ops-old'), HOUR_MS);
  const readDir = (path) => {
    if (path === repos.wt) throw vanished('ENOENT');
    return readdirSync(path);
  };

  const answer = await steps.clean({ ...repos.context, readDir }, []);

  assert.equal(answer.ok, true);
  assert.deepEqual(answer.listed.map(({ path, kind }) => [basename(path), kind]), [['ops-gone', 'record']]);
  assert.deepEqual(answer.kept, []);
  assert.ok(existsSync(join(repos.wt, 'ops-old')));
});

for (const [name, kind, code] of [['ops-a', 'folder', 'ENOENT'], ['old.log', 'file', 'ENOENT'], ['ops-a', 'folder', 'EACCES']]) {
  test(`TC-clean-folder-vanish-03 ${kind} ${name} whose guard stat throws ${code} refuses the whole plan as gone and removes nothing`, async () => {
    put(join(repos.wt, 'ops-a', 'a.bin'), 10);
    touch(join(repos.wt, 'ops-a'), HOUR_MS);
    put(join(repos.wt, 'ops-b', 'b.bin'), 20);
    touch(join(repos.wt, 'ops-b'), HOUR_MS);
    put(join(repos.wt, 'old.log'), 5);
    const target = join(repos.wt, name);
    const guardStat = (path) => {
      if (path === target) throw vanished(code);
      return lstatSync(path);
    };

    const answer = await steps.clean({ ...repos.context, guardStat }, ['--yes']);

    assert.equal(answer.ok, false);
    assert.deepEqual(answer.refused, [{ path: target, reason: 'it is gone' }]);
    assert.ok(answer.reason.includes(`${target}: it is gone`));
    assert.deepEqual(answer.removed, []);
    for (const kept of ['ops-a', 'ops-b', 'old.log']) assert.ok(existsSync(join(repos.wt, kept)), kept);
  });
}

test('TC-clean-folder-vanish-04 with no read or guard seam given an old task folder is still listed and removed with --yes', async () => {
  put(join(repos.wt, 'ops-a', 'a.bin'), 10);
  touch(join(repos.wt, 'ops-a'), HOUR_MS);

  const listed = await clean();
  const removed = await clean('--yes');

  assert.deepEqual(listed.listed.map(({ path, bytes }) => [basename(path), bytes]), [['ops-a', 10]]);
  assert.deepEqual(names(removed.removed.map((path) => ({ path }))), ['ops-a']);
  assert.ok(!existsSync(join(repos.wt, 'ops-a')));
});
