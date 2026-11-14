import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { closing, relayHarness } from '../support.mjs';
import { FIVE_HOUR_RESET, RESUMING, STOPPED_BY_OWNER, WEEKLY_RESET, afterMargin, cleanLimitFiles, limitFiles, once, readMark, reported, steppedClock, stopWhileWaiting, texts, heldNotice, waits, writeLimits } from './support.mjs';

let harness;

afterEach(async () => {
  cleanLimitFiles();
  await harness.service.close();
});

const examples = [
  { window: '5-hour', key: 'five_hour', label: '5h', reset: FIVE_HOUR_RESET },
  { window: 'weekly', key: 'seven_day', label: '7d', reset: WEEKLY_RESET },
];

for (const { window, key, label, reset } of examples) {
  test(`TC-relay-limit-resume-01 a stop on a low ${window} limit waits for the reset plus 2 minutes, tells the owner twice and starts the next session`, async () => {
    limitFiles();
    harness = await relayHarness({ sessions: [{ closing: closing('batch_done', 1), rateLimit: reported({ [key]: [0.85, reset] }) }, { closing: closing('nothing_left', 0) }] });
    const resumeAt = afterMargin(reset);
    const seen = {};
    const clock = steppedClock('2026-10-18T12:00:00.000Z', once(resumeAt, () => {
      seen.mark = readMark(harness.stateDir);
      seen.calls = harness.calls().length;
      seen.notices = texts(harness);
      writeLimits({ [key]: [10, '2026-10-30T00:00:00.000Z'] });
    }));

    const finished = harness.start(clock);
    await stopWhileWaiting(harness);
    const code = await finished;

    const reason = `plan limits low: ${label} 15% left`;
    const resumeIso = new Date(resumeAt).toISOString();
    assert.equal(code, 0);
    assert.equal(seen.mark.resumeAt, resumeAt);
    assert.equal(seen.mark.reason, reason);
    assert.equal(seen.calls, 1);
    assert.deepEqual(seen.notices, [heldNotice(label, 15, reset)]);
    assert.ok(clock.sleeps.every((at) => at <= resumeAt));
    assert.equal(harness.calls().length, 2);
    assert.match(harness.calls()[1].prompt, /^\/autopilot batch=3 continue from the journal /);
    assert.deepEqual(texts(harness), [heldNotice(label, 15, reset), RESUMING, STOPPED_BY_OWNER]);
    assert.equal(readMark(harness.stateDir).resumeAt, undefined);
  });
}
