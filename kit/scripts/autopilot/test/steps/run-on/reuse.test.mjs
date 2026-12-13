import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { HOLDER } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { GATES, modeConfig, modeWorld } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const { place: placeOfReady } = GATES.find(({ gate }) => gate === 'ready');

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

/** A world where `checks N` has run `pytest -q` here and `node --test` in the cloud, both green; answers what the cloud and the queue had seen by then. */
async function splitRecord() {
  world = await modeWorld({ runOn: 'hybrid', local: [PYTEST] });
  const checked = await world.checks();
  assert.deepEqual(world.heavyRows(checked), [{ name: PYTEST, exitCode: 0 }, { name: NODE_TEST, exitCode: 0, remote: true }]);
  world.forget();
  return { calls: world.fake.calls.length, places: world.joined().length };
}

test('TC-run-on-modes-06 ready skips both checks of a green record, the one run here and the one run in the cloud', async () => {
  const { calls, places } = await splitRecord();

  const result = await world.ready();

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(result.reused.map(({ name }) => name).slice(-2), [PYTEST, NODE_TEST]);
  assert.equal(world.fake.calls.length, calls);
  assert.deepEqual(world.joined().slice(places), []);
  assert.deepEqual(world.localRuns(), []);
});

test('TC-run-on-modes-06 once the other check is marked local too, the record is not reused and both run here in places of their own', async () => {
  const { calls, places } = await splitRecord();
  useConfig(modeConfig({ runOn: 'hybrid', local: [PYTEST, NODE_TEST] }));

  const result = await world.ready();

  assert.equal(result.ok, true, result.reason);
  assert.equal('reused' in result, false);
  assert.equal(world.fake.calls.length, calls);
  assert.deepEqual(world.localRuns(), [PYTEST, NODE_TEST]);
  assert.deepEqual(world.joined().slice(places), [placeOfReady(PYTEST), placeOfReady(NODE_TEST)]);
});
