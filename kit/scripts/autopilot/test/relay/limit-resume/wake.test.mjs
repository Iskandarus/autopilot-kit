import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { stoppedByHand } from '../../support/notices.mjs';
import { closing, relayHarness } from '../support.mjs';
import { FIVE_HOUR_RESET, LIMITS, WEEKLY_RESET, afterMargin, cleanLimitFiles, limitFiles, once, readMark, reported, steppedClock, stopWhileWaiting, texts, heldNotice, waits, writeLimits, RESUMING, STOPPED_BY_OWNER } from './support.mjs';

let harness;

afterEach(async () => {
  cleanLimitFiles();
  await harness.service.close();
});

const START = '2026-10-18T12:00:00.000Z';
const FAR = '2026-10-30T00:00:00.000Z';
const stoppedOn = (windows) => ({ closing: closing('stopped', 0), rateLimit: reported(windows) });
const sessionEntries = () => harness.order.filter((entry) => entry.startsWith('session '));

const examples = [
  { key: 'five_hour', label: '5h', reset: FIVE_HOUR_RESET },
  { key: 'seven_day', label: '7d', reset: WEEKLY_RESET },
];

for (const { key, label, reset } of examples) {
  test(`TC-relay-limit-wake-01 a stopped session on a low ${label} limit is followed by the next session at once after the wait, with no owner poll between`, async () => {
    limitFiles();
    harness = await relayHarness({ sessions: [stoppedOn({ [key]: [0.85, reset] }), { closing: closing('nothing_left', 0) }] });
    const resumeAt = afterMargin(reset);
    const clock = steppedClock(START, once(resumeAt, () => writeLimits({ [key]: [10, FAR] })));

    const finished = harness.start(clock);
    await stopWhileWaiting(harness);
    const code = await finished;

    const reason = `plan limits low: ${label} 15% left`;
    const order = harness.order;
    const resumed = order.indexOf('limit_resumed');
    const secondSession = order.indexOf(sessionEntries()[1]);
    assert.equal(code, 0);
    assert.equal(harness.calls().length, 2);
    assert.match(harness.calls()[1].prompt, /^\/autopilot batch=3 continue from the journal /);
    assert.ok(resumed > 0 && secondSession > resumed);
    assert.equal(order.slice(resumed, secondSession).includes('waiting'), false);
    assert.equal(order.slice(0, secondSession).includes('poll'), false);
    assert.deepEqual(texts(harness), [heldNotice(label, 15, reset), RESUMING, STOPPED_BY_OWNER]);
    assert.equal(readMark(harness.stateDir).resumeAt, undefined);
  });
}

test('TC-relay-limit-wake-02 a session cut by a 429 plan limit is followed by a recover session at once after the wait, with no owner poll before it', async () => {
  limitFiles();
  const hit = { exit: 1, apiErrorStatus: 429, rateLimit: reported({ five_hour: [1, FIVE_HOUR_RESET] }, 'rejected', { rateLimitType: 'five_hour', resetsAt: Date.parse(FIVE_HOUR_RESET) / 1000 }) };
  harness = await relayHarness({ sessions: [hit, { closing: closing('nothing_left', 0) }] });
  const clock = steppedClock(START, once(afterMargin(FIVE_HOUR_RESET), () => writeLimits({ five_hour: [10, FAR] })));

  const finished = harness.start(clock);
  await stopWhileWaiting(harness);
  assert.equal(await finished, 0);

  const secondSession = harness.order.indexOf(sessionEntries()[1]);
  assert.equal(harness.calls().length, 2);
  assert.match(harness.calls()[1].prompt, /^\/autopilot recover batch=3 from the journal .+\nThe last session was cut: it exited with code 1/);
  assert.equal(harness.order.slice(0, secondSession).includes('poll'), false);
});

test('TC-relay-limit-wake-05 a stopped session whose limit files hold no figures at the reset stops the relay: notice, no session, no owner poll, a mark without resumeAt', async () => {
  limitFiles();
  harness = await relayHarness({ sessions: [stoppedOn({ five_hour: [0.85, FIVE_HOUR_RESET] }), { closing: closing('nothing_left', 0) }] });
  const clock = steppedClock(START, once(afterMargin(FIVE_HOUR_RESET), () => rmSync(LIMITS, { force: true })));

  assert.equal(await harness.start(clock), 0);

  assert.equal(harness.calls().length, 1);
  assert.equal(harness.counter.polls, 0);
  assert.equal(readMark(harness.stateDir).reason, 'plan limits unknown after the reset');
  assert.equal(readMark(harness.stateDir).resumeAt, undefined);
  assert.deepEqual(texts(harness).slice(1), [stoppedByHand('plan limits unknown after the reset')]);
});

test('TC-relay-limit-wake-06 three stopped sessions in a row on low limits that the relay waited out do not stop it: the fourth session starts', async () => {
  limitFiles();
  const resets = ['2026-10-18T15:00:00.000Z', '2026-10-18T21:00:00.000Z', '2026-10-19T03:00:00.000Z'];
  harness = await relayHarness({ sessions: [...resets.map((reset) => stoppedOn({ five_hour: [0.85, reset] })), { closing: closing('nothing_left', 0) }] });
  const frees = resets.map((reset) => once(afterMargin(reset), () => writeLimits({ five_hour: [10, FAR] })));
  const clock = steppedClock(START, (at) => frees.forEach((free) => free(at)));

  const finished = harness.start(clock);
  await stopWhileWaiting(harness);
  assert.equal(await finished, 0);

  assert.equal(harness.calls().length, 4);
  assert.equal(harness.order.filter((entry) => entry === 'limit_resumed').length, 3);
  assert.equal(harness.counter.polls, 1);
  assert.equal(texts(harness).at(-1), STOPPED_BY_OWNER);
});
