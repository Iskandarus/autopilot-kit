import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ConfigError, validConfig } from '../../../config/load.mjs';
import { OWN_ROOT } from '../support.mjs';

const kitConfig = () => JSON.parse(readFileSync(join(OWN_ROOT, 'autopilot.config.json'), 'utf8'));

const refusal = (raw) => {
  try {
    validConfig(raw);
  } catch (error) {
    if (error instanceof ConfigError) return error.message;
    throw error;
  }
  return null;
};

test('TC-ready-cheap-first-05 the loader refuses a cheap that is not true or false, naming the field', () => {
  const raw = kitConfig();
  raw.checks.areas[0].checks[1].cheap = 'yes';

  assert.equal(refusal(raw), 'autopilot.config.json: checks.areas[0].checks[1].cheap must be true or false.');
});

test('a check of an area or of checks.always is cheap only when it says true, and checks.form takes no cheap key', () => {
  const raw = kitConfig();
  raw.checks.areas[0].checks[1].cheap = true;
  raw.checks.always[0].cheap = false;

  const { checks } = validConfig(raw);

  assert.deepEqual(checks.areas[0].checks.map((check) => Object.hasOwn(check, 'cheap')), [false, true, false, false]);
  assert.equal(Object.hasOwn(checks.always[0], 'cheap'), false);
  raw.checks.form.cheap = true;
  assert.equal(refusal(raw), 'autopilot.config.json: checks.form.cheap is not a field.');
});
