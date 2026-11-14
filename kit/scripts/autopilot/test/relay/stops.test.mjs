import { HOME } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { MARKER_FILE } from '../../relay/stop/marker.mjs';
import { RESUMING, STOPPED_BY_OWNER, heldByLimits, heldPattern, maskResets, stopped, stoppedUntil } from '../support/notices.mjs';
import { steppedClock } from './limit-resume/support.mjs';
import { closing, relayHarness, until } from './support.mjs';

const LIMITS = join(HOME, '.claude', 'autopilot-limits.json');
const THRESHOLDS = join(HOME, '.claude', 'autopilot-thresholds.json');

let harness;

afterEach(async () => {
  rmSync(LIMITS, { force: true });
  rmSync(THRESHOLDS, { force: true });
  await harness.service.close();
});

const empty = () => ({ closing: closing('nothing_left', 0) });

const noticeTexts = () => harness.service.state.notices.map(({ text }) => maskResets(text.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z(?=[^Z]*$)/, '<time>')));
const WAITS = (left) => heldByLimits([['5h', left]]);
const STOPPED = STOPPED_BY_OWNER;

function lowLimits(at = Date.now()) {
  writeFileSync(THRESHOLDS, JSON.stringify({ '5h': 20, '7d': 20 }));
  writeFileSync(LIMITS, JSON.stringify({ at, rateLimits: { five_hour: { used_percentage: 95, resets_at: Math.floor(Date.now() / 1000) + 3600 } } }));
}

async function wakeWhileWaiting(polls, act) {
  await until(() => harness.counter.polls === polls, `long poll ${polls}`);
  act();
}

const examples = [
  {
    name: 'the service delivers a stop event',
    sessions: [empty()],
    act: async () => wakeWhileWaiting(1, () => harness.service.addEvent('stop', { data: { mode: 'graceful' } })),
    reason: 'stop requested',
    notices: [STOPPED],
    sessionsRun: 1,
    acked: ['stop'],
    marked: true,
  },
  {
    name: 'the plan limits show 5% left of the 5-hour window',
    sessions: [empty()],
    act: async () => {
      await wakeWhileWaiting(1, () => {
        lowLimits();
        harness.service.addEvent('note', { data: { text: 'Hello.' } });
      });
      await wakeWhileWaiting(2, () => harness.service.addEvent('stop', { data: { mode: 'graceful' } }));
    },
    reason: 'plan limits low: 5h 5% left',
    notices: [WAITS(5), RESUMING, STOPPED],
    sessionsRun: 2,
    acked: ['stop'],
    marked: true,
  },
  {
    name: 'three sessions in a row close with handedOver 0',
    sessions: [empty(), empty(), empty()],
    act: async () => {
      await wakeWhileWaiting(1, () => harness.service.addEvent('note', { data: { text: 'One.' } }));
      await wakeWhileWaiting(2, () => harness.service.addEvent('note', { data: { text: 'Two.' } }));
    },
    reason: 'three sessions in a row handed nothing to the owner',
    notices: [stopped('three sessions in a row handed nothing to the owner')],
    sessionsRun: 3,
    acked: [],
    marked: false,
  },
];

for (const example of examples) {
  test(`TC-batch-sessions-06 when ${example.name} the relay starts no further session, exits 0 and tells the owner once why`, async () => {
    harness = await relayHarness({ sessions: [...example.sessions, empty(), empty()] });
    const finished = harness.start();

    await example.act();
    const code = await finished;

    assert.equal(code, 0);
    assert.equal(harness.calls().length, example.sessionsRun);
    assert.deepEqual(noticeTexts(), example.notices);
    assert.deepEqual(harness.service.state.events.filter((event) => event.acked).map(({ kind }) => kind), example.acked);
    assert.equal(existsSync(join(harness.stateDir, MARKER_FILE)), example.marked);
  });
}

test('TC-batch-sessions-06 low limits a session reported an hour ago stop the relay while their window has not reset, and it starts again once the window has', async () => {
  harness = await relayHarness({ sessions: [empty()] });
  lowLimits(Date.now() - 60 * 60 * 1000);
  const finished = harness.start();

  await wakeWhileWaiting(1, () => harness.service.addEvent('stop', { data: { mode: 'graceful' } }));
  const code = await finished;

  assert.equal(code, 0);
  assert.equal(harness.calls().length, 1);
  assert.deepEqual(noticeTexts(), [WAITS(5), RESUMING, STOPPED]);
});

const resetsIn = (hours) => Math.floor(Date.now() / 1000) + hours * 3600;
const windows = (fiveHour, sevenDay) => ({ five_hour: { utilization: fiveHour, resetsAt: resetsIn(2) }, seven_day: { utilization: sevenDay, resetsAt: resetsIn(90) } });

test('TC-batch-sessions-06 the limits a session reports in its stream are saved for the steps, and low ones stop the relay before it waits', async () => {
  harness = await relayHarness({ sessions: [{ closing: closing('nothing_left', 0), rateLimit: { status: 'allowed_warning', unifiedWindows: windows(0.95, 0.4) } }, empty()] });

  const finished = harness.start();
  await wakeWhileWaiting(1, () => harness.service.addEvent('stop', { data: { mode: 'graceful' } }));
  const code = await finished;

  assert.equal(code, 0);
  assert.equal(harness.calls().length, 1);
  assert.deepEqual(noticeTexts(), [heldByLimits([['5h', 5], ['7d', 60]]), RESUMING, STOPPED]);
  const saved = JSON.parse(readFileSync(LIMITS, 'utf8')).rateLimits;
  assert.deepEqual([Math.round(saved.five_hour.used_percentage), Math.round(saved.seven_day.used_percentage)], [95, 40]);
});

test('TC-batch-sessions-06 a session that failed on a plan limit is a stop on low limits that names the window and its reset', async () => {
  const resetsAt = resetsIn(3);
  const rateLimit = { status: 'rejected', rateLimitType: 'five_hour', resetsAt, unifiedWindows: windows(1, 0.5) };
  harness = await relayHarness({ sessions: [{ exit: 1, apiErrorStatus: 429, rateLimit }, empty()] });

  const finished = harness.start();
  await wakeWhileWaiting(1, () => harness.service.addEvent('stop', { data: { mode: 'graceful' } }));
  const code = await finished;

  assert.equal(code, 0);
  assert.equal(harness.calls().length, 2);
  assert.deepEqual(noticeTexts(), [stoppedUntil(`plan limit reached: 5h, resets at ${new Date(resetsAt * 1000).toISOString()}`, '<time>'), RESUMING, STOPPED]);
});

test('TC-batch-sessions-06 a session that handed over 1 after two empty ones resets the count', async () => {
  harness = await relayHarness({ sessions: [empty(), empty(), { closing: closing('nothing_left', 1) }, empty(), empty(), empty()] });
  const finished = harness.start();

  for (let poll = 1; poll <= 5; poll += 1) {
    await wakeWhileWaiting(poll, () => harness.service.addEvent(poll === 5 ? 'stop' : 'note', { data: { text: `${poll}.`, mode: 'graceful' } }));
  }
  const code = await finished;

  assert.equal(code, 0);
  assert.equal(harness.calls().length, 5);
  assert.deepEqual(harness.service.state.notices.map(({ text }) => text), [STOPPED]);
});

test('TC-batch-sessions-06 a relay started after a stop without --resume tells the owner once and exits 0, and --resume clears the mark', async () => {
  harness = await relayHarness({ sessions: [empty(), empty()] });
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  assert.equal(await harness.start(), 0);
  const notices = () => harness.service.state.notices.map(({ text }) => text);

  assert.equal(await harness.start(), 0);
  assert.equal(await harness.start(), 0);

  assert.equal(harness.calls().length, 0);
  assert.equal(notices().length, 2);
  assert.match(notices()[1], heldPattern('stop requested'));
  const resumed = harness.start({ resume: true });
  await until(() => harness.counter.polls === 1, 'the resumed relay waiting');
  assert.equal(existsSync(join(harness.stateDir, MARKER_FILE)), false);
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  assert.equal(await resumed, 0);
  assert.equal(harness.calls().length, 1);
});

test('TC-batch-sessions-06 a held relay whose notice did not reach the owner tells them on its next start', async () => {
  harness = await relayHarness({ sessions: [empty()] });
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  assert.equal(await harness.start(), 0);
  harness.service.state.noticesRoute = false;

  assert.equal(await harness.start(), 0);
  harness.service.state.noticesRoute = true;
  assert.equal(await harness.start(), 0);
  assert.equal(await harness.start(), 0);

  const held = harness.service.state.notices.map(({ text }) => text).filter((text) => heldPattern('stop requested').test(text));
  assert.equal(held.length, 1);
  assert.equal(JSON.parse(readFileSync(join(harness.stateDir, MARKER_FILE), 'utf8')).told, true);
});

test('TC-batch-sessions-06 a relay resumed after a session cut on a plan limit starts with a recovery', async () => {
  const rateLimit = { status: 'rejected', rateLimitType: 'seven_day', resetsAt: resetsIn(30), unifiedWindows: windows(0.3, 1) };
  harness = await relayHarness({ sessions: [{ exit: 1, apiErrorStatus: 429, rateLimit }, empty()] });
  const cancelled = steppedClock('2026-10-18T12:00:00.000Z', (at, count) => {
    if (count === 1) harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  });
  assert.equal(await harness.start(cancelled), 0);
  rmSync(LIMITS, { force: true });

  const resumed = harness.start({ resume: true });
  await until(() => harness.counter.polls === 1, 'the resumed relay waiting');
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  assert.equal(await resumed, 0);

  assert.match(harness.calls()[1].prompt, /^\/autopilot recover batch=3 from the journal .+\nThe last session was cut: it exited with code 1/);
});
