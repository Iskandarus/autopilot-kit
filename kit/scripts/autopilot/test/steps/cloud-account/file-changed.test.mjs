import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, test } from 'node:test';
import { ENTRY, SHORT, remoteConfig, removeAccounts, writeAccounts } from '../../checks/remote/support.mjs';
import { writeBoth } from '../../checks/remote/account/support.mjs';
import { CONFIG_FILE } from '../../../config/load.mjs';
import { committedRepo } from '../../config/support.mjs';
import { mainFolder } from '../../support/sandbox.mjs';
import { OWN_FORM } from '../../../../form/rules/own-config.mjs';
import { COVERED_BY, M, arrange } from '../gate-baseline/support.mjs';
import { HOLDER } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { accountWorld, shortForm } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const FORM_CHECK = fileURLToPath(new URL('../../../../check-repo-form.mjs', import.meta.url));

const CHANGES = [
  { name: 'gets another bucket', change: () => writeAccounts({ main: { ...ENTRY, bucket: 'another-bucket' } }) },
  { name: 'is removed', change: removeAccounts },
  { name: 'is cut short', change: () => writeAccounts('{') },
];

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
  removeAccounts();
});

for (const { name, change } of CHANGES) {
  test(`TC-cloud-names-outside-git-06 ready reuses the green record of a cloud run after the file ${name}`, async () => {
    writeBoth();
    world = await accountWorld({ runOn: 'cloud', cheap: [NODE_TEST] });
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

  test(`TC-cloud-names-outside-git-06 baseline answers green with no run on a commit a gate covers after the file ${name}`, async () => {
    writeBoth();
    world = await arrange({ change: shortForm, remote: true });
    const gated = await world.ready();
    assert.deepEqual([gated.ok, gated.remote.fellBack], [true, []], gated.reason);
    const calls = world.fake.calls.length;
    world.merge();
    change();

    assert.deepEqual(await world.baseline(), { ok: true, result: 'skipped', sha: M, coveredBy: COVERED_BY });
    assert.deepEqual([world.ran(), world.fake.calls.length], [[], calls]);
  });
}

test('TC-cloud-names-outside-git-06 the form check of a project in the mode cloud passes with no file', () => {
  const raw = remoteConfig(SHORT);
  raw.checks.runOn = 'cloud';
  raw.form = OWN_FORM;
  const root = committedRepo(mainFolder().root, { [CONFIG_FILE]: `${JSON.stringify(raw, null, 2)}\n` });

  const { status, stdout, stderr } = spawnSync(process.execPath, [FORM_CHECK], { cwd: root, encoding: 'utf8', windowsHide: true });

  assert.equal(status, 0, stdout + stderr);
});
