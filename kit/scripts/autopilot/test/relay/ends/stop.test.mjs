import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { STOPPED_BY_OWNER } from '../../support/notices.mjs';
import { readMark } from '../limit-resume/support.mjs';
import { until } from '../support.mjs';
import { drive } from '../interactive/fake-window.mjs';
import { IDS, closedByHand, costState, endsRelay, exitsWith, lastPrompt, notices, promptOf, stoppedAtOpen } from './support.mjs';
import { CASE_TIMEOUT_MS } from '../wait/wait.mjs';

const [, SECOND] = IDS;
const WHY = 'it was ended by hand in its window (exit 129)';

let current = null;

afterEach(() => current?.harness.service.close());

async function waitingAfterHand() {
  current = await endsRelay([exitsWith(129, [costState(), lastPrompt(), costState()]), stoppedAtOpen]);
  const running = drive(current.harness.sessionClock, current.start());
  await until(() => current.harness.counter.polls === 1, 'the wait for the owner');
  return { running };
}

async function assertStoppedWithCut(running) {
  const { harness } = current;
  assert.equal(await running, 0);
  assert.equal(harness.host.opened.length, 1);
  const mark = readMark(harness.stateDir);
  assert.equal(mark.reason, 'stop requested');
  assert.equal(mark.cut, WHY);
  assert.equal(mark.hold, undefined);
  assert.equal(mark.resumeAt, undefined);
  assert.deepEqual(notices(harness), [closedByHand(WHY), STOPPED_BY_OWNER]);
}

test('TC-relay-session-ends-02 a stop while the relay waits after an end by hand is acknowledged, leaves the mark with the cut and exits 0, and --resume recovers', { timeout: CASE_TIMEOUT_MS }, async () => {
  const { running } = await waitingAfterHand();
  const stop = current.harness.service.addEvent('stop', { data: { mode: 'graceful' } });

  await assertStoppedWithCut(running);
  assert.equal(current.harness.service.state.events.find((event) => event.id === stop.id).acked, true);

  const { harness } = current;
  assert.equal(await drive(harness.sessionClock, current.start()), 0);
  assert.equal(harness.host.opened.length, 1, 'a start without --resume is held by the mark');

  assert.equal(await drive(harness.sessionClock, current.start({ resume: true })), 0);
  assert.equal(harness.host.opened.length, 2);
  assert.equal(harness.host.opened[1].title, `example-project relay 1 recover ${SECOND.slice(0, 8)}`);
  assert.match(promptOf(harness, SECOND), /^\/autopilot recover batch=3 from the journal .+\nThe last session was cut: it was ended by hand in its window \(exit 129\)\.\n/);
});

test('TC-relay-session-ends-02 a STOP file written while the relay waits after an end by hand stops it the same way, before a note that wakes it', { timeout: CASE_TIMEOUT_MS }, async () => {
  const { running } = await waitingAfterHand();
  writeFileSync(join(current.harness.stateDir, 'STOP'), 'graceful');
  current.harness.service.addEvent('note', { data: { text: 'go on' } });

  await assertStoppedWithCut(running);
});
