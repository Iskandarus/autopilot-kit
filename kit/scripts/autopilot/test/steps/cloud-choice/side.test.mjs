import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { replaceRunner } from '../../../shell.mjs';
import { HOLDER, MINUTE, historyLines } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { logsText } from '../run-on/short-support.mjs';
import { E2E, drive, sideWorld } from '../side-by-side/support.mjs';
import { AWS, PC, onPc, ranBefore } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const pcWorld = async (mode, options) => onPc(await sideWorld({ runOn: 'hybrid', atOnce: 2, vcpuAtOnce: 8, ...mode }, options));

/** Makes the checks of `minutes` take their time of the world's clock here, each to the limit it was given or the abort of its `signal` or of the limit `over`; answers each with the minutes it ran. */
function limitedHere(minutes) {
  const calls = [];
  const inner = replaceRunner((command, args, options = {}) => {
    const line = [command, ...args].join(' ');
    if (minutes[line] === undefined) return inner(command, args, options);
    const { clock } = world.queued;
    const startedAt = clock.now();
    const own = minutes[line] * MINUTE;
    const ended = () => {
      const durationMs = clock.now() - startedAt;
      calls.push([line, durationMs / MINUTE]);
      return durationMs;
    };
    const cut = (timedOut) => ({ ok: false, status: null, timedOut, stdout: '', stderr: '', durationMs: ended() });
    const ending = AbortSignal.any([options.signal, options.over].filter(Boolean));
    return world.sleep(Math.min(own, options.timeoutMs), ending)
      .then(async () => (own > options.timeoutMs ? cut(true) : { ...(await inner(command, args, options)), durationMs: ended() }), () => cut(!options.signal?.aborted));
  });
  return calls;
}

const chosenMachines = ({ remote }) => remote.chosen.map(({ check, machine }) => [check, machine]);

/** The most places on the processor the gate held or waited for at once. */
function mostHere() {
  const own = new Set();
  let most = 0;
  for (const { event, key, holder } of historyLines(world.queued.dir)) {
    if (holder !== HOLDER) continue;
    if (event === 'joined') own.add(key);
    if (event === 'ended') own.delete(key);
    most = Math.max(most, own.size);
  }
  return most;
}

test('with cloudAtOnce 2 a gate fills the one place of the cloud, runs the next check here and chooses for the third once one of them ended', async () => {
  world = await pcWorld({}, { cloud: { minutes: { [PYTEST]: 15, [NODE_TEST]: 12, [E2E]: 9 } }, here: { [NODE_TEST]: 2, [E2E]: 3 } });

  const result = await drive(world, world.checks());

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(chosenMachines(result).slice(0, 2), [[PYTEST, AWS], [NODE_TEST, PC]]);
  assert.equal(result.remote.chosen.length, 3);
  assert.equal(result.remote.chosen[2].check, E2E);
  assert.equal(mostHere(), 1);
  assert.deepEqual([...world.hereLines, ...world.tasks.map(({ name }) => name)].sort(), [PYTEST, NODE_TEST, E2E].sort());
});

test('with cloudAtOnce 2 a check that is sooner here waits for the one the gate runs here and joins no queue until then', async () => {
  world = await pcWorld({ vcpuAtOnce: 8 }, { here: { [PYTEST]: 2, [NODE_TEST]: 2, [E2E]: 2 } });
  world.fill(600, { vcpu: 8, capacity: 8 });

  const result = await drive(world, world.checks());

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(world.hereLines, [PYTEST, NODE_TEST, E2E]);
  assert.deepEqual(chosenMachines(result), [PYTEST, NODE_TEST, E2E].map((check) => [check, PC]));
  assert.equal(mostHere(), 1);
  assert.equal(world.fake.calls.length, 0);
});

test('with cloudAtOnce 2 a check chosen to run here that outlives 5 min goes to the cloud beside the next one here', async () => {
  world = await pcWorld({ extra: [] }, { cloud: { minutes: { [PYTEST]: 15 } } });
  ranBefore(world, PYTEST, 1);
  ranBefore(world, PYTEST, 15, { machine: AWS });
  ranBefore(world, NODE_TEST, 1);
  ranBefore(world, NODE_TEST, 15, { machine: AWS });
  const calls = limitedHere({ [PYTEST]: 17, [NODE_TEST]: 2 });

  const result = await drive(world, world.checks());

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(calls, [[PYTEST, 5], [NODE_TEST, 2]]);
  assert.deepEqual(result.remote.ran, [PYTEST]);
  assert.deepEqual(world.tasks.map(({ name }) => name), [PYTEST]);
  assert.equal(mostHere(), 1);
});

test('TC-cloud-or-computer-06 with cloudAtOnce 2 a check chosen to run here that reaches 5 min after the cloud gave no verdict on the other one runs on to its end, once', async () => {
  world = await pcWorld({ extra: [] }, { cloud: { noVerdict: { [PYTEST]: 1 } } });
  const calls = limitedHere({ [PYTEST]: 2, [NODE_TEST]: 7 });

  const result = await drive(world, world.checks());

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(chosenMachines(result), [[PYTEST, AWS], [NODE_TEST, PC]]);
  assert.deepEqual(calls, [[NODE_TEST, 7], [PYTEST, 2]]);
  assert.deepEqual(world.tasks.map(({ name }) => name), [PYTEST]);
  assert.ok(logsText(world.github).includes(`(${NODE_TEST} reached the limit of a run on this computer of 5 min; it runs on here to its own end, as the cloud gave no verdict on ${PYTEST})`));
  assert.equal(logsText(world.github).includes('it goes to the cloud'), false);
});
