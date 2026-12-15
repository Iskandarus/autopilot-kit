process.env.TZ = 'Asia/Tashkent';
import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { NO_TRANSCRIPT } from '../../../relay/session/interactive.mjs';
import { STOPPED_BY_OWNER, stoppedUntil, tashkentTime } from '../../support/notices.mjs';
import { readMark, steppedClock, texts } from '../limit-resume/support.mjs';
import { relayHarness, until } from '../support.mjs';
import { MINUTE, SECOND, closingText, drive, lead, turnEnd, typed } from './fake-window.mjs';
import { CASE_TIMEOUT_MS } from '../wait/wait.mjs';

const FIRST = 'dddddddd-4444-4444-8444-444444444444';
const SECOND_ID = 'eeeeeeee-5555-4555-8555-555555555555';
const START = '2026-10-18T12:00:00.000Z';
const REASON = 'plan limit reached: 5h, resets at 2026-10-18 19:00 (2026-10-18T14:00:00.000Z)';
const AN_HOUR_AGO = () => new Date(Date.now() - 60 * MINUTE);

let harness;

afterEach(() => harness.service.close());

const stopAtOpen = () => ({
  writes: [{ at: 0, entries: [typed('recover'), lead(closingText('stopped', 0)), turnEnd()] }],
  onOpen: () => harness.service.addEvent('stop', { data: { mode: 'graceful' } }),
});

async function relayWith(first, options = {}) {
  harness = await relayHarness({ ids: [FIRST, SECOND_ID], windows: [first, stopAtOpen()] });
  const logged = [];
  const running = harness.start({ log: (entry) => { logged.push(entry); harness.order.push(entry.session ? `${entry.event} ${entry.session}` : entry.event); }, ...options });
  await until(() => harness.host.opened.length === 1, 'the first window');
  const advanceTo = (ms) => harness.sessionClock.advance(ms - harness.sessionClock.now());
  return { running, logged, advanceTo, window: () => harness.host.opened[0] };
}

async function assertCutOnce({ running, logged, window }, at, why) {
  assert.equal(window().ends, 1);
  assert.equal(window().endedAt, at);
  assert.equal(await drive(harness.sessionClock, running), 0);
  const line = logged.find((entry) => entry.event === 'session' && entry.session === FIRST);
  assert.equal(line.cut, why);
  assert.equal(window().ends, 1);
  assert.ok(harness.order.indexOf('end 1') < harness.order.indexOf('open 2'), 'no second window opens before the first is ended');
  return line;
}

test('TC-relay-remote-control-03 a session whose agent transcript grows while the main one is still is cut 120 minutes after the agent last grew, not by the mtime', { timeout: CASE_TIMEOUT_MS }, async () => {
  const agentGrows = (minute) => ({ at: minute * MINUTE, file: 'agent-a', entries: [lead(`agent step ${minute}`, 'tool_use', { isSidechain: true })], mtime: AN_HOUR_AGO() });
  const relay = await relayWith({
    writes: [
      { at: 0, entries: [typed('/autopilot batch=3 start')] },
      { at: MINUTE, entries: [lead('Started an agent.'), turnEnd()] },
      agentGrows(30), agentGrows(60), agentGrows(90),
    ],
  });

  relay.advanceTo(209 * MINUTE);
  assert.equal(relay.window().ends, 0);
  relay.advanceTo(210 * MINUTE);

  await assertCutOnce(relay, 210 * MINUTE, 'its transcripts did not change for 120 minutes and it was stopped');
});

test('TC-relay-remote-control-03 a session with no transcript 2 minutes after its start is cut then', { timeout: CASE_TIMEOUT_MS }, async () => {
  const relay = await relayWith({ writes: [] });

  relay.advanceTo(2 * MINUTE - 5 * SECOND);
  assert.equal(relay.window().ends, 0);
  relay.advanceTo(2 * MINUTE);

  const line = await assertCutOnce(relay, 2 * MINUTE, NO_TRANSCRIPT);
  assert.equal(line.handedOver, 0);
});

test('TC-relay-remote-control-03 a plan limit hit in the transcript ends the session at the next poll and stops the relay until the reset', { timeout: CASE_TIMEOUT_MS }, async () => {
  const limitEntry = lead("You've hit your session limit", 'stop_sequence', {
    isApiErrorMessage: true,
    error: 'rate_limit',
    apiErrorStatus: 429,
    apiError: 'usage_limit_reached',
    apiErrorParams: { rate_limit_info: { status: 'rejected', resetsAt: 1792332000, rateLimitType: 'five_hour' } },
  });
  const seen = {};
  const clock = steppedClock(START, (at, count) => {
    if (count === 1) seen.mark = readMark(harness.stateDir);
    if (count === 2) harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  });
  const relay = await relayWith({ writes: [{ at: 0, entries: [typed('/autopilot batch=3 start')] }, { at: MINUTE, entries: [limitEntry] }] }, clock);

  relay.advanceTo(MINUTE - 5 * SECOND);
  assert.equal(relay.window().ends, 0);
  relay.advanceTo(MINUTE);
  assert.equal(relay.window().ends, 1);
  assert.equal(relay.window().endedAt, MINUTE);
  assert.equal(await relay.running, 0);

  const line = relay.logged.find((entry) => entry.event === 'session');
  assert.deepEqual(line.limitHit, { window: '5h', resetsAt: '2026-10-18T14:00:00.000Z' });
  assert.equal(line.cut, REASON);
  assert.equal(seen.mark.resumeAt, Date.parse('2026-10-18T14:02:00.000Z'));
  assert.deepEqual(texts(harness), [stoppedUntil(REASON, tashkentTime('2026-10-18T14:02:00.000Z')), STOPPED_BY_OWNER]);
  assert.equal(harness.host.opened.length, 1);
});

test('a window whose root was skipped at its end leaves the skip, its reason and the sweep in the session log line', { timeout: CASE_TIMEOUT_MS }, async () => {
  const skipped = { pid: 4001, created: null, reason: 'its creation time was never recorded' };
  const stray = { pid: 4020, ppid: 2, name: 'claude.exe', created: START };
  const relay = await relayWith({
    writes: [{ at: 0, entries: [typed('/autopilot batch=3 start'), lead(closingText('batch_done', 0)), turnEnd()] }],
    end: { tree: { tree: true, code: null, ended: [], skipped: [skipped] }, sweep: { tree: true, code: 0, ended: [stray], skipped: [] }, exit: null },
  });

  relay.advanceTo(5 * SECOND);
  assert.equal(await drive(harness.sessionClock, relay.running), 0);

  const line = relay.logged.find((entry) => entry.event === 'session' && entry.session === FIRST);
  assert.deepEqual(line.window, { tree: { ended: 0, skipped: [{ pid: 4001, reason: 'its creation time was never recorded' }], code: null }, sweep: { ended: 1, skipped: [], code: 0 }, exit: null });
});
