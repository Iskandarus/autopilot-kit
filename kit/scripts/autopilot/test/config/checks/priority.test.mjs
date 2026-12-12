import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ConfigError, validConfig } from '../../../config/load.mjs';
import { sandboxConfig } from '../support.mjs';

const withPriority = (priority) => {
  const raw = sandboxConfig();
  if (priority === undefined) delete raw.checks.priority;
  else raw.checks.priority = priority;
  return raw;
};

test('TC-low-priority-03 checks.priority is belowNormal when absent, and belowNormal or normal when named', () => {
  assert.equal(validConfig(withPriority()).checks.priority, 'belowNormal');
  assert.equal(validConfig(withPriority('belowNormal')).checks.priority, 'belowNormal');
  assert.equal(validConfig(withPriority('normal')).checks.priority, 'normal');
});

test('TC-low-priority-03 any other checks.priority is refused with an error that names the field', () => {
  for (const value of ['high', 5, null, '']) {
    assert.throws(() => validConfig(withPriority(value)), (error) => error instanceof ConfigError && /checks\.priority/.test(error.message), String(value));
  }
});
