import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { runOn, useConfig } from '../../../config/active.mjs';
import { validConfig } from '../../../config/load.mjs';
import { baselineChecks, readyChecks } from '../../../gates.mjs';
import { remoteConfig } from '../../checks/remote/support.mjs';

const { checks } = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', '..', '..', '..', '..', 'autopilot.config.json'), 'utf8'));
const previous = useConfig(null);

after(() => useConfig(previous));

const accepted = () => validConfig({ ...remoteConfig(), checks: structuredClone(checks) });

test('TC-kit-checks-in-cloud-03 the checks of the root configuration with a fake remote section are accepted in the mode hybrid', () => {
  const config = accepted();

  assert.equal(runOn(config), 'hybrid');
  assert.equal(config.checks.always.length, checks.always.length);
});

test('TC-kit-checks-in-cloud-03 of the checks a change plans only the local check carries the mark, in the plan of ready and of baseline', () => {
  useConfig(accepted());

  const marked = (plan) => plan.filter(({ local }) => local).map(({ name }) => name);
  const [localName] = checks.always.filter(({ local }) => local).map(({ name }) => name);
  const plans = [readyChecks('folder', ['kit/scripts/a.mjs']), baselineChecks('folder')];

  assert.equal(plans.length, 2);
  for (const plan of plans) {
    assert.deepEqual(marked(plan), [localName]);
    assert.equal(plan.length, 1 + checks.always.length);
    assert.equal(plan.find(({ name }) => name === localName).ownTemp, true);
  }
});
