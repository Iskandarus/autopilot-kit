import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { json } from '../../checks/remote/support.mjs';
import { HOLDER } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { GATES, modeWorld } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const QUOTA = { 'ecs run-task': [json({ tasks: [], failures: [{ reason: 'x' }] })] };

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

for (const { gate, call, place } of GATES) {
  test(`TC-run-on-modes-02 ${gate} in hybrid runs a check marked local here in a place that ends before the next one goes to the cloud`, async () => {
    world = await modeWorld({ runOn: 'hybrid', local: [PYTEST] });

    const result = await call(world);

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(result.remote, { ran: [NODE_TEST], fellBack: [] });
    assert.deepEqual(world.localRuns(), [PYTEST]);
    assert.deepEqual([world.fake.of('s3 cp').length, world.fake.of('ecs run-task').length], [1, 1]);
    const ended = [['joined', place(PYTEST)], ['admitted', place(PYTEST)], ['ended', 'done']];
    assert.deepEqual(world.atCloud[0].lines.map(([event, what]) => [event, what]), ended);
    assert.deepEqual(world.atCloud.flatMap(({ places }) => places), []);
    assert.deepEqual(world.joined(), [place(PYTEST)]);
    if (gate === 'checks N') assert.deepEqual(world.heavyRows(result), [{ name: PYTEST, exitCode: 0 }, { name: NODE_TEST, exitCode: 0, remote: true }]);
  });

  test(`${gate} in hybrid runs a check marked local after a fallback here too, and tries the cloud once`, async () => {
    world = await modeWorld({ runOn: 'hybrid', local: [NODE_TEST] }, { script: QUOTA });

    const result = await call(world);

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(result.remote, { ran: [], fellBack: [{ check: PYTEST, reason: 'x' }] });
    assert.deepEqual(world.localRuns(), [PYTEST, NODE_TEST]);
    assert.equal(world.fake.of('ecs run-task').length, 1);
    assert.deepEqual(world.joined(), gate === 'baseline' ? [place('the checks the remote run gave no verdict on')] : [place(PYTEST), place(NODE_TEST)]);
    assert.equal(world.outcomes().every((outcome) => outcome === 'done'), true);
  });
}

test('a check marked local that fails ends baseline with its place given back as failed and no cloud call', async () => {
  world = await modeWorld({ runOn: 'hybrid', local: [PYTEST] });
  world.github.failing.add(PYTEST);

  const result = await GATES[1].call(world);

  assert.deepEqual([result.ok, result.result, result.failures], [false, 'fail', [PYTEST]]);
  assert.deepEqual(world.outcomes(), ['failed']);
  assert.deepEqual(world.fake.calls, []);
});

for (const { gate, call } of GATES.filter((each) => each.gate !== 'ready')) {
  test(`${gate} in hybrid takes no place for a check marked local when its parent process holds one`, async () => {
    world = await modeWorld({ runOn: 'hybrid', local: [PYTEST] });
    world.holdAsParent();
    const before = world.lines().length;

    const result = await call(world);

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(result.remote, { ran: [NODE_TEST], fellBack: [] });
    assert.deepEqual(world.lines().slice(before), []);
  });
}
