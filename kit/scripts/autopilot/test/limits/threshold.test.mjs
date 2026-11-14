import { HOME } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { readLimits, resetThreshold, setThreshold, thresholds } from '../../parallel/limits.mjs';

const LIMITS = join(HOME, '.claude', 'autopilot-limits.json');
const THRESHOLDS = join(HOME, '.claude', 'autopilot-thresholds.json');
const WINDOW_KEYS = { '5h': 'five_hour', '7d': 'seven_day' };

afterEach(() => {
  rmSync(LIMITS, { force: true });
  rmSync(THRESHOLDS, { force: true });
});

function leftOf(left) {
  const resets_at = Math.floor(Date.now() / 1000) + 3600;
  const rateLimits = Object.fromEntries(Object.entries(left).map(([window, value]) => [WINDOW_KEYS[window], { used_percentage: 100 - value, resets_at }]));
  writeFileSync(LIMITS, JSON.stringify({ at: Date.now(), rateLimits }));
}

const readExamples = [
  { file: '{"5h":20,"7d":70,"threshold":20}', want: { '5h': 20, '7d': 70 } },
  { file: '{"threshold":30}', want: { '5h': 30, '7d': 30 } },
  { file: null, want: { '5h': 20, '7d': 20 } },
  { file: '{"7d":70}', want: { '5h': 20, '7d': 70 } },
  { file: '{"7d":95,"threshold":30}', want: { '5h': 30, '7d': 30 } },
  { file: '{"5h":"x","7d":70}', want: { '5h': 20, '7d': 70 } },
  { file: '{"5h":2.5}', want: { '5h': 20, '7d': 20 } },
  { file: 'not json', want: { '5h': 20, '7d': 20 } },
];

for (const { file, want } of readExamples) {
  test(`TC-limits-per-window-01 the file ${file} reads 5h ${want['5h']} and 7d ${want['7d']}`, () => {
    if (file !== null) writeFileSync(THRESHOLDS, file);

    assert.deepEqual(thresholds(), want);
    assert.deepEqual(readLimits().thresholds, want);
  });
}

const lowExamples = [
  { left: { '5h': 25, '7d': 71 }, low: [] },
  { left: { '5h': 20, '7d': 80 }, low: [['5h', 20]] },
  { left: { '5h': 80, '7d': 70 }, low: [['7d', 70]] },
  { left: { '5h': 15, '7d': 60 }, low: [['5h', 20], ['7d', 70]] },
];

for (const { left, low } of lowExamples) {
  test(`TC-limits-per-window-02 with 5h ${left['5h']} and 7d ${left['7d']} left the low windows are ${JSON.stringify(low)}`, () => {
    writeFileSync(THRESHOLDS, JSON.stringify({ '5h': 20, '7d': 70 }));
    leftOf(left);

    const limits = readLimits();

    assert.deepEqual(limits.lowWindows.map(({ window, threshold }) => [window, threshold]), low);
    assert.equal(limits.low.length, low.length);
    for (const [window, threshold] of low) assert.ok(limits.low.some((line) => line.startsWith(`${window} limit`) && line.includes(`(threshold ${threshold}%)`)));
  });
}

const oneThresholdExamples = [
  { left: 20, limit: 20, low: true },
  { left: 21, limit: 20, low: false },
  { left: 30, limit: 30, low: true },
];

for (const window of Object.keys(WINDOW_KEYS)) {
  for (const { left, limit, low } of oneThresholdExamples) {
    test(`TC-limits-ask-01 ${window} with ${left}% left at threshold ${limit} is ${low ? '' : 'not '}low`, () => {
      writeFileSync(THRESHOLDS, JSON.stringify({ threshold: limit }));
      leftOf({ [window]: left });

      const limits = readLimits();

      assert.deepEqual(limits.lowWindows.map((entry) => entry.window), low ? [window] : []);
      assert.equal(limits.low.length, low ? 1 : 0);
      if (low) assert.equal(limits.lowWindows[0].threshold, limit);
    });
  }
}

test('TC-limits-ask-01 an unreadable or out-of-range file reads the default', () => {
  writeFileSync(THRESHOLDS, JSON.stringify({ threshold: 95 }));

  assert.deepEqual(thresholds(), { '5h': 20, '7d': 20 });
});

test('TC-limits-ask-01 setting 30 writes one key per window and reset gives 20', () => {
  setThreshold('30');
  assert.deepEqual(JSON.parse(readFileSync(THRESHOLDS, 'utf8')), { '5h': 30, '7d': 30 });
  assert.deepEqual(resetThreshold(), { '5h': 20, '7d': 20 });
});

for (const bad of ['0', '91', '2.5', 'abc', '5h 25', '']) {
  test(`TC-limits-ask-01 the threshold ${JSON.stringify(bad)} is refused with the range 1 to 90 and no file is written`, () => {
    assert.throws(() => setThreshold(bad), /1 to 90/);
    assert.equal(existsSync(THRESHOLDS), false);
  });
}
