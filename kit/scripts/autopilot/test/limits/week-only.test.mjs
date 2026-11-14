import { HOME } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { readLimits } from '../../parallel/limits.mjs';
import { limitHit, rateLimitsOf } from '../../relay/session/limits.mjs';

const LIMITS = join(HOME, '.claude', 'autopilot-limits.json');
const THRESHOLDS = join(HOME, '.claude', 'autopilot-thresholds.json');
const RESET = 1794117600;
const WEEK_ONLY_EVENT = { status: 'allowed', resetsAt: RESET, rateLimitType: 'seven_day', overageStatus: 'rejected', isUsingOverage: false, unifiedWindows: { seven_day: { utilization: 0.4, resetsAt: RESET, status: 'allowed' } } };

afterEach(() => {
  rmSync(LIMITS, { force: true });
  rmSync(THRESHOLDS, { force: true });
});

test('TC-optional-five-hour-window-01 the stream of a plan with only the week saves only the week', () => {
  assert.deepEqual(rateLimitsOf(WEEK_ONLY_EVENT), { seven_day: { used_percentage: 40, resets_at: RESET } });
});

test('TC-optional-five-hour-window-01 the week alone decides what is low, with the threshold of the missing window set', () => {
  const resetsAt = Math.floor(Date.now() / 1000) + 3600;
  writeFileSync(THRESHOLDS, JSON.stringify({ '5h': 30, '7d': 70 }));
  writeFileSync(LIMITS, JSON.stringify({ at: Date.now(), rateLimits: { seven_day: { used_percentage: 40, resets_at: resetsAt } } }));

  const limits = readLimits({ byResetTimes: true });

  assert.equal(limits.known, true);
  assert.deepEqual(limits.left, { '7d': 60 });
  assert.deepEqual(limits.lowWindows, [{ window: '7d', left: 60, resetsAt, threshold: 70 }]);
});

test('TC-optional-five-hour-window-01 a rejected event of the week names the week and its reset time', () => {
  assert.deepEqual(limitHit({ ...WEEK_ONLY_EVENT, status: 'rejected' }, null), { window: '7d', resetsAt: new Date(RESET * 1000).toISOString() });
});
