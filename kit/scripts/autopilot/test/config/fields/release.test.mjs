import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ConfigError, validConfig } from '../../../config/load.mjs';
import { sandboxConfig } from '../support.mjs';

const raw = (release) => ({ ...sandboxConfig(), ...(release === undefined ? {} : { release }) });

test('TC-release-planned-after-tag-05 a project with no release section gets the defaults and a way alone keeps both flags', () => {
  assert.deepEqual(validConfig(raw()).release, { tellNumber: true, askBeforeRelease: true, way: null });
  assert.deepEqual(validConfig(raw({ way: 'node scripts/release.mjs' })).release, { tellNumber: true, askBeforeRelease: true, way: 'node scripts/release.mjs' });
  assert.deepEqual(validConfig(raw({ tellNumber: false, askBeforeRelease: false })).release, { tellNumber: false, askBeforeRelease: false, way: null });
});

const REFUSED = [
  [{ askBeforeRelease: 'yes' }, 'autopilot.config.json: release.askBeforeRelease must be true or false.'],
  [{ tellNumber: 1 }, 'autopilot.config.json: release.tellNumber must be true or false.'],
  [{ way: '' }, 'autopilot.config.json: release.way is missing or not of its form.'],
  [{ way: 5 }, 'autopilot.config.json: release.way is missing or not of its form.'],
  [{ tag: 'v1' }, 'autopilot.config.json: release.tag is not a field.'],
  [[], 'autopilot.config.json: release must be an object.'],
];

for (const [value, message] of REFUSED) {
  test(`TC-release-planned-after-tag-05 ${JSON.stringify(value)} is refused as "${message}"`, () => {
    assert.throws(() => validConfig(raw(value)), (error) => error instanceof ConfigError && error.message === message);
  });
}
