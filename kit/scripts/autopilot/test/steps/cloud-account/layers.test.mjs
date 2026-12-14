import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { ENTRY, removeAccounts, writeAccounts } from '../../checks/remote/support.mjs';
import { HOLDER } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { GATES } from '../run-on/support.mjs';
import { accountWorld } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const SIZED = { main: { ...ENTRY, cpu: 4096, memory: 8192 } };
const withoutSizes = (raw) => {
  raw.remote = { account: 'main', image: 'autopilot/example-sandbox:1' };
};
const withoutRemote = (raw) => {
  delete raw.remote;
};

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
  removeAccounts();
});

for (const { gate, call } of GATES) {
  test(`TC-cloud-settings-override-04 ${gate} runs both checks in the cloud with the sizes of the entry`, async () => {
    writeAccounts(SIZED);
    world = await accountWorld({ change: withoutSizes });

    const result = await call(world);

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(result.remote.ran, [PYTEST, NODE_TEST]);
    const registered = world.fake.registered.map(({ cpu, memory }) => [cpu, memory]);
    assert.deepEqual([...new Set(registered.map(String))], ['4096,8192']);
  });

  for (const [file, content] of [['the same file', SIZED], ['the file cut to {', '{']]) {
    test(`TC-cloud-settings-override-04 ${gate} with no remote section runs both checks here with ${file} on the machine`, async () => {
      writeAccounts(content);
      world = await accountWorld({ change: withoutRemote, remote: false });

      const result = await call(world);

      assert.equal(result.ok, true, result.reason);
      assert.ok(!('remote' in result));
      assert.deepEqual(world.localRuns(), [PYTEST, NODE_TEST]);
      assert.deepEqual(world.fake.calls, []);
    });
  }
}

const CHANGES = [
  { name: 'gets other sizes', change: () => writeAccounts({ main: { ...ENTRY, cpu: 8192, memory: 16384 } }) },
  { name: 'loses both sizes', change: () => writeAccounts({ main: ENTRY }) },
];

for (const { name, change } of CHANGES) {
  test(`TC-cloud-settings-override-06 ready reuses the green record of a cloud run after the entry ${name}`, async () => {
    writeAccounts(SIZED);
    world = await accountWorld({ runOn: 'cloud', cheap: [NODE_TEST], change: withoutSizes });
    const checked = await world.checks();
    assert.deepEqual(world.heavyRows(checked).find((row) => row.name === PYTEST), { name: PYTEST, exitCode: 0, remote: true });
    const [calls, lines] = [world.fake.calls.length, world.allLines().length];
    change();

    const result = await world.ready();

    assert.equal(result.ok, true, result.reason);
    assert.ok(result.reused.some((check) => check.name === PYTEST));
    assert.deepEqual([world.fake.calls.length, world.allLines().length], [calls, lines]);
    assert.ok(!(JSON.stringify(result) + world.logs()).includes('cloud-accounts.json'));
  });
}
