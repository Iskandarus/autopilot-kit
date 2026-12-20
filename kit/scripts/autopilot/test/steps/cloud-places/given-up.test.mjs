import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { answered, started } from '../../checks/remote/support.mjs';
import { AWS, CLOUD, cloudPlace } from '../../resources/cloud/support.mjs';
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
const bothBusy = (check) => ({ check, machine: AWS, reason: `both are busy: a place is expected in 10 min in ${AWS} and in 30 min on this computer` });
const refusalOf = (gate, check, key) => {
  const step = gate.split(' ')[0];
  return `The queue gave ${step} no place for ${check}: the place ${key} is no longer in the queue. Call ${step} again.`;
};

for (const { gate, call, place } of GATES) {
  for (const { runOn, resource, remote, busy = [] } of [
    { runOn: 'local', resource: 'cpu', remote: undefined },
    { runOn: 'cloud', resource: CLOUD, remote: { ran: [], fellBack: [] } },
    { runOn: 'hybrid', resource: CLOUD, remote: { ran: [], fellBack: [], chosen: [bothBusy(PYTEST)] }, busy: ['cpu'] },
  ]) {
    test(`${gate} in the mode ${runOn} refuses and starts nothing once its waiting place is given up`, async () => {
      world = await cloudWorld({ runOn, cheap: [NODE_TEST], vcpuAtOnce: 4 });
      const { queue } = world.queued;
      const others = [resource, ...busy].map((name) => queue.enqueue(another[name]));
      const running = call(world);
      const key = await waitingFor(place(PYTEST));

      queue.leave(key);
      const result = await running;

      assert.deepEqual([result.ok, result.reason], [false, refusalOf(gate, PYTEST, key)]);
      assert.deepEqual(result.remote, remote);
      assert.deepEqual(world.fake.calls, []);
      assert.deepEqual(world.localRuns().filter((line) => line === PYTEST), []);
      assert.deepEqual(readState(world.queued.dir).map((held) => held.key), others.map((other) => other.key));
      assert.equal(existsSync(world.recordFile()), false);
    });
  }
}

test('checks N in the mode hybrid keeps the verdict before the place that was given up and names the check after it', async () => {
  let other = null;
  world = await cloudWorld({ runOn: 'hybrid', vcpuAtOnce: 4 }, { script: { 'ecs run-task': () => {
    other = world.queued.queue.enqueue(another[CLOUD]);
    world.queued.queue.enqueue(another.cpu);
    return started();
  } } });
  const { queue } = world.queued;
  const [{ call, place }] = GATES;
  const running = call(world);
  const key = await waitingFor(place(NODE_TEST));

  queue.leave(key);
  const result = await running;

  assert.deepEqual([result.ok, result.reason], [false, refusalOf('checks', NODE_TEST, key)]);
  const { chosen, ...remote } = result.remote;
  assert.deepEqual(remote, { ran: [PYTEST], fellBack: [] });
  assert.deepEqual(chosen.map(({ check, machine }) => [check, machine]), [[PYTEST, AWS], [NODE_TEST, AWS]]);
  assert.equal(world.atRun.length, 1);
  assert.deepEqual(world.localRuns(), []);
  assert.deepEqual(placesOn(CLOUD).map((held) => held.key), [other.key]);
});

for (const { name, during, why, held } of [
  { name: 'is gone', during: (key) => world.queued.queue.release(key, 'failed'), why: (key) => `the place ${key} is no longer in the queue`, held: 0 },
  { name: 'cannot be marked', during: () => Object.assign(world.queued.queue, { mark: () => { throw new Error('the lock is held'); } }), why: () => 'the lock is held', held: 1 },
]) {
  test(`the task of a run whose place ${name} by the end of the upload starts with one line about it in the log`, async () => {
    let key = null;
    world = await cloudWorld({ runOn: 'cloud', cheap: [NODE_TEST] }, { script: { 's3 presign': () => {
      [{ key }] = placesOn(CLOUD);
      during(key);
      return answered('https://example.test/upload');
    } } });

    const result = await world.checks();

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(world.atRun.map(({ places }) => places.length), [held]);
    assert.deepEqual(world.recordLog().split('\n').filter((line) => line.includes('place')), [`(the run's place in the machine's queue could not be marked: ${why(key)}; its task starts all the same)`]);
  });
}
