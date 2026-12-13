import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { callsOf, writeBoth } from '../../checks/remote/account/support.mjs';
import { CLOUD } from '../../resources/cloud/support.mjs';
import { cloudWorld } from '../cloud-places/support.mjs';
import { HOLDER } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { GATES } from '../run-on/support.mjs';
import { accountWorld } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const NO_FILE = "cloud-accounts.json: the file is missing in the folder of the machine's shared files.";

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

for (const { gate, call } of GATES) {
  for (const vcpuAtOnce of [24, undefined]) {
    test(`TC-cloud-names-outside-git-01 ${gate} makes the calls of the complete section from an entry with vcpuAtOnce ${vcpuAtOnce}`, async () => {
      world = await cloudWorld({ vcpuAtOnce });
      await call(world);
      const complete = callsOf(world.fake);
      await world.close();
      writeBoth(vcpuAtOnce ? { vcpuAtOnce } : {});
      world = await accountWorld();

      const result = await call(world);

      assert.equal(result.ok, true, result.reason);
      assert.deepEqual(result.remote.ran, [PYTEST, NODE_TEST]);
      assert.deepEqual(callsOf(world.fake), complete);
      assert.equal(world.atRun.length, 2);
      for (const { places: [place] } of world.atRun) assert.deepEqual([place.resource, place.vcpu, place.capacity, 'capacity' in place], [CLOUD, 4, vcpuAtOnce, vcpuAtOnce !== undefined]);
    });
  }

  test(`TC-cloud-names-outside-git-03 ${gate} in hybrid runs its checks here and says why when the file is missing`, async () => {
    world = await accountWorld({ runOn: 'hybrid' });

    const result = await call(world);

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(result.remote, { ran: [], fellBack: [{ check: PYTEST, reason: NO_FILE }] });
    assert.deepEqual(world.localRuns(), [PYTEST, NODE_TEST]);
    assert.deepEqual([world.fake.calls, world.cloudLines()], [[], []]);
  });

  test(`TC-cloud-names-outside-git-03 ${gate} in cloud ends with the reason when the file is missing`, async () => {
    world = await accountWorld({ runOn: 'cloud' });

    const result = await call(world);

    assert.equal(result.ok, false);
    assert.equal(result.reason, `The cloud gave no verdict on ${PYTEST}: ${NO_FILE} checks.runOn is "cloud", so nothing ran on this machine.`);
    assert.deepEqual(result.remote, { ran: [], fellBack: [], noVerdict: { check: PYTEST, reason: NO_FILE } });
    assert.deepEqual([world.localRuns(), world.fake.calls, world.allLines()], [[], [], []]);
    assert.equal(existsSync(world.recordFile()), false);
    const { baselineGreen, baselineRed, gates } = world.state();
    assert.deepEqual([baselineGreen, baselineRed, gates], [undefined, undefined, undefined]);
    assert.deepEqual(world.service.state.cards, []);
  });
}
