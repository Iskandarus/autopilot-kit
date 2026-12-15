import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ConfigError, validConfig } from '../../../config/load.mjs';
import { sandboxConfig } from '../support.mjs';

const raw = (value) => ({ ...sandboxConfig(), ...(value === undefined ? {} : { handoffTokens: value }) });

test('TC-handoff-per-project-03 handoffTokens is a whole number of tokens above 0, null when unset, and anything else is refused naming the field', () => {
  assert.equal(validConfig(raw()).handoffTokens, null);
  assert.equal(validConfig(raw(1)).handoffTokens, 1);
  assert.equal(validConfig(raw(150000)).handoffTokens, 150000);
  for (const value of [0, -1, 1.5, '80000', true, null, [], 9007199254740993]) {
    assert.throws(() => validConfig(raw(value)), (error) => error instanceof ConfigError && error.field === 'handoffTokens' && error.message === 'autopilot.config.json: handoffTokens must be a whole number of tokens above 0.', String(value));
  }
});
