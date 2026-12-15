import '../../../support/temp.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { cli } from '../../../heavy/run/cli.mjs';
import { until } from '../../../heavy/run/support.mjs';
import { fakeClock } from '../../../support/clock/fake-clock.mjs';
import { historyLines, monthFiles, runLines } from '../lines.mjs';

const MINUTE = 60 * 1000;
const turns = async (count = 5) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => setImmediate(resolve));
};

/** `resources` with `argv` on the fake child and a clock that moves only when `minutes` passes it on. */
function stepped(argv, { deps = {}, ...overrides } = {}) {
  const clock = fakeClock({ stepped: true });
  const run = cli(argv, { ...overrides, deps: { now: clock.now, sleep: clock.sleep, ...deps } });
  const minutes = async (count) => {
    for (let index = 0; index < count; index += 1) {
      clock.advance(MINUTE);
      await turns();
    }
  };
  const started = () => until(() => run.child.listenerCount('exit') > 0, 'the start of the command');
  return { ...run, clock, minutes, started };
}

const finishedOf = (run) => runLines(run.dir).filter(({ event }) => event === 'finished');
const how = ({ result, exitCode, ms }) => ({ result, exitCode, ms });

for (const [code, result] of [[0, 'passed'], [3, 'failed']]) {
  test(`TC-one-queue-one-history-02 a run that exits ${code} at 1 min is ${result} with its code and 60000 ms`, async () => {
    const run = stepped(['run', 'cpu', '--holder', 'lines', '--', 'node', 'x.mjs']);
    const running = run.run();
    await run.started();
    await run.minutes(1);
    run.child.emit('exit', code);
    assert.equal(await running, code);
    assert.deepEqual(finishedOf(run).map(how), [{ result, exitCode: code, ms: 60000 }]);
  });
}

test('TC-one-queue-one-history-02 a named run past its limit of 30 min is timedOut with no code and 1800000 ms', async () => {
  const run = stepped(['run', 'cpu', '--holder', 'lines', '--run', 'node --test', '--cwd', 'D:/wt/task-7']);
  const running = run.run();
  await run.started();
  await run.minutes(30);
  assert.equal(await running, 124);
  const [finished] = finishedOf(run);
  assert.deepEqual(how(finished), { result: 'timedOut', exitCode: null, ms: 1800000 });
  assert.deepEqual([finished.kind, finished.command, finished.limitMs], ['node --test', 'node --test kit/scripts/**/*.test.mjs', 1800000]);
});

test('TC-one-queue-one-history-02 a run aborted at 2 min is stopped with no code and 120000 ms', async () => {
  const stop = new AbortController();
  const run = stepped(['run', 'cpu', '--holder', 'lines', '--', 'node', 'x.mjs'], { deps: { signal: stop.signal } });
  const running = run.run();
  await run.started();
  await run.minutes(2);
  stop.abort();
  assert.equal(await running, 130);
  assert.deepEqual(finishedOf(run).map(how), [{ result: 'stopped', exitCode: null, ms: 120000 }]);
});

test('TC-one-queue-one-history-02 a short run cut at its 3 min is overLimit, short, with its limit of 180000 ms', async () => {
  const run = stepped(['run', 'cpu', '--short', '--holder', 'lines', '--', 'node', 'x.mjs']);
  const running = run.run();
  await run.started();
  await run.minutes(3);
  assert.equal(await running, 124);
  const [finished] = finishedOf(run);
  assert.deepEqual({ ...how(finished), short: finished.short, limitMs: finished.limitMs }, { result: 'overLimit', exitCode: null, ms: 180000, short: true, limitMs: 180000 });
});

test('TC-one-queue-one-history-02 a launcher that throws leaves a failed run with no code and 0 ms', async () => {
  const run = stepped(['run', 'cpu', '--holder', 'lines', '--', 'nothing-here'], { deps: { launch: () => { throw new Error('no such program'); } } });
  assert.equal(await run.run(), 1);
  assert.deepEqual(finishedOf(run).map(how), [{ result: 'failed', exitCode: null, ms: 0 }]);
});

test('TC-one-queue-one-history-02 the run lines stand between the lines of the place, name it, and repeat what started said', async () => {
  const run = stepped(['run', 'cpu', '--holder', 'lines', '--agent', 'core', '--project', 'kit', '--', 'node', 'x.mjs']);
  const running = run.run();
  await run.started();
  await run.minutes(1);
  run.child.emit('exit', 0);
  await running;
  const [joined] = historyLines(run.dir);
  const [started, finished] = runLines(run.dir);
  assert.match(started.key, /^run\|[0-9a-f]{12}$/);
  assert.deepEqual({ ...finished, at: started.at, event: 'started' }, { ...started, result: 'passed', exitCode: 0, ms: 60000 });
  assert.deepEqual([started.resource, started.place, started.holder, started.agent, started.project], ['cpu', joined.key, 'lines', 'core', 'kit']);
  const order = monthFiles(run.dir).flatMap((file) => readFileSync(file, 'utf8').split('\n').filter(Boolean)).map((line) => JSON.parse(line).event);
  assert.deepEqual(order, ['joined', 'admitted', 'started', 'finished', 'ended']);
});

test('a run that has started and not ended stands in the history by its started line alone', async () => {
  const run = stepped(['run', 'cpu', '--holder', 'lines', '--', 'node', 'x.mjs']);
  run.run();
  await run.started();
  assert.deepEqual(runLines(run.dir).map(({ event }) => event), ['started']);
});
