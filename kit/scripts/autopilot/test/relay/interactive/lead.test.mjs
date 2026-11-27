import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { runInteractiveSession } from '../../../relay/session/interactive.mjs';
import { idleClock } from '../idle/clock.mjs';
import { closing, relayHarness } from '../support.mjs';
import { MINUTE, SECOND, fakeWindowHost, lead, turnEnd, typed } from './fake-window.mjs';
import { CASE_TIMEOUT_MS } from '../wait/wait.mjs';

const ID = 'cccccccc-3333-4333-8333-333333333333';
const IDLE_MS = 120 * MINUTE;
const NOTHING_LEFT = JSON.stringify(closing('nothing_left', 0));
const SILENCE = 'its transcripts did not change for 120 minutes and it was stopped';

let harness;

afterEach(() => harness.service.close());

async function windowWith(writes) {
  harness = await relayHarness({ sessions: [] });
  const clock = idleClock();
  const host = fakeWindowHost({ clock, projects: harness.projects, plans: [{ writes: [{ at: 0, entries: [typed('/autopilot start')] }, ...writes] }] });
  let outcome = null;
  const running = runInteractiveSession({ root: harness.root, name: 'example-project relay 1 start cccccccc', host, clock, idleMs: IDLE_MS, env: {} }, ID, '/autopilot start');
  running.then((value) => { outcome = value; });
  return { clock, window: () => host.opened[0], running, outcome: () => outcome };
}

const notTheClosing = {
  'a user entry queued from the app': [{ entries: [{ type: 'user', message: { role: 'user', content: NOTHING_LEFT }, promptSource: 'queued', queueSkipSlashCommands: true }, turnEnd()] }],
  'an assistant entry of a sidechain': [{ entries: [lead(`Done.\n${NOTHING_LEFT}`, 'end_turn', { isSidechain: true }), turnEnd()] }],
  'the last text of an agent transcript': [{ file: 'agent-a', entries: [lead(`Done.\n${NOTHING_LEFT}`), turnEnd()] }],
};

for (const [name, writes] of Object.entries(notTheClosing)) {
  test(`TC-relay-remote-control-02 the closing line in ${name} does not end the session, which is cut by silence at minute 121`, { timeout: CASE_TIMEOUT_MS }, async () => {
    const { clock, window, running } = await windowWith(writes.map((write) => ({ at: MINUTE, ...write })));

    clock.advance(121 * MINUTE - 5 * SECOND);
    assert.equal(window().ends, 0);
    clock.advance(5 * SECOND);
    const session = await running;

    assert.equal(window().ends, 1);
    assert.equal(window().endedAt, 121 * MINUTE);
    assert.equal(session.cut, true);
    assert.equal(session.why, SILENCE);
    assert.equal(session.closing, null);
  });
}

for (const subtype of ['turn_duration', 'stop_hook_summary']) {
  test(`TC-relay-remote-control-02 the Lead's closing line followed by ${subtype} ends the session at the next poll`, { timeout: CASE_TIMEOUT_MS }, async () => {
    const { clock, window, running } = await windowWith([{ at: MINUTE, entries: [lead(`Nothing is left.\n${NOTHING_LEFT}`), turnEnd(subtype)] }]);

    clock.advance(MINUTE - 5 * SECOND);
    assert.equal(window().ends, 0);
    clock.advance(5 * SECOND);
    const session = await running;

    assert.equal(window().ends, 1);
    assert.equal(window().endedAt, MINUTE);
    assert.equal(session.cut, false);
    assert.deepEqual(session.closing, closing('nothing_left', 0));
  });
}

test('TC-relay-remote-control-02 the Lead closing line with no end of turn ends the session 30 s after the relay first saw it, not at 29 s', { timeout: CASE_TIMEOUT_MS }, async () => {
  const { clock, window, running, outcome } = await windowWith([{ at: MINUTE, entries: [lead(`Nothing is left.\n${NOTHING_LEFT}`)] }]);

  clock.advance(MINUTE + 29 * SECOND);
  await new Promise((resolve) => { setImmediate(resolve); });
  assert.equal(window().ends, 0);
  assert.equal(outcome(), null);
  clock.advance(SECOND);
  const session = await running;

  assert.equal(window().ends, 1);
  assert.equal(window().endedAt, MINUTE + 30 * SECOND);
  assert.equal(session.cut, false);
  assert.deepEqual(session.closing, closing('nothing_left', 0));
});

test('TC-relay-remote-control-02 a closing line followed within 30 s by a Lead entry with other text does not end the session at the grace, which is cut by silence later', { timeout: CASE_TIMEOUT_MS }, async () => {
  const { clock, window, running } = await windowWith([
    { at: MINUTE, entries: [lead(`Nothing is left.\n${NOTHING_LEFT}`)] },
    { at: MINUTE + 12 * SECOND, entries: [lead('One more thing to check first.', 'tool_use')] },
  ]);

  clock.advance(MINUTE + 30 * SECOND);
  await new Promise((resolve) => { setImmediate(resolve); });
  assert.equal(window().ends, 0);
  clock.advance(121 * MINUTE + 10 * SECOND - clock.now());
  await new Promise((resolve) => { setImmediate(resolve); });
  assert.equal(window().ends, 0);
  clock.advance(5 * SECOND);
  const session = await running;

  assert.equal(window().ends, 1);
  assert.equal(window().endedAt, 121 * MINUTE + 15 * SECOND);
  assert.equal(session.cut, true);
  assert.equal(session.why, SILENCE);
  assert.equal(session.closing, null);
});

test('TC-relay-remote-control-02 a closing line written again after a Lead entry with other text ends the session 30 s after the new line was seen', { timeout: CASE_TIMEOUT_MS }, async () => {
  const { clock, window, running } = await windowWith([
    { at: MINUTE, entries: [lead(`Nothing is left.\n${NOTHING_LEFT}`)] },
    { at: MINUTE + 12 * SECOND, entries: [lead('One more thing to check first.', 'tool_use')] },
    { at: MINUTE + 22 * SECOND, entries: [lead(`Checked, nothing is left.\n${NOTHING_LEFT}`)] },
  ]);

  clock.advance(MINUTE + 54 * SECOND);
  await new Promise((resolve) => { setImmediate(resolve); });
  assert.equal(window().ends, 0);
  clock.advance(SECOND);
  const session = await running;

  assert.equal(window().ends, 1);
  assert.equal(window().endedAt, MINUTE + 55 * SECOND);
  assert.equal(session.cut, false);
  assert.deepEqual(session.closing, closing('nothing_left', 0));
});
