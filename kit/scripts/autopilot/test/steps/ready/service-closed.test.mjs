import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { arrange as arrangeGateBaseline } from '../gate-baseline/support.mjs';
import { config } from '../../../config/active.mjs';
import { openServices } from '../../support/fake-service.mjs';
import { arrange as arrangeReady } from './support.mjs';

const BOOM = /setup boom/;
const READY_KEYS = 'service,context,worktree,github,journal,checks,ready,ran,forget,events,recordFile,begin';
const GATE_BASELINE_KEYS = 'service,context,github,fake,ran,begin,worktree,ready,solo,checks,baseline,state,setState,merge,start,close';

afterEach(async () => {
  for (const service of openServices()) await service.close();
});

test('TC-ready-setup-throws-01 a ready setup that throws leaves no service listening', async () => {
  await assert.rejects(arrangeReady({ get pulls() { throw new Error('setup boom'); } }), BOOM);
  assert.deepEqual(openServices(), []);
});

test('TC-ready-setup-throws-01 a gate-baseline setup that throws leaves no service listening', async () => {
  const before = config();
  await assert.rejects(arrangeGateBaseline({ remote: true, get script() { throw new Error('setup boom'); } }), BOOM);
  assert.deepEqual(openServices(), []);
  assert.equal(config(), before);
});

test('TC-ready-setup-throws-02 a ready arrange holds its service until it is closed and answers the same keys', async () => {
  const world = await arrangeReady();
  assert.deepEqual(openServices(), [world.service]);
  assert.equal(Object.keys(world).join(','), READY_KEYS);
  await world.service.close();
  assert.deepEqual(openServices(), []);
});

test('TC-ready-setup-throws-02 a gate-baseline arrange holds its service until it is closed and answers the same keys', async () => {
  const world = await arrangeGateBaseline();
  assert.deepEqual(openServices(), [world.service]);
  assert.equal(Object.keys(world).join(','), GATE_BASELINE_KEYS);
  await world.service.close();
  assert.deepEqual(openServices(), []);
});
