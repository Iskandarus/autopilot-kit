import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkLimit } from '../../../heavy/history/limit.mjs';
import { MINUTE, entry } from './support.mjs';

test('TC-run-history-02 the limit follows the longest recent pass, never below configured, capped at three times', () => {
  const configured = 30 * MINUTE;
  assert.equal(checkLimit(configured, []), 1800000);
  assert.equal(checkLimit(configured, [entry('passed', 10)]), 1800000);
  assert.equal(checkLimit(configured, [entry('passed', 100)]), 5400000);
  assert.equal(checkLimit(configured, [{ outcome: 'passed', ms: 28.5 * MINUTE, at: 'x' }]), 2160000);
});

test('TC-run-history-03 only the last five passing runs count and failed or timed-out runs add nothing', () => {
  const history = [...[40, 10, 10, 10, 10, 10].map((minutes) => entry('passed', minutes)), entry('failed', 90), entry('timedOut', 5)];
  assert.equal(checkLimit(5 * MINUTE, history), 13 * MINUTE);
});
