import { MINUTE, until } from './support.mjs';
import { cli, historyOnDisk } from './cli.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { historyLines, runLines } from '../../resources/history/lines.mjs';

const endedOutcomes = (parts) => historyLines(parts.dir).filter((line) => line.event === 'ended').map((line) => line.outcome);

test('TC-queued-run-limit-04 a run without --run has no limit: it is not ended after 10 hours and answers its own code', async () => {
  const run = cli(['run', 'cpu', '--holder', 'plain', '--', 'node', 'build.mjs']);
  const running = run.run();
  await until(() => run.clock.now() >= 600 * MINUTE, 'the clock passing 10 hours');
  run.child.emit('exit', 7);
  assert.equal(await running, 7);
  assert.deepEqual(run.ended, []);
  assert.deepEqual(Object.keys(historyOnDisk(run)), ['run: node build.mjs']);
});

test('a run named by --run gets the effective limit of its entry and is ended past it', async () => {
  const run = cli(['run', 'cpu', '--holder', 'named', '--run', 'node --test', '--cwd', 'D:/wt/task-7']);
  assert.equal(await run.run(), 124);
  assert.deepEqual(run.ended, [4242]);
  assert.equal(run.clock.now(), 30 * MINUTE);
  assert.deepEqual(endedOutcomes(run), ['failed']);
  assert.deepEqual(Object.keys(historyOnDisk(run)), ['node --test :: node --test kit/scripts/**/*.test.mjs']);
  assert.match(run.err.join('\n'), /ended after 30 min \(limit 30 min\)/);
});

test('TC-queued-run-limit-05 a seen run that fails by its method leaves a lesson, one that fails its tests does not, and its code is unchanged', async () => {
  const missing = cli(['run', 'cpu', '--holder', 'seen', '--', 'flutter', 'test']);
  const first = missing.run();
  await until(() => missing.clock.now() >= MINUTE, 'one heartbeat');
  missing.child.stderr.emit('data', Buffer.from("'flutter' is not recognized as an internal or external command\n"));
  missing.child.emit('exit', 1);
  assert.equal(await first, 1);
  assert.deepEqual(missing.lessons.list().map((lesson) => [lesson.kind, lesson.check, lesson.count]), [['missing-tool', 'run: flutter test', 1]]);
  assert.deepEqual(historyOnDisk(missing)['run: flutter test **'].map((entry) => entry.outcome), ['failed']);

  const tests = cli(['run', 'cpu', '--holder', 'seen', '--', 'flutter', 'test']);
  const second = tests.run();
  await until(() => tests.clock.now() >= MINUTE, 'one heartbeat');
  tests.child.stdout.emit('data', Buffer.from('3 tests failed\n'));
  tests.child.emit('exit', 1);
  assert.equal(await second, 1);
  assert.deepEqual(tests.lessons.list(), []);
  assert.deepEqual(historyOnDisk(tests)['run: flutter test **'].map((entry) => entry.outcome), ['failed']);
});

test('TC-queued-run-limit-06 a run stopped by a signal answers 130, is released stopped, stands in the history as stopped, counts in no limit and records no lesson', async () => {
  const stop = new AbortController();
  const run = cli(['run', 'cpu', '--holder', 'stopped', '--', 'flutter', 'test'], { deps: { signal: stop.signal } });
  const running = run.run();
  await until(() => run.clock.now() >= 2 * MINUTE, 'two heartbeats');
  stop.abort();
  assert.equal(await running, 130);
  assert.deepEqual(run.ended, [4242]);
  assert.deepEqual(endedOutcomes(run), ['stopped']);
  const finished = runLines(run.dir).filter((line) => line.event === 'finished');
  assert.deepEqual(finished.map(({ kind, result, exitCode }) => ({ kind, result, exitCode })), [{ kind: 'run: flutter test **', result: 'stopped', exitCode: null }]);
  assert.ok(finished[0].ms >= 2 * MINUTE, String(finished[0].ms));
  assert.deepEqual(historyOnDisk(run), {});
  assert.deepEqual(finished.filter(({ kind }) => kind === 'run: flutter test **').map(({ result }) => result), ['stopped']);
  assert.equal(run.history.limit({ kind: 'run: flutter test **' }, 30 * MINUTE), 30 * MINUTE);
  assert.deepEqual(run.lessons.list(), []);
});

test('--run refuses the name of a seen run as an unknown run and lists only the configured ones', async () => {
  const seen = cli(['run', 'cpu', '--holder', 'seen', '--', 'flutter', 'test']);
  const first = seen.run();
  await until(() => seen.clock.now() >= MINUTE, 'one heartbeat');
  seen.child.emit('exit', 0);
  await first;
  const named = cli(['run', 'cpu', '--holder', 'named', '--run', 'run: flutter test'], { deps: { history: seen.history, lessons: seen.lessons } });
  assert.equal(await named.run(), 2);
  assert.deepEqual(named.ended, []);
  assert.match(named.err.join('\n'), /unknown run "run: flutter test"; the known runs are check-repo-form, node --test, flutter test \(app\)$/);
});
