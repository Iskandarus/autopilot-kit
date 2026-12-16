import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checksConfigHash } from '../../../checks/record.mjs';
import { ConfigError, validConfig } from '../../../config/load.mjs';
import { remoteConfig } from '../../checks/remote/support.mjs';

const REFUSAL = 'autopilot.config.json: checks.localLimitMinutes must be a number of minutes above 0 or false.';

const limited = (value) => {
  const raw = remoteConfig();
  if (value !== undefined) raw.checks.localLimitMinutes = value;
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

test('TC-five-minutes-here-04 checks.localLimitMinutes reads 5 when absent and as given for 10, 0.5 and false', () => {
  assert.equal(validConfig(limited()).checks.localLimitMinutes, 5);
  for (const value of [10, 0.5, false]) assert.equal(validConfig(limited(value)).checks.localLimitMinutes, value);
});

for (const [name, value] of [['0', 0], ['-1', -1], ['"5"', '5'], ['true', true], ['null', null]]) {
  test(`TC-five-minutes-here-04 checks.localLimitMinutes ${name} is refused with the field named`, () => {
    assert.equal(refusalOf(limited(value)), REFUSAL);
  });
}

test('TC-five-minutes-here-04 checksConfigHash() is the same for every accepted value of checks.localLimitMinutes', () => {
  const hashes = [undefined, 5, 10, 0.5, false].map((value) => checksConfigHash(validConfig(limited(value))));
  assert.equal(new Set(hashes).size, 1);
});
