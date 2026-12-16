import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checksConfigHash } from '../../../../checks/record.mjs';
import { ConfigError, validConfig } from '../../../../config/load.mjs';
import { remoteConfig } from '../../../checks/remote/support.mjs';
import { sandboxConfig } from '../../support.mjs';

const marked = (raw, { runOn, mark = {}, always = false }) => {
  if (runOn !== undefined) raw.checks.runOn = runOn;
  if (always) raw.checks.always = [{ run: ['node', '--test'], ...mark }];
  else Object.assign(raw.checks.areas[0].checks[1], mark);
  return raw;
};

const checkOf = (config) => config.checks.areas[0].checks[1];

const refusalOf = (raw) => {
  try {
    validConfig(raw);
  } catch (error) {
    if (error instanceof ConfigError) return error.message;
    throw error;
  }
  return null;
};

const LOADS = [
  ['hybrid with local', () => marked(remoteConfig(), { runOn: 'hybrid', mark: { local: true, shared: true } })],
  ['runOn "local"', () => marked(remoteConfig(), { runOn: 'local', mark: { shared: true } })],
  ['no remote section and no runOn', () => marked(sandboxConfig(), { mark: { shared: true } })],
];

for (const [name, raw] of LOADS) {
  test(`TC-shared-local-check-03 a check marked shared loads with ${name} and carries shared true`, () => {
    assert.equal(checkOf(validConfig(raw())).shared, true);
  });
}

test('TC-shared-local-check-03 a check with no mark or with shared false has no shared key, also in checks.always', () => {
  for (const mark of [{}, { shared: false }]) {
    assert.equal(Object.hasOwn(checkOf(validConfig(marked(sandboxConfig(), { mark }))), 'shared'), false);
    assert.equal(Object.hasOwn(validConfig(marked(sandboxConfig(), { mark, always: true })).checks.always[0], 'shared'), false);
  }
  assert.equal(validConfig(marked(sandboxConfig(), { mark: { shared: true }, always: true })).checks.always[0].shared, true);
});

test('TC-shared-local-check-03 adding or taking the mark shared keeps the checks hash, and a change of local does not', () => {
  const hashOf = (raw) => checksConfigHash(validConfig(raw));
  const plain = hashOf(marked(remoteConfig(), { mark: { local: true } }));
  assert.equal(hashOf(marked(remoteConfig(), { mark: { local: true, shared: true } })), plain);
  assert.equal(hashOf(marked(remoteConfig(), { mark: { local: true, shared: false } })), plain);
  assert.equal(hashOf(marked(remoteConfig(), { runOn: 'local', mark: { shared: true } })), hashOf(remoteConfig()));
  assert.equal(hashOf(marked(remoteConfig(), { mark: { local: true, shared: true }, always: true })), hashOf(marked(remoteConfig(), { mark: { local: true }, always: true })));
  assert.notEqual(plain, hashOf(remoteConfig()));
});

const formMarked = () => {
  const raw = sandboxConfig();
  raw.checks.form.shared = true;
  return raw;
};

const REFUSED = [
  ['"yes" in checks.always', () => marked(sandboxConfig(), { mark: { shared: 'yes' }, always: true }), 'checks.always[0].shared must be true or false.'],
  ['beside short', () => marked(sandboxConfig(), { mark: { short: true, shared: true } }), 'checks.areas[0].checks[1].shared is not used with short.'],
  ['beside short and local in hybrid', () => marked(remoteConfig(), { runOn: 'hybrid', mark: { local: true, short: true, shared: true } }), 'checks.areas[0].checks[1].shared is not used with short.'],
  ['beside cheap', () => marked(sandboxConfig(), { mark: { shared: true, cheap: true } }), 'checks.areas[0].checks[1].shared is not used with cheap.'],
  ['with runOn "cloud"', () => marked(remoteConfig(), { runOn: 'cloud', mark: { shared: true } }), 'checks.areas[0].checks[1].shared is not used with checks.runOn "cloud".'],
  ['in hybrid without local', () => marked(remoteConfig(), { runOn: 'hybrid', mark: { shared: true } }), 'checks.areas[0].checks[1].shared is used only with "local": true or checks.runOn "local".'],
  ['with a remote section, no runOn and no local', () => marked(remoteConfig(), { mark: { shared: true }, always: true }), 'checks.always[0].shared is used only with "local": true or checks.runOn "local".'],
  ['on checks.form', formMarked, 'checks.form.shared is not a field.'],
];

for (const [name, raw, expected] of REFUSED) {
  test(`TC-shared-local-check-03 shared ${name} is refused with the whole line`, () => {
    assert.equal(refusalOf(raw()), `autopilot.config.json: ${expected}`);
  });
}
