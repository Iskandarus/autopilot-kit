import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { stoppedTask, taskState } from '../../checks/remote/support.mjs';
import { ARN, cloudPlace, isoAt } from '../../resources/cloud/support.mjs';
import { HALF_WRITTEN, turns, untilTrue } from '../../resources/support.mjs';
import { HOLDER, ISSUE, MINUTE } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { checksWorld } from '../remote-checks/support.mjs';
import { cloudWorld, driveFromRun } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const MODE = { runOn: 'cloud', cheap: [NODE_TEST], vcpuAtOnce: 4 };
const WAITED = 25 * MINUTE;
const untilStopped = (call, aws) => (aws.of('ecs stop-task').length > 0 ? stoppedTask({ exitCode: null, stopCode: 'UserInitiated', stoppedReason: 'stopped' }) : taskState('RUNNING'));

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

/** `checks N` begun while a run of another session fills the cloud; answers its promise and the key of that session's place. */
async function beginFull(script) {
  world = await cloudWorld(MODE, { script, oneClock: true });
  const { queue } = world.queued;
  const other = queue.enqueue(cloudPlace('another', { vcpu: 4, capacity: 4, minutes: 25 }));
  queue.mark(other.key, { cloudTask: ARN, until: isoAt(60 * MINUTE) });
  const running = world.checks();
  await untilTrue(() => world.cloudPlaces().length === 2, 'joining the queue of the cloud');
  return { running, other };
}

test('TC-cloud-places-06 checks N waits for the place in the cloud before any aws call, then gets its whole limit, with the wait in no duration', async () => {
  const { running, other } = await beginFull({ 'ecs describe-tasks': untilStopped });
  const { clock, queue } = world.queued;
  assert.deepEqual(world.cloudPlaces().map(({ holder, state, vcpu, capacity }) => [holder, state, vcpu, capacity]), [['another', 'holding', 4, 4], [HOLDER, 'waiting', 4, 4]]);
  while (clock.now() < WAITED) {
    clock.advance(30 * 1000);
    await turns(3);
  }
  assert.deepEqual(world.fake.calls, []);

  queue.release(other.key, 'done');
  const result = await driveFromRun(world, running);

  const [run] = world.fake.of('ecs run-task');
  const [stop] = world.fake.of('ecs stop-task');
  assert.ok(world.fake.calls[0].at >= WAITED);
  assert.equal(stop.at - run.at, 30 * MINUTE);
  const row = result.checks.find(({ name }) => name === PYTEST);
  assert.deepEqual([row.timedOut, row.remote], [true, true]);
  assert.ok(row.durationMs >= 30 * MINUTE && row.durationMs < 35 * MINUTE, `${row.durationMs} ms`);
});

test('TC-cloud-places-06 a SIGINT while checks N waits for the place in the cloud starts no task and leaves no record', async () => {
  const { running, other } = await beginFull();

  world.fake.signals.emit('SIGINT');
  const result = await running;

  assert.equal(result.ok, false);
  assert.ok(result.reason.startsWith(`checks was stopped by a signal while ${PYTEST} waited for a place in the cloud`), result.reason);
  assert.deepEqual(result.remote, { ran: [], fellBack: [] });
  assert.deepEqual(world.fake.calls, []);
  assert.deepEqual(world.cloudPlaces().map(({ key }) => key), [other.key]);
  assert.deepEqual(world.cloudLines().filter(({ what }) => what === `checks ${ISSUE}: ${PYTEST}`).map(({ event, outcome }) => [event, outcome]), [['joined', undefined], ['ended', 'stopped']]);
  assert.equal(existsSync(world.recordFile()), false);
});

test('a queue that cannot be read leaves the run in the cloud without a place, with one line in the log', async () => {
  world = await checksWorld();
  writeFileSync(join(world.queued.dir, 'resources-in-use.json'), HALF_WRITTEN);

  const result = await world.checks();

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(result.remote, { ran: [PYTEST], fellBack: [] });
  assert.equal(world.recordLog().split('\n').filter((line) => line.startsWith("(the machine's queue gave the run no place: ") && line.endsWith('; it goes on without one)')).length, 1);
});
