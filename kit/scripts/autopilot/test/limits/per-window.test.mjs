import { HOME, mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { limitsWarning, maskResets } from '../support/notices.mjs';

const LIMITS = join(HOME, '.claude', 'autopilot-limits.json');
const THRESHOLDS = join(HOME, '.claude', 'autopilot-thresholds.json');
const PER_WINDOW = { '5h': 20, '7d': 70 };
const HOUR = 3600;

let service;
let context;

const inSeconds = (seconds) => Math.floor(Date.now() / 1000) + seconds;

function limitsFile(windows) {
  const rateLimits = Object.fromEntries(Object.entries(windows).map(([key, [left, resetsAt]]) => [key, { used_percentage: 100 - left, resets_at: resetsAt }]));
  writeFileSync(LIMITS, JSON.stringify({ at: Date.now(), rateLimits }));
}

beforeEach(async () => {
  service = await fakeService({ rows: [] });
  fakeGitHub();
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
  writeFileSync(THRESHOLDS, JSON.stringify({ ...PER_WINDOW, threshold: 20 }));
});

afterEach(async () => {
  rmSync(LIMITS, { force: true });
  rmSync(THRESHOLDS, { force: true });
  await service.close();
});

const notices = () => service.state.notices.map(({ text }) => maskResets(text));

test('TC-limits-per-window-03 the warning with 7d 65 left names the week with 70% and is sent once until the week rises above 70% or resets', async () => {
  const weekReset = inSeconds(48 * HOUR);
  limitsFile({ five_hour: [80, inSeconds(HOUR)], seven_day: [65, weekReset] });

  await steps.next(context);
  await steps.next(context);

  assert.deepEqual(notices(), [limitsWarning('7d', 65, undefined, PER_WINDOW)]);

  limitsFile({ five_hour: [80, inSeconds(HOUR)], seven_day: [75, weekReset] });
  await steps.next(context);
  limitsFile({ five_hour: [80, inSeconds(HOUR)], seven_day: [69, weekReset] });
  await steps.next(context);

  assert.deepEqual(notices(), [limitsWarning('7d', 65, undefined, PER_WINDOW), limitsWarning('7d', 69, undefined, PER_WINDOW)]);
});

test('TC-limits-per-window-03 start with 5h 80 and 7d 65 left reports the week alone with its threshold of 70', async () => {
  const weekReset = inSeconds(48 * HOUR);
  limitsFile({ five_hour: [80, inSeconds(HOUR)], seven_day: [65, weekReset] });

  const result = await steps.start(context);

  assert.deepEqual(result.limitsLow, [{ window: '7d', left: 65, resetsAt: new Date(weekReset * 1000).toISOString(), threshold: 70 }]);
  assert.ok(result.warnings.some((warning) => /7d limit 65% left \(threshold 70%\)/.test(warning)));
  assert.ok(!result.warnings.some((warning) => /5h limit/.test(warning)));
});
