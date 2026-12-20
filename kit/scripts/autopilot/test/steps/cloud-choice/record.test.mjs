import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { HOLDER } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { AWS, CLOUD, PC, choiceWorld, ranBefore } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const OTHER_CLOUD = 'aws/999999999999/eu-central-1';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

/** The world with five recorded runs of `pytest -q` in the cloud and here, of those minutes, null for none. */
async function recordedWorld(inCloud, here, mode = {}) {
  world = await choiceWorld({ cheap: [NODE_TEST], ...mode });
  if (inCloud !== null) ranBefore(world, PYTEST, inCloud, { machine: AWS });
  if (here !== null) ranBefore(world, PYTEST, here);
}

for (const { medians: [inCloud, here], wait, machine, ends: [a, b] } of [
  { medians: [3, 1], wait: 0, machine: PC, ends: [3, 1] },
  { medians: [3, 1], wait: 10, machine: AWS, ends: [3, 11] },
  { medians: [3, 3], wait: 0, machine: AWS, ends: [3, 3] },
]) {
  test(`TC-cloud-or-computer-05 with medians of ${inCloud} min in the cloud and ${here} min here and ${wait} min of waiting here the check goes to ${machine}`, async () => {
    await recordedWorld(inCloud, here);
    if (wait > 0) world.hold(wait);

    const result = await world.checks();

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(result.remote, {
      ran: machine === AWS ? [PYTEST] : [], fellBack: [],
      chosen: [{ check: PYTEST, machine, reason: `an end is expected in ${a} min in ${AWS} and in ${b} min on this computer` }],
    });
  });
}

test('TC-cloud-or-computer-05 a median here at the limit of 5 min goes to the cloud however long its queue is', async () => {
  await recordedWorld(3, 5, { vcpuAtOnce: 4 });
  const other = world.fill(600);

  const running = world.checks();
  assert.deepEqual(world.waiting(), [CLOUD]);
  world.queued.queue.release(other.key);
  const result = await running;

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(result.remote, { ran: [PYTEST], fellBack: [], chosen: [{ check: PYTEST, machine: AWS, reason: 'it took 5 min or more on this computer' }] });
});

for (const [where, inCloud, here] of [['the cloud', 3, null], ['this computer', null, 1]]) {
  test(`TC-cloud-or-computer-05 with runs recorded on ${where} only the cloud is taken and the answer has no chosen`, async () => {
    await recordedWorld(inCloud, here);

    const result = await world.checks();

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(result.remote, { ran: [PYTEST], fellBack: [] });
  });
}

test('the runs of another cloud count in no median of the cloud of the section', async () => {
  await recordedWorld(null, 1);
  ranBefore(world, PYTEST, 3, { machine: OTHER_CLOUD });

  const result = await world.checks();

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(result.remote, { ran: [PYTEST], fellBack: [] });
});

test('runs stopped at the limit here send the check to the cloud with no run there yet', async () => {
  world = await choiceWorld({ cheap: [NODE_TEST], vcpuAtOnce: 4 });
  world.fill(600);
  ranBefore(world, PYTEST, 5, { count: 1, result: 'overLimit', limitMs: 5 * 60 * 1000 });

  const running = world.checks();
  assert.deepEqual(world.waiting(), [CLOUD]);
  const [{ key }] = world.queued.queue.list().filter(({ state }) => state === 'waiting');
  world.queued.queue.leave(key);
  const result = await running;

  assert.deepEqual(result.remote.chosen, [{ check: PYTEST, machine: AWS, reason: 'it took 5 min or more on this computer' }]);
});
