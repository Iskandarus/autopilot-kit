import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { STOPPED_BY_OWNER } from '../../support/notices.mjs';
import { until } from '../support.mjs';
import { MINUTE, SECOND, drive, lead, turnEnd, typed } from '../interactive/fake-window.mjs';
import { IDS, archived, bridgeSession, endsRelay, interrupted, notices, sessionLine, stoppedAtOpen, waitingTurn } from './support.mjs';
import { CASE_TIMEOUT_MS } from '../wait/wait.mjs';

const [FIRST] = IDS;
const SILENCE = 'its transcripts did not change for 120 minutes and it was stopped';

let current = null;

afterEach(() => current?.harness.service.close());

const ENDS = [
  ['a turn interrupted in the window or from the app', [lead('Running the build.', 'tool_use'), interrupted()], false],
  ['Esc after a turn with no closing line', [lead('DONE'), turnEnd('stop_hook_summary'), turnEnd()], false],
  ['the session archived in the app', [...waitingTurn(), archived(), bridgeSession()], true],
];

for (const [end, entries, lostRemoteControl] of ENDS) {
  test(`TC-relay-session-ends-04 ${end} ends nothing until 120 minutes of silence, and only the archive logs remote_control_lost, once`, { timeout: CASE_TIMEOUT_MS }, async () => {
    current = await endsRelay([{ writes: [{ at: 0, entries: [typed('/autopilot batch=3 start')] }, { at: MINUTE, entries }] }, stoppedAtOpen]);
    const { harness, logged } = current;
    const window = () => harness.host.opened[0];
    const running = current.start();
    await until(() => harness.host.opened.length === 1, 'the first window');

    harness.sessionClock.advance(121 * MINUTE - 5 * SECOND);
    assert.equal(window().ends, 0);
    assert.deepEqual(notices(harness), []);
    harness.sessionClock.advance(5 * SECOND);
    assert.equal(window().ends, 1);
    assert.equal(window().endedAt, 121 * MINUTE);

    assert.equal(await drive(harness.sessionClock, running), 0);
    assert.equal(sessionLine(logged, FIRST).cut, SILENCE);
    const lost = logged.filter((entry) => entry.event === 'remote_control_lost');
    assert.deepEqual(lost, lostRemoteControl ? [{ event: 'remote_control_lost', session: FIRST }] : []);
    assert.deepEqual(notices(harness), [STOPPED_BY_OWNER]);
  });
}
