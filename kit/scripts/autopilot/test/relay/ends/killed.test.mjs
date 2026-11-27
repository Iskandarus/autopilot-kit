import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { NOTHING_HANDED } from '../../../relay/owner.mjs';
import { stopped } from '../../support/notices.mjs';
import { readMark } from '../limit-resume/support.mjs';
import { MINUTE, SECOND, drive, lead, typed } from '../interactive/fake-window.mjs';
import { IDS, endsRelay, exitsWith, notices, promptOf, sessionLine } from './support.mjs';
import { CASE_TIMEOUT_MS } from '../wait/wait.mjs';

const [FIRST, SECOND_ID, THIRD] = IDS;
const WHY = 'it exited with code 1 without its closing line';

let current = null;

afterEach(() => current?.harness.service.close());

const killedInTurn = () => ({
  writes: [{ at: 0, entries: [typed('/autopilot batch=3 recover'), lead('Running the build.', 'tool_use')] }],
  exit: { at: MINUTE + SECOND, code: 1 },
});

test('TC-relay-session-ends-03 a window killed after its last turn or inside a running one is cut and recovered at once, and three such sessions stop the relay with no mark', { timeout: CASE_TIMEOUT_MS }, async () => {
  current = await endsRelay([exitsWith(1, []), killedInTurn(), exitsWith(1, [])]);
  const { harness, logged } = current;

  assert.equal(await drive(harness.sessionClock, current.start()), 0);

  assert.equal(harness.host.opened.length, 3);
  for (const id of [FIRST, SECOND_ID, THIRD]) assert.equal(sessionLine(logged, id).cut, WHY);
  assert.deepEqual(harness.host.opened.map((window) => window.title.split(' ').slice(0, 4).join(' ')), ['example-project relay 1 start', 'example-project relay 2 recover', 'example-project relay 3 recover']);
  for (const id of [SECOND_ID, THIRD]) assert.match(promptOf(harness, id), /\nThe last session was cut: it exited with code 1 without its closing line\.\n/);
  assert.equal(harness.counter.polls, 0);
  assert.equal(logged.some((entry) => entry.event === 'waiting'), false);
  assert.deepEqual(notices(harness), [stopped(NOTHING_HANDED)]);
  assert.equal(readMark(harness.stateDir), null);
});
