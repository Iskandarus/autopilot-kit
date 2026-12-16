import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { replaceRunner } from '../../../shell.mjs';
import { json } from '../../checks/remote/support.mjs';
import { HOLDER, MINUTE } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { slowChecks } from '../run-on/short-support.mjs';
import { GATES, modeWorld } from '../run-on/support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const QUOTA = { 'ecs run-task': [json({ tasks: [], failures: [{ reason: 'x' }] })] };

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

/** Makes `pytest -q` take 17 min of the world's clock and answers the limits its runs were given. */
const slowPytest = () => slowChecks(world.queued.clock, { [PYTEST]: [{ minutes: 17 }] });

/** Makes `pytest -q` pass in 17 min in a gate that runs its checks in step with it, as baseline does with no remote section; answers the limits its runs were given. */
function slowPytestInStep() {
  const calls = [];
  const inner = replaceRunner((command, args, options = {}) => {
    const line = [command, ...args].join(' ');
    if (line !== PYTEST) return inner(command, args, options);
    calls.push({ line, timeoutMs: options.timeoutMs });
    return { ok: true, status: 0, timedOut: false, stdout: '', stderr: '', durationMs: 17 * MINUTE };
  });
  return calls;
}

for (const { gate, call } of GATES) {
  test(`TC-five-minutes-here-06 ${gate} in hybrid lets pytest -q marked local pass in 17 min unstopped and names it in overLocalLimit`, async () => {
    world = await modeWorld({ runOn: 'hybrid', local: [PYTEST] });
    const calls = slowPytest();

    const result = await call(world);

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(result.overLocalLimit, [{ check: 'pytest -q', minutes: 17 }]);
    assert.deepEqual(result.remote, { ran: [NODE_TEST], fellBack: [] });
    assert.deepEqual(calls.map(({ line }) => line), [PYTEST]);
    assert.ok(calls[0].timeoutMs > 17 * MINUTE, String(calls[0].timeoutMs));
  });

  test(`TC-five-minutes-here-06 ${gate} in hybrid runs an unmarked check that fell back for its 17 min unstopped and names no check past the limit`, async () => {
    world = await modeWorld({ runOn: 'hybrid' }, { script: QUOTA });
    const calls = slowPytest();

    const result = await call(world);

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(result.remote.fellBack.map(({ check }) => check), [PYTEST]);
    assert.ok(calls[0].timeoutMs > 17 * MINUTE, String(calls[0].timeoutMs));
    assert.equal('overLocalLimit' in result, false);
  });

  test(`${gate} in hybrid names node --test marked local that passed in 17 min after pytest -q fell back, and not the unmarked pytest -q`, async () => {
    world = await modeWorld({ runOn: 'hybrid', local: [NODE_TEST] }, { script: QUOTA });
    slowChecks(world.queued.clock, { [PYTEST]: [{ minutes: 17 }], [NODE_TEST]: [{ minutes: 17 }] });

    const result = await call(world);

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(result.remote.fellBack.map(({ check }) => check), [PYTEST]);
    assert.deepEqual(result.overLocalLimit, [{ check: NODE_TEST, minutes: 17 }]);
  });

  if (gate === 'baseline') continue;

  test(`TC-five-minutes-here-06 ${gate} with no remote section runs pytest -q for its 17 min unstopped and names no check past the limit`, async () => {
    world = await modeWorld({ remote: false, local: [PYTEST] });
    const calls = slowPytest();

    const result = await call(world);

    assert.equal(result.ok, true, result.reason);
    assert.ok(calls[0].timeoutMs > 17 * MINUTE, String(calls[0].timeoutMs));
    assert.equal('overLocalLimit' in result, false);
  });
}

test('TC-five-minutes-here-07 baseline with no remote section, whose runner in step reports pytest -q marked local passed in 17 min, records the commit green and names no check past the limit', async () => {
  world = await modeWorld({ remote: false, local: [PYTEST] });
  const calls = slowPytestInStep();

  const result = await GATES.find(({ gate }) => gate === 'baseline').call(world);

  assert.deepEqual([result.ok, result.result], [true, 'pass'], result.reason);
  assert.equal(world.state().baselineGreen, result.sha);
  assert.deepEqual(calls.map(({ line }) => line), [PYTEST]);
  assert.equal('overLocalLimit' in result, false);
});
