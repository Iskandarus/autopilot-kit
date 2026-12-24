import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { loadConfig, validConfig } from '../../../config/load.mjs';
import { steps } from '../../../skill.mjs';
import { sandboxConfig, writeConfig } from '../../config/support.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

let service;

afterEach(async () => {
  await service?.close();
  service = undefined;
});

const role = (folder, fields) => ({ folders: [folder], description: `Works in ${folder}`, ...fields });

const WRITTEN = [
  ['easy', { tier: 'light' }, { model: 'haiku', tier: 'light' }],
  ['usual', { tier: 'main' }, { model: 'sonnet', tier: 'main' }],
  ['hard', { tier: 'strong' }, { model: 'opus', tier: 'strong' }],
  ['old', { model: 'haiku' }, { model: 'haiku' }],
  ['plain', {}, { model: 'sonnet' }],
];

test('TC-role-tier-01 start prints the tier and its model for a role that writes a tier, and no tier key for any other', async () => {
  const { root } = mainFolder();
  writeConfig(root, { ...sandboxConfig(), roles: Object.fromEntries(WRITTEN.map(([name, fields]) => [name, role(`${name}/`, fields)])) });
  service = await fakeService({ rows: [] });
  fakeGitHub();
  useConfig(loadConfig(root));

  const { project } = await steps.start({ ...mainFolder(), service: service.client() });

  assert.deepEqual(project.roles, Object.fromEntries(WRITTEN.map(([name, , printed]) => [name, { folders: [`${name}/`], ...printed, review: 'reviewer' }])));
});

const refusal = (fields) => {
  const raw = sandboxConfig();
  raw.roles.backend = role('api/', fields);
  try {
    validConfig(raw);
  } catch (error) {
    return error.message;
  }
  return null;
};

test('TC-role-tier-02 a role with both model and tier is refused, also when one of the values is invalid', () => {
  for (const fields of [{ model: 'opus', tier: 'strong' }, { model: 'gpt', tier: 'main' }, { model: 'haiku', tier: 'heavy' }]) {
    assert.equal(refusal(fields), 'autopilot.config.json: roles.backend names both model and tier: keep one.', JSON.stringify(fields));
  }
});

test('TC-role-tier-02 a tier that is not light, main or strong is refused', () => {
  for (const tier of ['heavy', 'architect', 'Light', '', null]) {
    assert.equal(refusal({ tier }), 'autopilot.config.json: roles.backend.tier must be light, main or strong.', JSON.stringify(tier));
  }
});
