process.env.TZ = 'Asia/Tashkent';
import '../../support/sandbox.mjs';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { resetAtText } from '../../../parallel/graphql-limit/local-time.mjs';
import { limitHitReason } from '../../../relay/session/limits.mjs';
import { stopNotice } from '../../../relay/stop/limit-wait.mjs';
import { heldAt, stillWaits, stoppedUntil } from '../../support/notices.mjs';
import { closing, relayHarness } from '../support.mjs';
import { START, FIVE_HOUR_RESET, afterMargin, cleanLimitFiles, limitFiles, once, readMark, reported, steppedClock, stopWhileWaiting, texts, writeLimits, writeMark } from '../limit-resume/support.mjs';

let harness;

afterEach(async () => {
  cleanLimitFiles();
  await harness?.service.close();
  harness = null;
});

const LATER = '2026-10-18T22:28:00.000Z';

test('TC-reset-times-local-01 the plan-limit stop reason names the reset in local time with the ISO in brackets', () => {
  assert.equal(limitHitReason({ window: '5h', resetsAt: '2026-10-18T14:00:00.000Z' }), 'plan limit reached: 5h, resets at 2026-10-18 19:00 (2026-10-18T14:00:00.000Z)');
  assert.equal(limitHitReason({ window: '5h', resetsAt: '2026-10-18T22:30:00.000Z' }), 'plan limit reached: 5h, resets at 2026-10-19 03:30 (2026-10-18T22:30:00.000Z)');
  assert.equal(limitHitReason({ window: 'unknown', resetsAt: null }), 'plan limit reached: unknown');
});

test('TC-reset-times-local-03 a reset value that is not a date is shown as it is, and a half-hour zone shows its half hour', () => {
  assert.equal(resetAtText('soon'), 'soon');
  assert.doesNotMatch(limitHitReason({ window: '5h', resetsAt: 'soon' }), /NaN/);
  process.env.TZ = 'Asia/Kolkata';
  try {
    assert.equal(resetAtText('2026-10-18T14:00:00.000Z'), '2026-10-18 19:30 (2026-10-18T14:00:00.000Z)');
  } finally {
    process.env.TZ = 'Asia/Tashkent';
  }
});

test('TC-reset-times-local-04 the stop notice names the time the relay starts again in local time', () => {
  const notice = stopNotice({ reason: 'r', resumeAt: Date.parse('2026-10-18T14:02:00.000Z') });

  assert.equal(notice, stoppedUntil('r', '18.10 19:02'));
});

test('TC-reset-times-local-04 a wait that goes on until a later reset says so in local time and the relay goes on', async () => {
  limitFiles();
  harness = await relayHarness({ sessions: [{ closing: closing('batch_done', 1), rateLimit: reported({ five_hour: [0.85, FIVE_HOUR_RESET] }) }, { closing: closing('nothing_left', 0) }] });
  const clock = steppedClock(START, once(afterMargin(FIVE_HOUR_RESET), () => writeLimits({ five_hour: [90, LATER] })));
  const logged = [];
  const finished = harness.start({ ...clock, log: (entry) => { logged.push(entry); harness.order.push(entry.session ? `${entry.event} ${entry.session}` : entry.event); } });
  await stopWhileWaiting(harness);
  assert.equal(await finished, 0);

  assert.ok(texts(harness).includes(stillWaits('plan limits low: 5h 10% left', '19.10 03:30')));
  assert.ok(logged.some((entry) => entry.event === 'limit_wait' && entry.resumeAt === '2026-10-18T22:30:00.000Z'));
});

test('TC-reset-times-local-04 a start over a mark names the time of the stop in local time, and a time that is not a date as it is', async () => {
  harness = await relayHarness({ sessions: [{ closing: closing('nothing_left', 0) }] });
  writeMark(harness.stateDir, { at: '2026-10-18T12:00:00.000Z' });
  await harness.start(steppedClock(START));
  assert.deepEqual(texts(harness), [heldAt('plan limits low: 5h 15% left', '18.10 17:00')]);
  assert.equal(readMark(harness.stateDir).at, '2026-10-18T12:00:00.000Z');

  writeMark(harness.stateDir, { at: 'soon', told: false });
  await harness.start(steppedClock(START));
  assert.equal(texts(harness).at(-1), heldAt('plan limits low: 5h 15% left', 'soon'));
});
