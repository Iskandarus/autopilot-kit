import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checksConfigHash } from '../../../../checks/record.mjs';
import { ConfigError, validConfig } from '../../../../config/load.mjs';
import { remoteConfig } from '../../../checks/remote/support.mjs';
import { sandboxConfig } from '../../support.mjs';

const HASH_WITHOUT_SHORT = '0ad9982bffc8fb4b439002e054efa2007f4a4719729716fe606591102ad77fed';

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
  ['hybrid with local', () => marked(remoteConfig(), { runOn: 'hybrid', mark: { local: true, short: true } })],
  ['a remote section and no runOn, with local', () => marked(remoteConfig(), { mark: { local: true, short: true } })],
  ['runOn "local" with a remote section', () => marked(remoteConfig(), { runOn: 'local', mark: { short: true } })],
  ['no remote section and runOn "local"', () => marked(sandboxConfig(), { runOn: 'local', mark: { short: true } })],
  ['neither a remote section nor runOn', () => marked(sandboxConfig(), { mark: { short: true } })],
];

for (const [name, raw] of LOADS) {
  test(`TC-short-local-check-01 a check marked short loads with ${name} and carries short true`, () => {
    assert.equal(checkOf(validConfig(raw())).short, true);
  });
}

test('TC-short-local-check-01 a check with no mark or with short false has no short key, also in checks.always', () => {
  for (const mark of [{}, { short: false }]) {
    assert.equal(Object.hasOwn(checkOf(validConfig(marked(sandboxConfig(), { mark }))), 'short'), false);
    assert.equal(Object.hasOwn(validConfig(marked(sandboxConfig(), { mark, always: true })).checks.always[0], 'short'), false);
  }
  assert.equal(validConfig(marked(sandboxConfig(), { mark: { short: true }, always: true })).checks.always[0].short, true);
});

const formMarked = () => {
  const raw = sandboxConfig();
  raw.checks.form.short = true;
  return raw;
};

const REFUSED = [
  ['"yes" in checks.always', () => marked(sandboxConfig(), { mark: { short: 'yes' }, always: true }), 'checks.always[0].short must be true or false.'],
  ['with cheap', () => marked(sandboxConfig(), { mark: { short: true, cheap: true } }), 'checks.areas[0].checks[1].short is not used with cheap.'],
  ['in checks.always with cheap', () => marked(sandboxConfig(), { mark: { short: true, cheap: true }, always: true }), 'checks.always[0].short is not used with cheap.'],
  ['with runOn "cloud" in checks.always', () => marked(remoteConfig(), { runOn: 'cloud', mark: { short: true }, always: true }), 'checks.always[0].short is not used with checks.runOn "cloud".'],
  ['in hybrid without local in checks.always', () => marked(remoteConfig(), { runOn: 'hybrid', mark: { short: true }, always: true }), 'checks.always[0].short is used only with "local": true or checks.runOn "local".'],
  ['with a remote section, no runOn and no local in checks.always', () => marked(remoteConfig(), { mark: { short: true }, always: true }), 'checks.always[0].short is used only with "local": true or checks.runOn "local".'],
  ['on checks.form', formMarked, 'checks.form.short is not a field.'],
];

for (const [name, raw, expected] of REFUSED) {
  test(`TC-short-local-check-02 short ${name} is refused with the whole line`, () => {
    assert.equal(refusalOf(raw()), `autopilot.config.json: ${expected}`);
  });
}

test('TC-short-local-check-06 a configuration with no short hashes as the code before the mark did', () => {
  assert.equal(checksConfigHash(validConfig(sandboxConfig())), HASH_WITHOUT_SHORT);
  assert.equal(checksConfigHash(validConfig(remoteConfig())), HASH_WITHOUT_SHORT);
});

test('TC-short-local-check-06 adding or taking the mark short keeps the hash, and a change of local does not', () => {
  const hashOf = (raw) => checksConfigHash(validConfig(raw));
  const plain = hashOf(marked(remoteConfig(), { mark: { local: true } }));
  assert.equal(hashOf(marked(remoteConfig(), { mark: { local: true, short: true } })), plain);
  assert.equal(hashOf(marked(remoteConfig(), { runOn: 'local', mark: { short: true } })), HASH_WITHOUT_SHORT);
  assert.equal(hashOf(marked(remoteConfig(), { mark: { local: true, short: true }, always: true })), hashOf(marked(remoteConfig(), { mark: { local: true }, always: true })));
  assert.notEqual(plain, HASH_WITHOUT_SHORT);
});
