import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { ARN, CLOUD, cloudPlace, isoAt } from '../../resources/cloud/support.mjs';
import { readState } from '../../resources/support.mjs';
import { HOLDER, MINUTE } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { E2E, HEAVY, cloudLines, drive, gatePlaces, heldVcpu, sideWorld } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const OTHER = 'another-session';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

/** Places of another session that hold 8 vCPU each with a task running, `count` of them. */
function othersHolding(count) {
  const { queue } = world.queued;
  return Array.from({ length: count }, () => {
    const held = queue.enqueue(cloudPlace(OTHER, { minutes: 30 }));
    queue.mark(held.key, { cloudTask: ARN, until: isoAt(240 * MINUTE) });
    return held.key;
  });
}

const gateNow = () => gatePlaces(readState(world.queued.dir));
const statesOfGate = () => gateNow().map(({ what, state }) => [what.split(': ')[1], state]);

/** Walks the cloud's history: the most vCPU held at once, the most waiting places of the gate at once, and the keys in the order they joined and were let in. */
function walk(lines) {
  const held = new Map();
  const waiting = new Set();
  const joined = [];
  const admitted = [];
  let most = { vcpu: 0, gateWaiting: 0 };
  for (const line of lines) {
    const ownGate = line.holder === HOLDER && line.what?.startsWith('checks ');
    if (line.event === 'joined') {
      joined.push(line.key);
      if (ownGate) waiting.add(line.key);
    } else if (line.event === 'admitted') {
      admitted.push(line.key);
      waiting.delete(line.key);
      held.set(line.key, line.vcpu);
    } else if (line.event === 'ended') {
      waiting.delete(line.key);
      held.delete(line.key);
    }
    most = { vcpu: Math.max(most.vcpu, [...held.values()].reduce((sum, vcpu) => sum + vcpu, 0)), gateWaiting: Math.max(most.gateWaiting, waiting.size) };
  }
  return { ...most, joined, admitted };
}

/** Asserts what holds in every example: 24 vCPU at most at every `aws` call and in the history, one waiting place of the gate at most, and nobody let in before a place that joined before it. */
function assertFair() {
  assert.deepEqual(world.seen.filter(({ places }) => heldVcpu(places) > 24), []);
  const { vcpu, gateWaiting, joined, admitted } = walk(cloudLines(world));
  assert.ok(vcpu <= 24, `${vcpu} vCPU held at once`);
  assert.ok(gateWaiting <= 1, `${gateWaiting} waiting places of the gate`);
  const order = admitted.map((key) => joined.indexOf(key));
  assert.deepEqual(order, [...order].sort((one, other) => one - other));
}

test('TC-cloud-checks-side-by-side-03 (a) beside 16 vCPU of another session the gate holds one place and takes a second at once when one of those is released', async () => {
  world = await sideWorld({ atOnce: 3 });
  const [first, ...rest] = othersHolding(2);
  const running = world.checks();

  await drive(world, running, { until: () => statesOfGate().length === 2 });

  assert.deepEqual(statesOfGate(), [[PYTEST, 'holding'], [NODE_TEST, 'waiting']]);
  const at = world.queued.clock.now();
  world.queued.queue.release(first, 'done');
  await drive(world, running, { until: () => statesOfGate().filter(([, state]) => state === 'holding').length === 2 });
  assert.equal(world.queued.clock.now(), at);
  assert.deepEqual(statesOfGate().slice(0, 2), [[PYTEST, 'holding'], [NODE_TEST, 'holding']]);

  const result = await drive(world, running);

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(result.remote.ran, HEAVY);
  assert.deepEqual(readState(world.queued.dir).map(({ key }) => key), rest);
  assertFair();
});

for (const { example, waiter } of [
  { example: '(b) behind a waiting ready of another session', waiter: { what: 'ready 7013 7206: pytest -q', agent: 'ready' } },
  { example: '(c) behind a waiting run cloud of an agent', waiter: { what: 'node --test kit/scripts/x.test.mjs', agent: 'core 275' } },
]) {
  test(`TC-cloud-checks-side-by-side-03 ${example} the gate in a full cloud adds one waiting place, let in after that one`, async () => {
    world = await sideWorld({ atOnce: 3 });
    const holding = othersHolding(3);
    const before = world.queued.queue.enqueue(cloudPlace(OTHER, waiter));
    const running = world.checks();

    await drive(world, running, { until: () => statesOfGate().length === 1 });
    assert.deepEqual(statesOfGate(), [[PYTEST, 'waiting']]);
    world.queued.queue.release(holding[0], 'done');
    await drive(world, running, { until: () => readState(world.queued.dir).find(({ key }) => key === before.key)?.state === 'holding' });
    assert.deepEqual(statesOfGate(), [[PYTEST, 'waiting']]);
    world.queued.queue.release(holding[1], 'done');
    await drive(world, running, { until: () => statesOfGate()[0]?.[1] === 'holding' });
    assert.deepEqual(statesOfGate(), [[PYTEST, 'holding'], [NODE_TEST, 'waiting']]);
    for (const key of [holding[2], before.key]) world.queued.queue.release(key, 'done');

    const result = await drive(world, running);

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(result.remote.ran, HEAVY);
    assertFair();
  });
}

test('TC-cloud-checks-side-by-side-03 (d) with no vcpuAtOnce the gate holds three places at once', async () => {
  world = await sideWorld({ atOnce: 3, vcpuAtOnce: null });

  const result = await drive(world, world.checks());

  assert.equal(result.ok, true, result.reason);
  const third = world.seen.find(({ op }, index) => op === 'ecs run-task' && world.seen.slice(0, index).filter((call) => call.op === 'ecs run-task').length === 2);
  assert.deepEqual(gatePlaces(third.places).map(({ what, state }) => [what.split(': ')[1], state]), HEAVY.map((name) => [name, 'holding']));
  assert.deepEqual(gatePlaces(third.places).map(({ capacity }) => capacity), [undefined, undefined, undefined]);
  assert.equal(heldVcpu(third.places), 24);
  assert.deepEqual(readState(world.queued.dir).filter(({ resource }) => resource === CLOUD), []);
  assert.equal(world.tasks.map(({ name }) => name).includes(E2E), true);
  assertFair();
});
