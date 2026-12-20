import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { MINUTE, readState } from '../../resources/support.mjs';
import { HOLDER } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { logsText, slowChecks } from '../run-on/short-support.mjs';
import { AWS, FLAGGED, VCPU_LIMIT, choiceWorld, refusedElsewhere } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const runTasks = () => world.fake.of('ecs run-task').length;
const endsOf = (name) => world.finished().filter(({ kind }) => kind === name).map(({ result }) => result);

/** In how many minutes the place the gate holds on the processor is expected to end. */
const claimed = () => readState(world.queued.dir)
  .filter(({ resource, holder, state }) => resource === 'cpu' && holder === HOLDER && state === 'holding')
  .map(({ until }) => (Date.parse(until) - world.queued.clock.now()) / MINUTE);

/** A world whose full cloud sends `pytest -q` of `minutes` here, `during` running after each of them; after the second the cloud is free of the other session, which it `refuses` a run. */
async function hereWorld(minutes, { refuses = false, during = () => {} } = {}) {
  world = await choiceWorld({ vcpuAtOnce: 4, cheap: [NODE_TEST] });
  const other = world.fill(60);
  return slowChecks(world.queued.clock, { [PYTEST]: [{ minutes }] }, { during: (_, minute) => {
    during();
    if (minute !== 2) return;
    world.queued.queue.release(other.key);
    if (refuses) refusedElsewhere(world);
  } });
}

for (const { gate, call } of FLAGGED) {
  test(`TC-cloud-or-computer-06 a check ${gate} chose to run here that reaches 5 min while the cloud refuses for want of room runs on to its end, once`, async () => {
    const calls = await hereWorld(7, { refuses: true });

    const result = await call(world);

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(calls.map(({ ranMs }) => ranMs), [7 * MINUTE]);
    assert.deepEqual([runTasks(), endsOf(PYTEST)], [0, ['passed']]);
    const log = logsText(world.github);
    assert.ok(log.includes(`(${PYTEST} reached the limit of a run on this computer of 5 min; it runs on here to its own end, as ${AWS} had no room for a run less than 10 min ago: ${VCPU_LIMIT})`));
    assert.equal(log.includes('it goes to the cloud'), false);
    assert.deepEqual(world.lines().filter(({ event, holder }) => event === 'ended' && holder === HOLDER).map(({ outcome }) => outcome), ['done']);
  });

  test(`TC-cloud-or-computer-06 a check ${gate} chose to run here claims the 5 min of the limit, and the minutes of the check once it runs on past it`, async () => {
    const claims = [];
    await hereWorld(8, { refuses: true, during: () => claims.push(...claimed()) });

    const result = await call(world);

    assert.equal(result.ok, true, result.reason);
    assert.ok(Math.max(...claims.slice(0, 4)) <= 5, String(claims));
    assert.equal(claims.length, 8);
    assert.ok(Math.min(...claims.slice(4)) > 5, String(claims));
  });
}

test('TC-cloud-or-computer-06 a check sent here with --here claims the minutes of the check from its start', async () => {
  const claims = [];
  await hereWorld(2, { during: () => claims.push(...claimed()) });

  const result = await FLAGGED[0].call(world, '--here', 'the cloud logs are late today');

  assert.equal(result.ok, true, result.reason);
  assert.equal(claims.length, 2);
  assert.ok(Math.min(...claims) > 5, String(claims));
});

for (const [age, ranMinutes, tasks] of [[4, 8, 0], [8, 5, 1]]) {
  test(`TC-cloud-or-computer-06 a check a refusal of ${age} min ago sent here ${tasks === 0 ? 'runs on to its end, as the refusal stands' : 'goes to the cloud, as the refusal stands no more'} at 5 min`, async () => {
    world = await choiceWorld({ cheap: [NODE_TEST] });
    refusedElsewhere(world);
    world.queued.clock.advance(age * MINUTE);
    const calls = slowChecks(world.queued.clock, { [PYTEST]: [{ minutes: 8 }] });

    const result = await world.checks();

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual([calls.map(({ ranMs }) => ranMs), runTasks()], [[ranMinutes * MINUTE], tasks]);
  });
}
