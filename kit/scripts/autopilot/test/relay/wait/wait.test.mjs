import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { POLL_MS } from '../../../relay/session/interactive.mjs';
import { idleClock } from '../idle/clock.mjs';
import { drive } from '../interactive/fake-window.mjs';
import { CASE_TIMEOUT_MS, NO_PROGRESS_MS, SECOND, UNTIL_STEP_MS, until } from './wait.mjs';

const wallClock = () => {
  let at = 0;
  return { now: () => at, sleep: async (ms = UNTIL_STEP_MS) => { at += ms; } };
};

test('TC-relay-tests-under-load-01 until and drive wait 45 s of fake wall time while the progress signal keeps changing', async () => {
  const waiting = wallClock();
  let steps = 0;
  const progress = () => { steps += 1; return String(steps); };
  await assert.doesNotReject(until(() => waiting.now() >= 45 * SECOND, 'the file', { now: waiting.now, sleep: waiting.sleep, progress, bound: 20 * SECOND }));

  const driving = wallClock();
  const clock = idleClock();
  const finished = new Promise((resolve) => {
    const poll = () => (driving.now() >= 45 * SECOND ? resolve('finished') : clock.setTimer(poll, POLL_MS));
    poll();
  });
  let ticks = 0;
  const growing = () => { ticks += 1; return String(ticks); };

  assert.equal(await drive(clock, finished, { now: driving.now, sleep: () => driving.sleep(100), progress: growing, bound: 20 * SECOND }), 'finished');
  assert.ok(driving.now() >= 45 * SECOND);
});

test('TC-relay-tests-under-load-02 until rejects naming what it waited for once the bound passes with no progress', async () => {
  const waiting = wallClock();

  await assert.rejects(until(() => false, 'the relay waiting', { now: waiting.now, sleep: waiting.sleep, progress: () => 'same', bound: 300 }), { message: 'Timed out waiting for the relay waiting.' });
  assert.ok(waiting.now() > 300 && waiting.now() <= 320, `gave up at ${waiting.now()} ms of fake time`);
});

test('TC-relay-tests-under-load-02 drive rejects naming the bound and the polls once the bound passes with no progress', async () => {
  const waiting = wallClock();
  const clock = idleClock();
  const poll = () => { clock.setTimer(poll, POLL_MS); };
  poll();

  await assert.rejects(drive(clock, new Promise(() => {}), { now: waiting.now, sleep: () => waiting.sleep(10), progress: () => 'same', bound: 300 }), /^Error: The relay did not finish within 0\.3 s of real time, after [1-9]\d* polls of its session clock\.$/);
});

test('TC-relay-tests-under-load-05 until returns at once, within 50 ms of fake time, when the event is already there', async () => {
  const waiting = wallClock();

  await until(() => true, 'the event', { now: waiting.now, sleep: waiting.sleep, progress: () => 'same' });

  assert.equal(waiting.now(), 0);
});

test('TC-relay-tests-under-load-05 until polls every 10 ms and returns at the first poll after the event', async () => {
  const waiting = wallClock();

  await until(() => waiting.now() >= 25, 'the event', { now: waiting.now, sleep: waiting.sleep, progress: () => 'same', bound: 300 });

  assert.equal(waiting.now(), 30);
});

test('the case timeout stays above the no-progress bound', () => {
  assert.ok(CASE_TIMEOUT_MS > NO_PROGRESS_MS);
});
