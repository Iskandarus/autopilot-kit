import { HOME } from '../../support/sandbox.mjs';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RESUMING, STOPPED_BY_OWNER, heldByLimits, resetAt } from '../../support/notices.mjs';
import { closing, relayHarness } from '../support.mjs';
import { LIMITS, START, WEEKLY_RESET, afterMargin, cleanLimitFiles, limitFiles, once, readMark, reported, seconds, steppedClock, stopWhileWaiting, texts, writeLimits } from '../limit-resume/support.mjs';

let harness;

afterEach(async () => {
  cleanLimitFiles();
  await harness.service.close();
});

const SOON = '2026-10-18T13:30:00.000Z';
const idle = () => ({ closing: closing('nothing_left', 0) });
const figures = (left5h) => heldByLimits([['5h', left5h, resetAt(SOON, START)], ['7d', 60, resetAt(WEEKLY_RESET, START)]]);

test('TC-limits-ask-02 a start with no terminal and 5h low spawns nothing, sends one notice with both windows, sleeps to the reset plus the margin and then starts one session', async () => {
  limitFiles();
  writeLimits({ five_hour: [85, SOON], seven_day: [40, WEEKLY_RESET] });
  harness = await relayHarness({ sessions: [idle(), idle()] });
  const seen = {};
  const clock = steppedClock(START, once(afterMargin(SOON), () => {
    seen.calls = harness.calls().length;
    seen.notices = texts(harness);
    seen.mark = readMark(harness.stateDir);
  }));

  const finished = harness.start(clock);
  await stopWhileWaiting(harness);
  assert.equal(await finished, 0);

  assert.equal(seen.calls, 0);
  assert.deepEqual(seen.notices, [figures(15)]);
  assert.equal(seen.mark.resumeAt, afterMargin(SOON));
  assert.equal(clock.sleeps.at(-1), afterMargin(SOON));
  assert.equal(harness.calls().length, 1);
  assert.deepEqual(texts(harness), [figures(15), RESUMING, STOPPED_BY_OWNER]);
});

test('TC-limits-ask-02 a window that fell low during session 1 means session 2 is not spawned, with one notice', async () => {
  limitFiles();
  harness = await relayHarness({ sessions: [{ closing: closing('batch_done', 1), rateLimit: reported({ five_hour: [0.85, SOON], seven_day: [0.4, WEEKLY_RESET] }) }, idle()] });
  const clock = steppedClock(START, (at, count) => {
    if (count === 2) harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  });

  assert.equal(await harness.start(clock), 0);

  assert.equal(harness.calls().length, 1);
  assert.deepEqual(texts(harness), [figures(15), STOPPED_BY_OWNER]);
});

const unheld = {
  'no limits file': () => rmSync(LIMITS, { force: true }),
  'a malformed limits file': () => writeFileSync(LIMITS, '{not json'),
  'only 7d known and above the threshold': () => writeLimits({ seven_day: [40, WEEKLY_RESET] }),
};

for (const [name, arrange] of Object.entries(unheld)) {
  test(`TC-limits-ask-02 with ${name} nothing is held and a session starts`, async () => {
    limitFiles();
    harness = await relayHarness({ sessions: [idle()] });
    arrange();
    const clock = steppedClock(START);

    const finished = harness.start(clock);
    await stopWhileWaiting(harness);
    assert.equal(await finished, 0);

    assert.equal(harness.calls().length, 1);
    assert.equal(clock.sleeps.length, 0);
    assert.deepEqual(texts(harness), [STOPPED_BY_OWNER]);
  });
}

test('TC-limits-ask-02 a limits file over 30 minutes old with 5h low and not yet reset still holds the start until the reset', async () => {
  limitFiles();
  harness = await relayHarness({ sessions: [idle()] });
  const rateLimits = { five_hour: { used_percentage: 85, resets_at: seconds(SOON) } };
  writeFileSync(LIMITS, JSON.stringify({ at: Date.now() - 3 * 60 * 60 * 1000, rateLimits }));
  const seen = {};
  const clock = steppedClock(START, once(afterMargin(SOON), () => { seen.calls = harness.calls().length; }));

  const finished = harness.start(clock);
  await stopWhileWaiting(harness);
  assert.equal(await finished, 0);

  assert.equal(seen.calls, 0);
  assert.equal(harness.calls().length, 1);
  assert.equal(existsSync(join(harness.stateDir, 'relay-stopped.json')), true);
});
