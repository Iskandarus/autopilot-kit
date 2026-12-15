import '../../../support/temp.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openHistory, recentRuns } from '../../../../heavy/history/store.mjs';
import { finishedRuns } from '../../../../resources/history/runs.mjs';
import { cli } from '../../../heavy/run/cli.mjs';
import { until } from '../../../heavy/run/support.mjs';
import { fakeClock } from '../../../support/clock/fake-clock.mjs';
import { openQueue as openOlderQueue } from '../../cloud/older/queue.mjs';
import { readState, request, setup } from '../../support.mjs';
import { monthFiles } from '../lines.mjs';

const MINUTE = 60 * 1000;
const WHAT = 'run of H1';

const inOrder = (dir) => monthFiles(dir).flatMap((file) => readFileSync(file, 'utf8').split('\n').filter(Boolean)).map((line) => JSON.parse(line));

test('TC-one-queue-one-history-05 the older queue finds the failed place of the new command past its run lines and retries it', async () => {
  const clock = fakeClock({ stepped: true });
  const run = cli(['run', 'cpu', '--holder', 'H1', '--agent', 'core', '--project', 'kit', '--what', WHAT, '--', 'node', 'x.mjs'], { deps: { now: clock.now, sleep: clock.sleep } });
  const running = run.run();
  await until(() => run.child.listenerCount('exit') > 0, 'the start of the command');
  run.child.emit('exit', 1);
  assert.equal(await running, 1);
  const [joined] = inOrder(run.dir);
  assert.deepEqual(inOrder(run.dir).map(({ event, key }) => [event, key === joined.key]), [['joined', true], ['admitted', true], ['started', false], ['finished', false], ['ended', true]]);

  clock.wait(20 * MINUTE);
  const older = openOlderQueue({ dir: run.dir, now: clock.now, sleep: clock.sleep, alive: () => true, watch: null });
  const own = older.enqueue(request('H1', { what: WHAT }));

  assert.equal(own.state, 'holding');
  assert.deepEqual(readState(run.dir).map(({ key }) => key), [own.key]);
  assert.equal(readState(run.dir).some((entry) => String(entry.key).startsWith('run|') || 'kind' in entry || 'place' in entry), false);
  older.release(own.key);
  const ownLines = inOrder(run.dir).filter(({ key }) => key === own.key);
  assert.deepEqual(ownLines.map(({ event, outcome, retryOf }) => [event, outcome ?? null, retryOf ?? null]), [['joined', null, joined.key], ['admitted', null, null], ['ended', 'done', null]]);
  assert.deepEqual(readState(run.dir), []);
});

test('TC-one-queue-one-history-05 a history with only the lines of the older queue gives the new reader no run and the configured limit', () => {
  const { dir, clock } = setup();
  const older = openOlderQueue({ dir, now: clock.now, sleep: clock.sleep, alive: () => true, watch: null });
  const own = older.enqueue(request('H2'));
  clock.wait(5 * MINUTE);
  older.release(own.key, 'failed');
  const check = { name: 'node --test', command: 'node', args: ['--test'] };

  assert.deepEqual(finishedRuns(dir, clock.now), []);
  const history = openHistory({ dir, now: clock.now });
  assert.deepEqual(recentRuns(finishedRuns(dir, clock.now)), []);
  assert.equal(history.limit(check, 30 * MINUTE), 30 * MINUTE);
});
