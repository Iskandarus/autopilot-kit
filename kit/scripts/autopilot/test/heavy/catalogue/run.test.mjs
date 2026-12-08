import { MAIN_ROOT, TEST_ARGS, entryCheck, runCli, seededQueue, snapshotOf, tempFolder } from './support.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { openLessons } from '../../../heavy/lessons/store.mjs';

test('TC-run-catalogue-02 --run starts the command of the entry in the given folder at its priority', async () => {
  const result = await runCli(['run', 'cpu', '--holder', 'kit-1', '--run', 'node --test', '--cwd', 'D:/wt/task-7'], { dir: await seededQueue() });
  assert.equal(result.code, 0, result.err);
  assert.deepEqual(result.calls, [{ command: 'node', args: TEST_ARGS, cwd: 'D:/wt/task-7' }]);
  assert.deepEqual(result.lowered, ['belowNormal']);
});

test('TC-run-catalogue-02 an area run starts in the folder joined with the area folder', async () => {
  const result = await runCli(['run', 'cpu', '--holder', 'kit-1', '--run', 'flutter test (app)', '--cwd', 'D:/wt/task-7'], { dir: await seededQueue() });
  assert.equal(result.code, 0, result.err);
  assert.deepEqual(result.calls.map((call) => [call.command, call.args, call.cwd.replace(/\\/g, '/')]), [['flutter', ['test'], 'D:/wt/task-7/app']]);
});

test('TC-run-catalogue-03 a run in the main folder is refused, joins no queue and records one wrong-folder lesson', async () => {
  const dir = await seededQueue();
  const before = snapshotOf(dir);
  const lessons = openLessons(join(tempFolder(), 'lessons.json'));
  const result = await runCli(['run', 'cpu', '--holder', 'kit-1', '--run', 'node --test', '--cwd', MAIN_ROOT], { dir, lessons });
  assert.equal(result.code, 2);
  assert.match(result.err, /the check "node --test" is a heavy run for a task worktree, not the main folder D:\/repo: pass --cwd <worktree> or name the main folder with --main$/);
  assert.deepEqual(snapshotOf(dir), before);
  assert.deepEqual(result.calls, []);
  assert.deepEqual(lessons.list().map((lesson) => [lesson.kind, lesson.check, lesson.count]), [['wrong-folder', entryCheck.name, 1]]);
});
