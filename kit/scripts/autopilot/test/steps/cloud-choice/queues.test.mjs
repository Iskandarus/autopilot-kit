import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { ENTRY, removeAccounts, writeAccounts } from '../../checks/remote/support.mjs';
import { HALF_WRITTEN, untilTrue } from '../../resources/support.mjs';
import { HOLDER } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { slowChecks } from '../run-on/short-support.mjs';
import { shortForm } from '../cloud-account/support.mjs';
import { driveFromRun } from '../cloud-places/support.mjs';
import { AWS, CLOUD, FLAGGED, PC, choiceWorld } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
  removeAccounts();
});

for (const { gate, call } of FLAGGED) {
  test(`TC-cloud-or-computer-01 ${gate} runs pytest -q here while the cloud is full and this computer is free, and node --test in the cloud once the place there has ended`, async () => {
    world = await choiceWorld({ vcpuAtOnce: 4 });
    const other = world.fill(60);
    let callsDuring = null;
    slowChecks(world.queued.clock, { [PYTEST]: [{ minutes: 1 }] }, { before: () => {
      callsDuring = world.fake.calls.length;
      world.queued.queue.release(other.key);
    } });

    const result = await call(world);

    assert.equal(result.ok, true, result.reason);
    assert.equal(callsDuring, 0);
    assert.deepEqual(result.remote.ran, [NODE_TEST]);
    assert.deepEqual(world.localRuns(), [PYTEST]);
    assert.deepEqual(result.remote.chosen, [
      { check: PYTEST, machine: PC, reason: `${AWS} is full (4 of 4 vCPU) and this computer is free` },
      { check: NODE_TEST, machine: AWS, reason: `${AWS} has a free place (0 of 4 vCPU) and this computer is free too` },
    ]);
    assert.deepEqual(world.queued.queue.list(), []);
  });

  test(`TC-cloud-or-computer-01 ${gate} sends pytest -q to the empty cloud while this computer is busy`, async () => {
    world = await choiceWorld({ vcpuAtOnce: 4, cheap: [NODE_TEST] });
    world.hold(60);

    const result = await call(world);

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(result.remote, { ran: [PYTEST], fellBack: [], chosen: [{ check: PYTEST, machine: AWS, reason: `${AWS} has a free place (0 of 4 vCPU) and this computer is busy` }] });
    assert.equal(world.cpuJoins(), 0);
  });
}

for (const [inCloud, here, machine] of [[12, 20, AWS], [12, 5, PC], [12, 12, AWS]]) {
  test(`TC-cloud-or-computer-02 with a place expected in ${inCloud} min in the cloud and in ${here} min here the check joins the queue of ${machine}`, async () => {
    world = await choiceWorld({ vcpuAtOnce: 4, cheap: [NODE_TEST] }, { oneClock: true });
    const others = [world.fill(inCloud), world.hold(here)];
    const toCloud = machine === AWS;

    const running = world.checks();
    assert.deepEqual(world.waiting(), [toCloud ? CLOUD : 'cpu']);
    assert.equal(world.fake.calls.length, 0);
    others.forEach(({ key }) => world.queued.queue.release(key));
    const result = await (toCloud ? driveFromRun(world, running) : running);

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(result.remote, {
      ran: toCloud ? [PYTEST] : [], fellBack: [],
      chosen: [{ check: PYTEST, machine, reason: `both are busy: a place is expected in ${inCloud} min in ${AWS} and in ${here} min on this computer` }],
    });
    assert.deepEqual(world.localRuns().filter((line) => line === PYTEST), toCloud ? [] : [PYTEST]);
  });
}

test('TC-cloud-or-computer-03 a check marked local in hybrid waits for the busy computer beside an empty cloud, with no aws call', async () => {
  world = await choiceWorld({ vcpuAtOnce: 4, local: [PYTEST], cheap: [NODE_TEST] });
  const other = world.hold(60);

  const running = world.checks();
  assert.deepEqual(world.waiting(), ['cpu']);
  world.queued.queue.release(other.key);
  const result = await running;

  assert.equal(result.ok, true, result.reason);
  assert.equal(world.fake.calls.length, 0);
  assert.deepEqual(world.cloudLines(), []);
  assert.deepEqual(result.remote, { ran: [], fellBack: [] });
});

test('TC-cloud-or-computer-03 a check in the mode cloud waits for the full cloud beside a free computer and joins no place here', async () => {
  world = await choiceWorld({ runOn: 'cloud', vcpuAtOnce: 4, cheap: [NODE_TEST] }, { oneClock: true });
  const other = world.fill(60);

  const running = world.checks();
  await untilTrue(() => world.waiting().length > 0, 'joining a queue');
  assert.deepEqual(world.waiting(), [CLOUD]);
  world.queued.queue.release(other.key);
  const result = await driveFromRun(world, running);

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(result.remote, { ran: [PYTEST], fellBack: [] });
  assert.equal(world.cpuJoins(), 0);
});

test('TC-cloud-or-computer-03 the mode local reads nothing of the cloud and its answer has no remote key', async () => {
  world = await choiceWorld({ runOn: 'local', vcpuAtOnce: 4 });

  const result = await world.checks();

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(world.localRuns(), [PYTEST, NODE_TEST]);
  assert.deepEqual([world.fake.calls.length, world.cloudLines()], [0, []]);
  assert.equal('remote' in result, false);
});

test('a place the parent of checks N holds counts as a free computer, and the check joins no place of its own', async () => {
  world = await choiceWorld({ vcpuAtOnce: 4 });
  world.fill(60);
  world.holdAsParent();
  const joined = world.cpuJoins();

  const result = await world.checks();

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(result.remote.chosen.map(({ machine, reason }) => [machine, reason]), Array(2).fill([PC, `${AWS} is full (4 of 4 vCPU) and this computer is free`]));
  assert.deepEqual(world.localRuns(), [PYTEST, NODE_TEST]);
  assert.equal(world.cpuJoins(), joined);
});

for (const { gate, call } of FLAGGED.slice(0, 2)) {
  test(`TC-cloud-or-computer-01 ${gate} whose parent gives its place back during the first check runs the next one in the place it joined and gives that back`, async () => {
    world = await choiceWorld({ vcpuAtOnce: 4 });
    world.fill(60);
    const parent = world.holdAsParent();
    const joined = world.cpuJoins();
    slowChecks(world.queued.clock, { [PYTEST]: [{ minutes: 1 }] }, { during: () => world.queued.queue.release(parent.key) });

    const result = await call(world);

    assert.equal(result.ok, true, result.reason);
    const own = world.lines().filter(({ holder, key }) => holder === HOLDER && key !== parent.key);
    assert.equal(world.cpuJoins(), joined + 1);
    assert.deepEqual(own.map(({ event, outcome }) => [event, outcome]), [['joined', undefined], ['admitted', undefined], ['ended', 'done']]);
    assert.deepEqual(world.finished().filter(({ kind }) => [PYTEST, NODE_TEST].includes(kind)).map(({ place }) => place), [parent.key, own[0].key]);
  });
}

test('a short run on the processor leaves this computer free for a check the full cloud cannot take', async () => {
  world = await choiceWorld({ vcpuAtOnce: 4, cheap: [NODE_TEST] });
  world.fill(60);
  world.queued.queue.enqueue({ resource: 'cpu', exclusive: false, short: true, holder: 'another', what: 'a few files', minutes: 3 });

  const result = await world.checks();

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(result.remote.chosen.map(({ machine, reason }) => [machine, reason]), [[PC, `${AWS} is full (4 of 4 vCPU) and this computer is free`]]);
});

test("the names of an account of the machine's file are hidden in the machine and the reason of a choice", async () => {
  writeAccounts({ main: { ...ENTRY, vcpuAtOnce: 4 } });
  world = await choiceWorld({ change: shortForm, cheap: [NODE_TEST] });
  world.hold(60);

  const result = await world.checks();

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(result.remote.chosen, [{ check: PYTEST, machine: 'aws/<account>/us-east-1', reason: 'aws/<account>/us-east-1 has a free place (0 of 4 vCPU) and this computer is busy' }]);
});

test('a place joined for a check whose run cannot start in the cloud is given back', async () => {
  world = await choiceWorld({ vcpuAtOnce: 4, cheap: [NODE_TEST], change: (raw) => { raw.remote.before = [['node', 'x'.repeat(9000)]]; } });

  const result = await world.checks();

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(result.remote.fellBack.map(({ check }) => check), [PYTEST]);
  assert.deepEqual([world.fake.calls.length, world.queued.queue.list()], [0, []]);
  assert.deepEqual(world.cloudLines().map(({ event, outcome }) => [event, outcome]), [['joined', undefined], ['admitted', undefined], ['ended', 'stopped']]);
});

test('a queue that cannot be read gives the check no place, with no flag and with --here', async () => {
  world = await choiceWorld({ vcpuAtOnce: 4, cheap: [NODE_TEST] });
  writeFileSync(join(world.queued.dir, 'resources-in-use.json'), HALF_WRITTEN);
  const [checks] = FLAGGED;

  const results = [await world.checks(), await checks.call(world, '--here', 'no cloud today')];

  for (const result of results) {
    assert.equal(result.ok, false);
    assert.match(result.reason, /^The queue gave checks no place for pytest -q: .* is not JSON/);
  }
  assert.deepEqual([world.fake.of('ecs run-task').length, world.localRuns()], [0, [NODE_TEST, NODE_TEST]]);
});
