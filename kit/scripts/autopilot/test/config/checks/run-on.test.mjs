import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checksConfigHash } from '../../../checks/record.mjs';
import { runOn as modeOf } from '../../../config/active.mjs';
import { ConfigError, validConfig } from '../../../config/load.mjs';
import { remoteConfig } from '../../checks/remote/support.mjs';
import { sandboxConfig } from '../support.mjs';

const HASH_BEFORE_THE_MODES = '0ad9982bffc8fb4b439002e054efa2007f4a4719729716fe606591102ad77fed';

const changed = (raw, { runOn, mark = {} }) => {
  if (runOn !== undefined) raw.checks.runOn = runOn;
  Object.assign(raw.checks.areas[0].checks[1], mark);
  return raw;
};

const refusalOf = (raw) => {
  try {
    validConfig(raw);
  } catch (error) {
    if (error instanceof ConfigError) return error.message;
    throw error;
  }
  return null;
};

const formMarked = () => {
  const raw = remoteConfig();
  raw.checks.form.local = true;
  return raw;
};

const alwaysMarked = () => {
  const raw = changed(remoteConfig(), { runOn: 'cloud' });
  raw.checks.always = [{ run: ['node', '--test'], local: true }];
  return raw;
};

const REFUSED = [
  ['runOn "far"', () => changed(remoteConfig(), { runOn: 'far' }), 'checks.runOn must be "local", "cloud" or "hybrid".'],
  ['runOn null', () => changed(remoteConfig(), { runOn: null }), 'checks.runOn must be "local", "cloud" or "hybrid".'],
  ['runOn "cloud" with no remote', () => changed(sandboxConfig(), { runOn: 'cloud' }), 'checks.runOn must be "local" without a remote section.'],
  ['runOn "hybrid" with no remote', () => changed(sandboxConfig(), { runOn: 'hybrid' }), 'checks.runOn must be "local" without a remote section.'],
  ['local "yes"', () => changed(remoteConfig(), { mark: { local: 'yes' } }), 'checks.areas[0].checks[1].local must be true or false.'],
  ['local true with runOn "cloud"', () => changed(remoteConfig(), { runOn: 'cloud', mark: { local: true } }), 'checks.areas[0].checks[1].local is not used with checks.runOn "cloud".'],
  ['local true of checks.always with runOn "cloud"', alwaysMarked, 'checks.always[0].local is not used with checks.runOn "cloud".'],
  ['local true with cheap true', () => changed(remoteConfig(), { mark: { local: true, cheap: true } }), 'checks.areas[0].checks[1].local is not used with cheap.'],
  ['checks.form.local true', formMarked, 'checks.form.local is not a field.'],
];

for (const [name, raw, expected] of REFUSED) {
  test(`TC-run-on-modes-01 ${name} is refused with the field named and no given value`, () => {
    assert.equal(refusalOf(raw()), `autopilot.config.json: ${expected}`);
  });
}

test('TC-run-on-modes-01 with no runOn the mode is hybrid with a remote section and local without one', () => {
  assert.equal(modeOf(validConfig(remoteConfig())), 'hybrid');
  assert.equal(modeOf(validConfig(sandboxConfig())), 'local');
});

test('each mode is taken as named, and a check is local only when it says true', () => {
  for (const runOn of ['local', 'cloud', 'hybrid']) assert.equal(modeOf(validConfig(changed(remoteConfig(), { runOn }))), runOn);
  assert.equal(modeOf(validConfig(changed(sandboxConfig(), { runOn: 'local' }))), 'local');
  const marks = (local) => validConfig(changed(remoteConfig(), { mark: { local } })).checks.areas[0].checks.map((check) => check.local);
  assert.deepEqual(marks(true), [undefined, true]);
  assert.deepEqual(marks(false), [undefined, undefined]);
});

test('TC-run-on-modes-04 a configuration of today keeps the hash it had, and so does one that only names its mode', () => {
  assert.equal(checksConfigHash(validConfig(sandboxConfig())), HASH_BEFORE_THE_MODES);
  assert.equal(checksConfigHash(validConfig(remoteConfig())), HASH_BEFORE_THE_MODES);
  for (const runOn of ['local', 'cloud', 'hybrid']) assert.equal(checksConfigHash(validConfig(changed(remoteConfig(), { runOn }))), HASH_BEFORE_THE_MODES);
});

test('a check marked local counts in the hash', () => {
  assert.notEqual(checksConfigHash(validConfig(changed(remoteConfig(), { mark: { local: true } }))), HASH_BEFORE_THE_MODES);
});
