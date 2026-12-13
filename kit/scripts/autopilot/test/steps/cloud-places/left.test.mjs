import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { SECOND_TASK, TASK, answered, failed, json, started, stoppedTask, taskState } from '../../checks/remote/support.mjs';
import { HOLDER, MINUTE } from '../ready/support.mjs';
import { NODE_TEST } from '../remote-gates/support.mjs';
import { cloudWorld, driveFromRun } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const DENIED = failed(254, 'An error occurred (AccessDeniedException) when calling the StopTask operation');
const MODE = { runOn: 'cloud', cheap: [NODE_TEST] };

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

for (const { name, script, left, task, runs } of [
  { name: 'stop-task fails', script: { 'ecs describe-tasks': () => taskState('RUNNING'), 'ecs stop-task': [DENIED] }, left: TASK, task: TASK, runs: 1 },
  { name: 'the run-task answer is lost twice', script: { 'ecs run-task': answered('') }, left: '--started-by autopilot-example-sandbox', task: 'starting', runs: 2 },
]) {
  test(`TC-cloud-places-05 the place of a check of 30 min stays marked to 40 min after run-task when ${name}`, async () => {
    world = await cloudWorld(MODE, { script, oneClock: true });
    const { clock, queue } = world.queued;

    const result = await driveFromRun(world, world.checks());

    assert.equal(result.ok, false);
    assert.equal(world.atRun.length, runs);
    const last = world.atRun[0].at + 40 * MINUTE;
    assert.ok(clock.now() < last, `${clock.now()} ms`);
    assert.deepEqual(world.cloudPlaces().map((place) => [place.state, place.left, place.cloudTask, Date.parse(place.until)]), [['holding', left, task, last]]);

    clock.advance(last - clock.now());
    queue.evaluate();
    assert.equal(world.cloudPlaces().length, 1);
    clock.advance(1000);
    queue.evaluate();
    assert.deepEqual(world.cloudPlaces(), []);
    assert.deepEqual([world.cloudLines().at(-1).event, world.cloudLines().at(-1).outcome], ['ended', 'stale']);
  });
}

test('a run whose starting answer was lost once gives its place back when the rerun on FARGATE passes', async () => {
  const noCapacity = json({ tasks: [], failures: [{ reason: 'Capacity is unavailable at this time. Please try again later or in a different availability zone' }] });
  world = await cloudWorld(MODE, { script: { 'ecs run-task': [answered(''), noCapacity, started(SECOND_TASK, 'FARGATE')] } });

  const result = await world.checks();

  assert.equal(result.ok, true, result.reason);
  assert.equal(world.atRun.length, 3);
  assert.deepEqual(world.cloudPlaces(), []);
  assert.equal(world.cloudLines().at(-1).outcome, 'done');
});

test('the run on FARGATE after a Spot interruption keeps the place and gives it a limit of its own', async () => {
  const interrupted = stoppedTask({ exitCode: 143, stopCode: 'SpotInterruption', stoppedReason: 'Your Spot Task was interrupted.' });
  const script = { 'ecs run-task': [started(), started(SECOND_TASK, 'FARGATE')], 'ecs describe-tasks': [taskState('RUNNING'), interrupted, taskState('RUNNING'), stoppedTask()] };
  world = await cloudWorld(MODE, { script, oneClock: true });

  const result = await driveFromRun(world, world.checks());

  assert.equal(result.ok, true, result.reason);
  const [spot, onDemand] = world.atRun;
  assert.ok(onDemand.at > spot.at);
  assert.equal(onDemand.places[0].key, spot.places[0].key);
  assert.deepEqual([spot, onDemand].map(({ at, places }) => Date.parse(places[0].until) - at), [40 * MINUTE, 40 * MINUTE]);
  assert.deepEqual(onDemand.places.map(({ cloudTask }) => cloudTask), ['starting']);
  assert.deepEqual(world.cloudPlaces(), []);
});
