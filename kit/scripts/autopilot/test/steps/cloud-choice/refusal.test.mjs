import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { failed, started } from '../../checks/remote/support.mjs';
import { readState } from '../../resources/support.mjs';
import { driveFromRun } from '../cloud-places/support.mjs';
import { HOLDER, MINUTE } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { AWS, PC, VCPU_LIMIT, choiceWorld, ranBefore, refusedWith } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const REFUSED_ONCE = { 'ecs run-task': [refusedWith(VCPU_LIMIT), started()] };

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const runTasks = () => world.fake.of('ecs run-task').length;
const inCloud = () => world.finished().filter(({ machine }) => machine === AWS);

/** The world after a gate whose `run-task` was refused for want of vCPU at the time 0 of its clock. */
async function refusedWorld(mode) {
  world = await choiceWorld({ cheap: [NODE_TEST], ...mode }, { oneClock: true, script: REFUSED_ONCE });
  const result = await world.checks();
  assert.equal(runTasks(), 1);
  return result;
}

for (const vcpuAtOnce of [4, undefined]) {
  const capacity = vcpuAtOnce ? `capacity ${vcpuAtOnce}` : 'no capacity set';

  test(`TC-cloud-or-computer-04 with ${capacity} a refusal for want of vCPU stands in the finished line and not in the queue file, and keeps a second session here 3 min later`, async () => {
    const first = await refusedWorld({ vcpuAtOnce });
    assert.equal(first.ok, true, first.reason);
    assert.deepEqual(first.remote.fellBack, [{ check: PYTEST, reason: VCPU_LIMIT }]);
    assert.deepEqual(inCloud().map(({ result, noRoom }) => [result, noRoom]), [['noVerdict', VCPU_LIMIT]]);
    assert.deepEqual(readState(world.queued.dir), []);
    const calls = world.fake.calls.length;

    world.queued.clock.advance(3 * MINUTE);
    const second = await world.checks();

    assert.equal(second.ok, true, second.reason);
    assert.equal(world.fake.calls.length, calls);
    assert.deepEqual(second.remote.chosen.map(({ check, machine }) => [check, machine]), [[PYTEST, PC]]);
    assert.ok(second.remote.chosen[0].reason.includes(VCPU_LIMIT), second.remote.chosen[0].reason);
  });

  test(`TC-cloud-or-computer-04 with ${capacity} the check goes to the cloud 10 min and 1 s after the refusal, and not at 10 min`, async () => {
    await refusedWorld({ vcpuAtOnce });
    world.queued.clock.advance(10 * MINUTE);
    await world.checks();
    assert.equal(runTasks(), 1);

    world.queued.clock.advance(1000);
    const result = await driveFromRun(world, world.checks());

    assert.equal(result.ok, true, result.reason);
    assert.equal(runTasks(), 2);
    assert.deepEqual(result.remote.ran, [PYTEST]);
  });

  test(`TC-cloud-or-computer-04 with ${capacity} the check goes to the cloud 5 min after the refusal when a run there has ended since`, async () => {
    await refusedWorld({ vcpuAtOnce });
    world.queued.clock.advance(4 * MINUTE);
    ranBefore(world, 'suite of another project', 3, { machine: AWS, count: 1, containerMs: 2 * MINUTE });
    world.queued.clock.advance(MINUTE);

    const result = await driveFromRun(world, world.checks());

    assert.equal(result.ok, true, result.reason);
    assert.equal(runTasks(), 2);
    assert.deepEqual(result.remote.ran, [PYTEST]);
  });
}

test('TC-cloud-or-computer-04 in the mode cloud with no capacity set the second session calls run-task at once', async () => {
  const first = await refusedWorld({ runOn: 'cloud' });
  assert.equal(first.ok, false);

  const second = await driveFromRun(world, world.checks());

  assert.equal(second.ok, true, second.reason);
  assert.equal(runTasks(), 2);
});

test('TC-cloud-or-computer-04 a refusal that is no want of room leaves no noRoom, and the next session goes to the cloud', async () => {
  const text = 'The config profile (autopilot) could not be found';
  world = await choiceWorld({ cheap: [NODE_TEST] }, { script: { 'ecs run-task': [failed(254, text), started()] } });

  const first = await world.checks();
  assert.deepEqual(first.remote.fellBack, [{ check: PYTEST, reason: text }]);
  assert.deepEqual(inCloud().map((line) => [line.result, 'noRoom' in line]), [['noVerdict', false]]);

  const second = await world.checks();
  assert.deepEqual(second.remote, { ran: [PYTEST], fellBack: [] });
});
