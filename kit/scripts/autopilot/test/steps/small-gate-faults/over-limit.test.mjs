import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { HOLDER } from '../ready/support.mjs';
import { PYTEST } from '../remote-gates/support.mjs';
import { slowChecks } from '../run-on/short-support.mjs';
import { modeWorld } from '../run-on/support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

for (const { minutes, expected } of [{ minutes: 17, expected: [{ check: PYTEST, minutes: 17 }] }, { minutes: 3, expected: undefined }]) {
  test(`TC-small-gate-faults-03 ready in hybrid from a worktree with a change names a check marked local that passed in ${minutes} min as ${JSON.stringify(expected ?? 'not past the limit')}`, async () => {
    world = await modeWorld({ runOn: 'hybrid', local: [PYTEST] });
    world.github.dirty = ' M api/x.py\0';
    slowChecks(world.queued.clock, { [PYTEST]: [{ minutes }] });

    const result = await world.ready();

    assert.equal(result.ok, true, result.reason);
    assert.ok(result.remote.skipped);
    assert.deepEqual(result.overLocalLimit, expected);
  });
}
