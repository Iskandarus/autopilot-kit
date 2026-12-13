import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { started } from '../../checks/remote/support.mjs';
import { CLOUD, cloudPlace } from '../../resources/cloud/support.mjs';
import { readState, request, untilTrue } from '../../resources/support.mjs';
import { HOLDER } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { GATES } from '../run-on/support.mjs';
import { cloudWorld } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const placesOn = (resource) => readState(world.queued.dir).filter((place) => place.resource === resource);
const waitingFor = async (what) => {
  const own = () => readState(world.queued.dir).find((place) => place.what === what && place.state === 'waiting');
  await untilTrue(own, `${what} waiting for its place`);
  return own().key;
};
const another = { cpu: request('another'), [CLOUD]: cloudPlace('another', { vcpu: 4, capacity: 4 }) };
const refusalOf = (gate, check, key) => {
  const step = gate.split(' ')[0];
  return `The processor queue gave ${step} no place for ${check}: the place ${key} is no longer in the queue. Call ${step} again.`;
};

for (const { gate, call, place } of GATES) {
  for (const { runOn, resource, remote } of [
    { runOn: 'local', resource: 'cpu', remote: undefined },
    { runOn: 'cloud', resource: CLOUD, remote: { ran: [], fellBack: [] } },
    { runOn: 'hybrid', resource: CLOUD, remote: { ran: [], fellBack: [] } },
  ]) {
    test(`${gate} in the mode ${runOn} refuses and starts nothing once its waiting place is given up`, async () => {
      world = await cloudWorld({ runOn, cheap: [NODE_TEST], vcpuAtOnce: 4 });
      const { queue } = world.queued;
      const other = queue.enqueue(another[resource]);
      const running = call(world);
      const key = await waitingFor(place(PYTEST));

      queue.leave(key);
      const result = await running;

      assert.deepEqual([result.ok, result.reason], [false, refusalOf(gate, PYTEST, key)]);
      assert.deepEqual(result.remote, remote);
      assert.deepEqual(world.fake.calls, []);
      assert.deepEqual(world.localRuns().filter((line) => line === PYTEST), []);
      assert.deepEqual(readState(world.queued.dir).map((held) => held.key), [other.key]);
      assert.equal(existsSync(world.recordFile()), false);
    });
  }
}

test('checks N in the mode hybrid keeps the verdict before the place that was given up and names the check after it', async () => {
  let other = null;
  world = await cloudWorld({ runOn: 'hybrid', vcpuAtOnce: 4 }, { script: { 'ecs run-task': () => {
    other = world.queued.queue.enqueue(another[CLOUD]);
    return started();
  } } });
  const { queue } = world.queued;
  const [{ call, place }] = GATES;
  const running = call(world);
  const key = await waitingFor(place(NODE_TEST));

  queue.leave(key);
  const result = await running;

  assert.deepEqual([result.ok, result.reason], [false, refusalOf('checks', NODE_TEST, key)]);
  assert.deepEqual(result.remote, { ran: [PYTEST], fellBack: [] });
  assert.equal(world.atRun.length, 1);
  assert.deepEqual(world.localRuns(), []);
  assert.deepEqual(placesOn(CLOUD).map((held) => held.key), [other.key]);
});
