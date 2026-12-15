process.env.TZ = 'Asia/Tashkent';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { processRow, processTable } from '../../lock/process-table.mjs';
import { heldAt, stoppedByHand, tashkentTime } from '../../support/notices.mjs';
import { closing, relayHarness } from '../support.mjs';
import { FIVE_HOUR_RESET, RESUMING, STOPPED_BY_OWNER, WEEKLY_RESET, afterMargin, cleanLimitFiles, limitFiles, once, readMark, reported, steppedClock, stopWhileWaiting, texts, waits, writeLimits, writeMark } from './support.mjs';

let harness;

afterEach(async () => {
  cleanLimitFiles();
  await harness.service.close();
});

const PENDING = '2026-10-18T15:05:00.000Z';
const NEXT_RESET = '2026-10-30T00:00:00.000Z';
const idle = () => ({ closing: closing('nothing_left', 0) });

function lockOf(pid) {
  mkdirSync(harness.stateDir, { recursive: true });
  writeFileSync(join(harness.stateDir, 'lock.json'), JSON.stringify({ holder: 'relay', pid, at: '2026-10-18T12:00:00.000Z' }));
}

const goneRelay = () => spawnSync(process.execPath, ['-e', '']).pid;

test('TC-relay-limit-resume-04 a second relay started while the first holds the lock logs locked and exits 0 without a word', async () => {
  harness = await relayHarness({ sessions: [idle()] });
  writeMark(harness.stateDir, { resumeAt: Date.parse(PENDING) });
  lockOf(process.ppid);
  const clock = steppedClock('2026-10-18T12:30:00.000Z');
  const processes = processTable([processRow(process.ppid, '2026-10-18T11:59:00.000Z')]);

  assert.equal(await harness.start({ ...clock, processes }), 0);

  assert.ok(harness.order.includes('locked'));
  assert.equal(harness.order.includes('held'), false);
  assert.deepEqual(texts(harness), []);
  assert.equal(clock.sleeps.length, 0);
  assert.equal(harness.calls().length, 0);
});

test('TC-relay-limit-resume-04 a relay started after the first is gone waits for the rest of the pending wait, never starts early, then checks the limits and starts one session', async () => {
  limitFiles();
  harness = await relayHarness({ sessions: [idle()] });
  writeMark(harness.stateDir, { resumeAt: Date.parse(PENDING) });
  lockOf(goneRelay());
  const callsWhileWaiting = [];
  const clock = steppedClock('2026-10-18T12:30:00.000Z', (at) => {
    callsWhileWaiting.push(harness.calls().length);
    once(Date.parse(PENDING), () => writeLimits({ five_hour: [10, NEXT_RESET] }))(at);
  });

  const finished = harness.start(clock);
  await stopWhileWaiting(harness);
  assert.equal(await finished, 0);

  assert.equal(harness.order.includes('held'), false);
  assert.ok(callsWhileWaiting.length > 0 && callsWhileWaiting.every((count) => count === 0));
  assert.ok(clock.sleeps.every((at) => at <= Date.parse(PENDING)));
  assert.equal(harness.calls().length, 1);
  assert.deepEqual(texts(harness), [RESUMING, STOPPED_BY_OWNER]);
});

test('TC-relay-limit-resume-04 a relay started after the resume time with the figures high starts a session at once', async () => {
  limitFiles();
  harness = await relayHarness({ sessions: [idle()] });
  writeMark(harness.stateDir, { resumeAt: Date.parse(PENDING) });
  writeLimits({ five_hour: [10, NEXT_RESET] });
  const clock = steppedClock('2026-10-18T15:10:00.000Z');

  const finished = harness.start(clock);
  await stopWhileWaiting(harness);
  assert.equal(await finished, 0);

  assert.equal(clock.sleeps.length, 0);
  assert.equal(harness.calls().length, 1);
  assert.deepEqual(texts(harness), [RESUMING, STOPPED_BY_OWNER]);
});

const rejected = (windows, reset) => ({ exit: 1, apiErrorStatus: 429, rateLimit: reported(windows, 'rejected', { rateLimitType: 'five_hour', resetsAt: Date.parse(reset) / 1000 }) });

test('TC-relay-limit-resume-05 a session that hit the 5-hour limit waits as a low limit does and its next session is a recovery', async () => {
  limitFiles();
  harness = await relayHarness({ sessions: [rejected({ five_hour: [1, FIVE_HOUR_RESET] }, FIVE_HOUR_RESET), idle()] });
  const clock = steppedClock('2026-10-18T12:00:00.000Z', once(afterMargin(FIVE_HOUR_RESET), () => writeLimits({ five_hour: [10, NEXT_RESET] })));

  const finished = harness.start(clock);
  await stopWhileWaiting(harness);
  assert.equal(await finished, 0);

  const reason = 'plan limit reached: 5h, resets at 2026-10-18 20:00 (2026-10-18T15:00:00.000Z)';
  assert.deepEqual(texts(harness), [waits(reason, tashkentTime(new Date(afterMargin(FIVE_HOUR_RESET)).toISOString())), RESUMING, STOPPED_BY_OWNER]);
  assert.equal(harness.calls().length, 2);
  assert.match(harness.calls()[1].prompt, /^\/autopilot recover batch=3 from the journal .+\nThe last session was cut: it exited with code 1/);
});

test('TC-relay-limit-resume-05 a 429 with no reset time leaves a mark without resumeAt, waits for nothing and says why', async () => {
  harness = await relayHarness({ sessions: [{ exit: 1, apiErrorStatus: 429 }, idle()] });
  const clock = steppedClock('2026-10-18T12:00:00.000Z');

  assert.equal(await harness.start(clock), 0);

  assert.equal(clock.sleeps.length, 0);
  assert.equal(harness.calls().length, 1);
  assert.equal(readMark(harness.stateDir).resumeAt, undefined);
  assert.deepEqual(texts(harness), [stoppedByHand('plan limit reached: unknown')]);
});

test('TC-relay-limit-resume-05 with both windows low the wait runs to the later reset', async () => {
  limitFiles();
  const windows = { five_hour: [1, FIVE_HOUR_RESET], seven_day: [0.9, WEEKLY_RESET] };
  harness = await relayHarness({ sessions: [rejected(windows, FIVE_HOUR_RESET), idle()] });
  const seen = {};
  const clock = steppedClock('2026-10-18T12:00:00.000Z', (at, count) => {
    if (count === 1) seen.mark = readMark(harness.stateDir);
    if (count === 2) harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  });

  assert.equal(await harness.start(clock), 0);

  assert.equal(seen.mark.resumeAt, afterMargin(WEEKLY_RESET));
  assert.equal(harness.calls().length, 1);
});

for (const [name, mark] of [['an old mark without resumeAt', {}], ['a mark whose resumeAt is not a number', { resumeAt: PENDING }]]) {
  test(`TC-relay-limit-resume-06 ${name} holds the relay as before: held, one notice, exit 0`, async () => {
    harness = await relayHarness({ sessions: [idle()] });
    writeMark(harness.stateDir, mark);
    const clock = steppedClock('2026-10-18T16:00:00.000Z');

    assert.equal(await harness.start(clock), 0);
    assert.equal(await harness.start(clock), 0);

    assert.equal(harness.order.filter((entry) => entry === 'held').length, 2);
    assert.equal(texts(harness).length, 1);
    assert.deepEqual(texts(harness), [heldAt('plan limits low: 5h 15% left', '18.10 17:00')]);
    assert.equal(clock.sleeps.length, 0);
    assert.equal(harness.calls().length, 0);
  });
}

test('TC-relay-limit-resume-06 a relay that restarts into a wait left by a cut session starts with the recover prompt', async () => {
  limitFiles();
  harness = await relayHarness({ sessions: [idle()] });
  writeMark(harness.stateDir, { resumeAt: Date.parse(PENDING), cut: 'it exited with code 1' });
  const clock = steppedClock('2026-10-18T12:30:00.000Z', once(Date.parse(PENDING), () => writeLimits({ five_hour: [10, NEXT_RESET] })));

  const finished = harness.start(clock);
  await stopWhileWaiting(harness);
  assert.equal(await finished, 0);

  assert.match(harness.calls()[0].prompt, /^\/autopilot recover batch=3 from the journal .+\nThe last session was cut: it exited with code 1/);
});

test('TC-relay-limit-resume-06 --resume during a pending wait clears it and starts at once', async () => {
  harness = await relayHarness({ sessions: [idle()] });
  writeMark(harness.stateDir, { resumeAt: Date.parse(PENDING) });
  const clock = steppedClock('2026-10-18T12:30:00.000Z');

  const finished = harness.start({ ...clock, resume: true });
  await stopWhileWaiting(harness);
  assert.equal(await finished, 0);

  assert.equal(clock.sleeps.length, 0);
  assert.equal(harness.calls().length, 1);
  assert.equal(readMark(harness.stateDir).resumeAt, undefined);
});
