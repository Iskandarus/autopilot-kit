import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { HOLDER } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { GATES, modeWorld } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

for (const { gate, call, place } of GATES) {
  test(`TC-run-on-modes-04 ${gate} in local with a remote section calls no cloud and takes a place for each heavy check`, async () => {
    world = await modeWorld({ runOn: 'local' });

    const result = await call(world);

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(world.fake.calls, []);
    assert.deepEqual(world.localRuns(), [PYTEST, NODE_TEST]);
    assert.deepEqual(world.joined(), [place(PYTEST), place(NODE_TEST)]);
    assert.deepEqual(world.lines().map(({ event }) => event), ['joined', 'admitted', 'ended', 'joined', 'admitted', 'ended']);
    assert.deepEqual(world.outcomes(), ['done', 'done']);
    assert.doesNotMatch(JSON.stringify(result), /"remote":/);
  });

  test(`TC-run-on-modes-04 ${gate} with a section and no runOn sends each heavy check to the cloud as before`, async () => {
    world = await modeWorld({});

    const result = await call(world);

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(result.remote, { ran: [PYTEST, NODE_TEST], fellBack: [] });
    assert.deepEqual([world.fake.of('s3 cp').length, world.fake.of('ecs run-task').length], [2, 2]);
    assert.deepEqual(world.localRuns(), []);
    assert.deepEqual(world.lines(), []);
    if (gate === 'checks N') assert.deepEqual(world.heavyRows(result), [PYTEST, NODE_TEST].map((name) => ({ name, exitCode: 0, remote: true })));
  });

  for (const runOn of ['cloud', 'hybrid']) {
    test(`TC-run-on-modes-05 ${gate} in ${runOn} with only cheap checks calls no cloud, takes no place and is ok`, async () => {
      world = await modeWorld({ runOn, cheap: [PYTEST, NODE_TEST] });

      const result = await call(world);

      assert.equal(result.ok, true, result.reason);
      assert.deepEqual(world.fake.calls, []);
      assert.deepEqual(world.lines(), []);
      assert.deepEqual(world.localRuns(), [PYTEST, NODE_TEST]);
      if (gate === 'baseline') assert.deepEqual(result.remote, { ran: [], fellBack: [] });
    });
  }
}

test('baseline with no remote section takes no place, with the mode named or not', async () => {
  for (const runOn of [undefined, 'local']) {
    world = await modeWorld({ runOn, remote: false });

    const result = await GATES[1].call(world);

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(world.localRuns(), [PYTEST, NODE_TEST]);
    assert.deepEqual(world.lines(), []);
    assert.equal('remote' in result, false);
    await world.close();
    world = null;
  }
});
