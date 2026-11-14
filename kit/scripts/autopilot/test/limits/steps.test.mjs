import { HOME, mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { connect } from '../../service/api.mjs';
import { steps, withStop } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { limitsWarning, maskResets } from '../support/notices.mjs';

const LIMITS = join(HOME, '.claude', 'autopilot-limits.json');
const THRESHOLDS = join(HOME, '.claude', 'autopilot-thresholds.json');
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
  writeFileSync(THRESHOLDS, JSON.stringify({ '5h': 20, '7d': 20 }));
});

afterEach(async () => {
  rmSync(LIMITS, { force: true });
  rmSync(THRESHOLDS, { force: true });
  await service.close();
});

const notices = () => service.state.notices.map(({ text }) => maskResets(text));

test('TC-limits-ask-04 start with 5h low keeps going: figures in a warning, limitsLow, no stop', async () => {
  const resetsAt = inSeconds(90 * 60);
  limitsFile({ five_hour: [15, resetsAt], seven_day: [60, inSeconds(48 * HOUR)] });

  const result = await steps.start(context);

  assert.deepEqual(result.limitsLow, [{ window: '5h', left: 15, resetsAt: new Date(resetsAt * 1000).toISOString(), threshold: 20 }]);
  assert.ok(result.warnings.some((warning) => /5h limit 15% left \(threshold 20%\)/.test(warning)));
  assert.equal(withStop(context, result).stop, undefined);
  assert.deepEqual(result.warnings.filter((warning) => /^Plan limits unknown/.test(warning)), []);
});

test('TC-limits-ask-04 start with only 7d low names 7d alone', async () => {
  limitsFile({ five_hour: [60, inSeconds(HOUR)], seven_day: [10, inSeconds(48 * HOUR)] });

  const result = await steps.start(context);

  assert.deepEqual(result.limitsLow.map((entry) => [entry.window, entry.left]), [['7d', 10]]);
  assert.equal(withStop(context, result).stop, undefined);
});

test('TC-limits-ask-04 start with nothing low carries no limitsLow', async () => {
  limitsFile({ five_hour: [60, inSeconds(HOUR)] });

  const result = await steps.start(context);

  assert.equal(result.limitsLow, undefined);
});

for (const [name, windows] of [['5h', { five_hour: [15, inSeconds(HOUR)] }], ['7d', { seven_day: [15, inSeconds(48 * HOUR)] }]]) {
  test(`TC-limits-ask-04 next and wait return no stop and keep their lists while ${name} is low`, async () => {
    limitsFile(windows);

    const next = withStop(context, await steps.next(context));
    const wait = withStop(context, await steps.wait(context, ['0.01']));

    assert.equal(next.stop, undefined);
    assert.deepEqual(Object.keys(next).filter((key) => ['todo', 'removed', 'reopened'].includes(key)).length > 0, true);
    assert.equal(wait.stop, undefined);
    assert.equal(wait.ownerActed, false);
  });
}

test('TC-limits-ask-05 a window that falls to 18% is warned of once, and the second next sends nothing', async () => {
  const resetsAt = inSeconds(2 * HOUR);
  limitsFile({ five_hour: [40, resetsAt] });
  await steps.next(context);
  assert.deepEqual(notices(), []);
  limitsFile({ five_hour: [18, resetsAt] });

  await steps.next(context);
  await steps.next(context);

  assert.deepEqual(notices(), [limitsWarning('5h', 18)]);
});

test('TC-limits-ask-05 a second window that falls warns for that window only', async () => {
  const resetsAt = inSeconds(2 * HOUR);
  limitsFile({ five_hour: [18, resetsAt] });
  await steps.next(context);
  limitsFile({ five_hour: [17, resetsAt], seven_day: [19, inSeconds(48 * HOUR)] });

  await steps.next(context);

  assert.deepEqual(notices(), [limitsWarning('5h', 18), limitsWarning('7d', 19)]);
});

test('TC-limits-ask-05 a window that rose above the threshold and falls again warns again', async () => {
  const resetsAt = inSeconds(2 * HOUR);
  limitsFile({ five_hour: [18, resetsAt] });
  await steps.next(context);
  limitsFile({ five_hour: [60, resetsAt] });
  await steps.next(context);
  limitsFile({ five_hour: [15, resetsAt] });

  await steps.next(context);

  assert.deepEqual(notices(), [limitsWarning('5h', 18), limitsWarning('5h', 15)]);
});

test('TC-limits-ask-05 a window whose reset time changed warns again', async () => {
  limitsFile({ five_hour: [18, inSeconds(2 * HOUR)] });
  await steps.next(context);
  limitsFile({ five_hour: [18, inSeconds(7 * HOUR)] });

  await steps.next(context);

  assert.equal(notices().length, 2);
});

test('TC-limits-ask-05 under the relay a window already low at the session start warns once', async () => {
  limitsFile({ five_hour: [15, inSeconds(2 * HOUR)] });
  const relayContext = { ...context, relay: String(process.pid) };

  await steps.next(relayContext);
  await steps.next(relayContext);

  assert.deepEqual(notices(), [limitsWarning('5h', 15)]);
});
