import { HOME } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { readLimits } from '../../parallel/limits.mjs';

const LIMITS = join(HOME, '.claude', 'autopilot-limits.json');
const THRESHOLDS = join(HOME, '.claude', 'autopilot-thresholds.json');

afterEach(() => {
  rmSync(LIMITS, { force: true });
  rmSync(THRESHOLDS, { force: true });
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
