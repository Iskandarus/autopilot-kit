import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { MINUTE as MINUTES } from '../../resources/support.mjs';
import { HOLDER } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { slowChecks } from '../run-on/short-support.mjs';
import { AWS, FLAGGED, PC, VCPU_LIMIT, choiceWorld, refusedWith } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const LATE = 'the cloud logs are late today';
const REFUSED = 'CannotPullContainerError: the image could not be pulled';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const runTasks = () => world.fake.of('ecs run-task').length;

for (const { gate, call } of FLAGGED) {
  test(`TC-cloud-or-computer-06 ${gate} --here runs both heavy checks here beside a free cloud and writes the reason into the answer and their lines`, async () => {
    world = await choiceWorld();
    const calls = slowChecks(world.queued.clock, { [PYTEST]: [{ minutes: 7 }] });

    const result = await call(world, '--here', LATE);

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(result.remote, { ran: [], fellBack: [], chosen: [PYTEST, NODE_TEST].map((check) => ({ check, machine: PC, reason: LATE })) });
    assert.deepEqual(world.finished().filter(({ kind }) => [PYTEST, NODE_TEST].includes(kind)).map(({ kind, result: end, why }) => [kind, end, why]), [[PYTEST, 'passed', LATE], [NODE_TEST, 'passed', LATE]]);
    assert.ok(calls[0].timeoutMs > 7 * MINUTES, String(calls[0].timeoutMs));
    assert.equal(world.fake.calls.length, 0);
  });

  test(`TC-cloud-or-computer-06 ${gate} refuses both flags at once and a flag with no reason, and runs nothing`, async () => {
    world = await choiceWorld();
    const before = world.github.commands.length;
    for (const flags of [['--here', 'one', '--cloud', 'two'], ['--cloud', 'one', '--here', 'two'], ['--here', ''], ['--cloud', '  '], ['--here', '--solo']]) {
      const result = await call(world, ...flags);
      assert.equal(result.ok, false, flags.join(' '));
      assert.match(result.reason, /--here|--cloud/);
    }
    assert.deepEqual(world.github.commands.slice(before), []);
    assert.deepEqual([world.fake.calls.length, world.finished(), world.allLines()], [0, [], []]);
  });
}

for (const flag of ['--here', '--cloud']) {
  test(`TC-cloud-or-computer-06 checks N with ${flag} as its last word refuses the step and runs nothing`, async () => {
    world = await choiceWorld();

    const result = await FLAGGED[0].call(world, flag);

    assert.deepEqual([result.ok, result.reason], [false, `${flag} needs the reason the checks go there: ${flag} "<why>".`]);
    assert.deepEqual([world.fake.calls.length, world.finished()], [0, []]);
  });
}

test('TC-cloud-or-computer-06 --cloud 3 min after a refusal calls run-task and writes the reason into the line of the run', async () => {
  world = await choiceWorld({ cheap: [NODE_TEST] }, { script: { 'ecs run-task': [refusedWith(VCPU_LIMIT)] } });
  await world.checks();
  world.queued.clock.advance(3 * MINUTES);
  assert.equal(runTasks(), 1);

  const result = await FLAGGED[0].call(world, '--cloud', 'try again');

  assert.equal(runTasks(), 2);
  assert.deepEqual(result.remote.chosen, [{ check: PYTEST, machine: AWS, reason: 'try again' }]);
  assert.deepEqual(world.finished().filter(({ machine }) => machine === AWS).map(({ why }) => why), [undefined, 'try again']);
});

/** A world whose full cloud sends `pytest -q` of 17 min here, where it starts, the cloud then being free and answering its run-task as `script` says. */
async function outlivesWorld(script) {
  world = await choiceWorld({ vcpuAtOnce: 4 }, { script });
  const other = world.fill(60);
  return slowChecks(world.queued.clock, { [PYTEST]: [{ minutes: 17 }] }, { before: (count) => {
    if (count === 1) world.queued.queue.release(other.key);
  } });
}

for (const { gate, call } of FLAGGED) {
  test(`TC-cloud-or-computer-06 a check ${gate} chose to run here is ended at 5 min, goes to the cloud and with no verdict there runs here to its end, with one run-task in all`, async () => {
    const calls = await outlivesWorld({ 'ecs run-task': [refusedWith(REFUSED)] });

    const result = await call(world);

    assert.equal(result.ok, true, result.reason);
    assert.equal(runTasks(), 1);
    assert.deepEqual(calls.map(({ timeoutMs }) => timeoutMs > 17 * MINUTES || timeoutMs), [5 * MINUTES, true]);
    assert.deepEqual(result.remote.fellBack, [{ check: PYTEST, reason: REFUSED }]);
    const ran = (there) => world.finished().filter(({ kind, machine }) => kind === PYTEST && (machine === AWS) === there).map(({ result: end, limitMs }) => [end, limitMs === 5 * MINUTES]);
    assert.deepEqual([ran(false), ran(true)], [[['overLimit', true], ['passed', false]], [['noVerdict', false]]]);
    assert.deepEqual(world.lines().filter(({ event, holder }) => event === 'ended' && holder === HOLDER).map(({ outcome }) => outcome), gate === 'baseline' ? ['stopped', 'done'] : ['stopped', 'done', 'done']);
    assert.deepEqual(world.queued.queue.list(), []);
  });
}

test('a check ended at 5 min here that passes in the cloud counts as a cloud run', async () => {
  const calls = await outlivesWorld();

  const result = await world.checks();

  assert.equal(result.ok, true, result.reason);
  assert.equal(calls.length, 1);
  assert.deepEqual(result.remote.ran, [PYTEST, NODE_TEST]);
  assert.deepEqual(world.heavyRows(result), [PYTEST, NODE_TEST].map((name) => ({ name, exitCode: 0, remote: true })));
});

test('a check a refusal sent here 4 min before it ends is ended no sooner than the refusal', async () => {
  world = await choiceWorld({ cheap: [NODE_TEST] }, { script: { 'ecs run-task': [refusedWith(VCPU_LIMIT)] }, oneClock: true });
  await world.checks();
  world.queued.clock.advance(MINUTES);
  const calls = slowChecks(world.queued.clock, { [PYTEST]: [{ minutes: 8 }] });

  const result = await world.checks();

  assert.equal(result.ok, true, result.reason);
  assert.equal(runTasks(), 1);
  assert.deepEqual(calls.map(({ timeoutMs }) => timeoutMs), [9 * MINUTES]);
});
