process.env.TZ = 'Asia/Tashkent';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { requestStop } from '../../../service/state.mjs';
import { LIMITS } from './support.mjs';
import { heldPattern, stillWaits, stopped, stoppedByHand, tashkentTime } from '../../support/notices.mjs';
import { closing, relayHarness } from '../support.mjs';
import { FIVE_HOUR_RESET, RESUMING, STOPPED_BY_OWNER, afterMargin, cleanLimitFiles, limitFiles, once, readMark, reported, steppedClock, stopWhileWaiting, texts, heldNotice, waits, writeLimits } from './support.mjs';

let harness;

afterEach(async () => {
  cleanLimitFiles();
  await harness.service.close();
});

const REASON = 'plan limits low: 5h 15% left';
const lowSession = () => ({ closing: closing('batch_done', 1), rateLimit: reported({ five_hour: [0.85, FIVE_HOUR_RESET] }) });
const RESUME_AT = afterMargin(FIVE_HOUR_RESET);
const START = '2026-10-18T12:00:00.000Z';

async function heldOnRestart() {
  const before = texts(harness).length;
  assert.equal(await harness.start(steppedClock(START)), 0);
  assert.equal(await harness.start(steppedClock(START)), 0);
  return texts(harness).slice(before);
}

for (const how of ['event', 'file']) {
  test(`TC-relay-limit-resume-02 a stop by the owner as a ${how} while the limits are low starts nothing, leaves no resumeAt and holds the relay`, async () => {
    limitFiles();
    writeLimits({ five_hour: [85, FIVE_HOUR_RESET] });
    harness = await relayHarness({ sessions: [lowSession(), { closing: closing('batch_done', 1) }] });
    if (how === 'event') harness.service.addEvent('stop', { data: { mode: 'graceful' } });
    else requestStop(harness.stateDir, 'graceful');
    const clock = steppedClock(START);

    assert.equal(await harness.start(clock), 0);

    assert.equal(clock.sleeps.length, 0);
    assert.equal(harness.calls().length, 0);
    assert.equal(readMark(harness.stateDir).resumeAt, undefined);
    assert.deepEqual(texts(harness), [STOPPED_BY_OWNER]);
    const held = await heldOnRestart();
    assert.equal(held.length, 1);
    assert.match(held[0], heldPattern('stop requested'));
    assert.equal(harness.calls().length, 0);
  });
}

test('TC-relay-limit-resume-02 a stop that arrives during the wait cancels it: no session, no resumeAt, held until --resume', async () => {
  limitFiles();
  harness = await relayHarness({ sessions: [lowSession(), { closing: closing('batch_done', 1) }] });
  const clock = steppedClock(START, (at, count) => {
    if (count === 2) harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  });

  assert.equal(await harness.start(clock), 0);

  assert.equal(clock.sleeps.length, 2);
  assert.ok(clock.sleeps.at(-1) < RESUME_AT);
  assert.equal(harness.calls().length, 1);
  assert.equal(readMark(harness.stateDir).resumeAt, undefined);
  assert.deepEqual(texts(harness), [heldNotice('5h', 15, FIVE_HOUR_RESET), STOPPED_BY_OWNER]);
  assert.equal((await heldOnRestart()).length, 1);
  assert.equal(harness.calls().length, 1);
});

test('TC-relay-limit-resume-02 three empty sessions leave no mark and no wait, as before', async () => {
  harness = await relayHarness({ sessions: [{ closing: closing('batch_done', 0) }, { closing: closing('batch_done', 0) }, { closing: closing('batch_done', 0) }] });
  const clock = steppedClock(START);

  assert.equal(await harness.start(clock), 0);

  assert.equal(clock.sleeps.length, 0);
  assert.equal(readMark(harness.stateDir), null);
  assert.deepEqual(texts(harness), [stopped('three sessions in a row handed nothing to the owner')]);
});

test('TC-relay-limit-resume-03 limits still low after the reset with a later reset wait again with one more notice, then resume once that reset has passed, without a loop', async () => {
  limitFiles();
  harness = await relayHarness({ sessions: [lowSession(), { closing: closing('nothing_left', 0) }] });
  const second = afterMargin('2026-10-18T20:00:00.000Z');
  const clock = steppedClock(START, once(RESUME_AT, () => writeLimits({ five_hour: [90, '2026-10-18T20:00:00.000Z'] })));
  const finished = harness.start(clock);
  await stopWhileWaiting(harness);

  assert.equal(await finished, 0);

  assert.equal(harness.calls().length, 2);
  assert.ok(clock.sleeps.length <= 12);
  assert.equal(clock.sleeps.at(-1), second);
  assert.equal(readMark(harness.stateDir).resumeAt, undefined);
  assert.deepEqual(texts(harness), [
    heldNotice('5h', 15, FIVE_HOUR_RESET),
    stillWaits('plan limits low: 5h 10% left', tashkentTime(new Date(second).toISOString())),
    RESUMING,
    STOPPED_BY_OWNER,
  ]);
});

const unknowns = {
  missing: () => rmSync(LIMITS, { force: true }),
  unreadable: () => writeFileSync(LIMITS, '{not json'),
};

for (const [name, spoil] of Object.entries(unknowns)) {
  test(`TC-relay-limit-resume-03 limits that are ${name} after the reset stop the relay with a mark and a notice, and start no session`, async () => {
    limitFiles();
    harness = await relayHarness({ sessions: [lowSession(), { closing: closing('batch_done', 1) }] });
    const clock = steppedClock(START, once(RESUME_AT, spoil));

    assert.equal(await harness.start(clock), 0);

    assert.equal(harness.calls().length, 1);
    assert.ok(clock.sleeps.length <= 4);
    assert.equal(readMark(harness.stateDir).reason, 'plan limits unknown after the reset');
    assert.equal(readMark(harness.stateDir).resumeAt, undefined);
    assert.deepEqual(texts(harness).slice(1), [stoppedByHand('plan limits unknown after the reset')]);
    assert.equal(texts(harness).includes(RESUMING), false);
  });
}

test('TC-relay-limit-resume-03 a window whose reset time has passed counts as free: the relay resumes and starts the next session', async () => {
  limitFiles();
  harness = await relayHarness({ sessions: [lowSession(), { closing: closing('nothing_left', 0) }] });
  const clock = steppedClock(START, once(RESUME_AT, () => writeLimits({ five_hour: [85, FIVE_HOUR_RESET] })));
  const finished = harness.start(clock);
  await stopWhileWaiting(harness);

  assert.equal(await finished, 0);

  assert.equal(harness.calls().length, 2);
  assert.deepEqual(texts(harness), [heldNotice('5h', 15, FIVE_HOUR_RESET), RESUMING, STOPPED_BY_OWNER]);
  assert.equal(readMark(harness.stateDir).resumeAt, undefined);
});

test('TC-relay-limit-resume-03 with the default poll step every sleep of a long wait is at most 30 seconds', async () => {
  limitFiles();
  harness = await relayHarness({ sessions: [lowSession(), { closing: closing('nothing_left', 0) }] });
  const clock = steppedClock(START, once(RESUME_AT, () => writeLimits({ five_hour: [10, '2026-10-30T00:00:00.000Z'] })));
  const finished = harness.start({ ...clock, limitPollMs: undefined });
  await stopWhileWaiting(harness);

  assert.equal(await finished, 0);

  const steps = clock.sleeps.map((at, index) => at - (index === 0 ? Date.parse(START) : clock.sleeps[index - 1]));
  assert.ok(steps.length > 100);
  assert.ok(steps.every((ms) => ms <= 30000));
});
