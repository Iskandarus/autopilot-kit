import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../../config/active.mjs';
import { validConfig } from '../../../config/load.mjs';
import { remoteConfig } from '../../checks/remote/support.mjs';
import { SIX, SIX_COMMANDS, arrange } from './support.mjs';

const rawChecks = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', '..', '..', '..', '..', 'autopilot.config.json'), 'utf8')).checks;
const ROOT_CHECKS = validConfig({ ...remoteConfig(), checks: rawChecks }).checks;
const lineOf = ({ run }) => run.join(' ');

let world;

afterEach(() => world?.service.close());

const underConfig = async (change, act) => {
  const original = config();
  const changed = structuredClone(original);
  change(changed);
  useConfig(changed);
  try {
    return await act();
  } finally {
    useConfig(original);
  }
};

test('TC-kit-checks-in-cloud-04 a record written before the switch is not reused under the checks of the root configuration, which run again', async () => {
  world = await arrange();
  await world.checks();
  world.forget();

  const result = await underConfig(({ checks }) => { checks.always = structuredClone(ROOT_CHECKS.always); }, () => world.ready());

  assert.deepEqual(result, { ok: true });
  assert.deepEqual(world.ran(), [...SIX_COMMANDS.slice(0, 5), ...ROOT_CHECKS.always.map(lineOf)]);
});

test('TC-kit-checks-in-cloud-04 with the checks unchanged the record is reused, also when the mode and the remote section are added', async () => {
  world = await arrange();
  await world.checks();
  world.forget();

  const result = await underConfig((changed) => { changed.checks.runOn = ROOT_CHECKS.runOn; changed.remote = remoteConfig().remote; }, () => world.ready());

  assert.deepEqual(result.reused.map(({ name }) => name), SIX);
  assert.deepEqual(world.ran(), []);
});
