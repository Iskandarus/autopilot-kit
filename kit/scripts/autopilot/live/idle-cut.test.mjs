// A relay session lives as long as its background agent works: the cases TC-relay-idle-cut-02.
// Needs a signed-in claude (2.1.310 or later), about 20 real minutes and a few thousand tokens, then:
//   AUTOPILOT_LIVE_CLAUDE=1 node --test scripts/autopilot/live/idle-cut.test.mjs
// Without AUTOPILOT_LIVE_CLAUDE every case skips. The first case runs a session with the ceiling at 0 and an agent of 15 minutes
// and proves it ends only after the agent, with the closing line, measured from the Lead's waiting turn; the control runs the ceiling at 60000 with an agent of 3 minutes
// and proves the old end: about a minute after the last turn, with the stopping line on stderr and no closing line.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { liveSession, longestGap, minutes, reportedSession, waitingAt } from './session.mjs';

const SKIP = process.env.AUTOPILOT_LIVE_CLAUDE ? false : 'set AUTOPILOT_LIVE_CLAUDE=1 to run real claude sessions';
const STOPPING = /Background tasks still running .* after the last turn/;
const AGENT_MINUTES = 15;
const CONTROL_AGENT_MINUTES = 3;
const CONTROL_CEILING_MS = 60000;

function evidence(name, run) {
  const gap = longestGap(run.lines);
  const waiting = waitingAt(run.lines);
  const sinceWaiting = waiting === null ? null : run.endedAt - waiting;
  console.log(`${name}: ended after ${minutes(run.endedAt)} min, ${sinceWaiting === null ? 'no waiting turn' : `${minutes(sinceWaiting)} min after the waiting turn`}, exit ${run.code}, longest gap between stdout lines ${minutes(gap.ms)} min, closing line ${run.closing ? 'yes' : 'no'}, stopping line ${STOPPING.test(run.stderr) ? 'yes' : 'no'}, stream in ${run.logPath}`);
  return sinceWaiting;
}

test('TC-relay-idle-cut-02 with the ceiling at 0 a session with a 15 minute agent ends only after the agent, with the closing line', { skip: SKIP, timeout: 30 * 60 * 1000 }, async () => {
  const run = await liveSession({ ceilingMs: 0, agentMinutes: AGENT_MINUTES, timeoutMs: 28 * 60 * 1000 });
  const sinceWaiting = evidence('ceiling 0', run);

  assert.equal(run.code, 0);
  assert.notEqual(run.closing, null, 'the last result carries the closing line');
  assert.notEqual(sinceWaiting, null, 'the Lead never ended a turn with "waiting"');
  assert.ok(sinceWaiting >= AGENT_MINUTES * 60 * 1000, `the session ran ${minutes(sinceWaiting)} min after the waiting turn, less than the agent's ${AGENT_MINUTES}`);
  assert.doesNotMatch(run.stderr, STOPPING);
  assert.notEqual(reportedSession(run.lines), null, 'the Lead did not run the step 1 command, or its result carries no SESSION=');
  assert.equal(reportedSession(run.lines), run.id);
});

test('TC-relay-idle-cut-02 control: with the ceiling at 60000 a session with a 3 minute agent is ended about a minute after the last turn, without the closing line', { skip: SKIP, timeout: 15 * 60 * 1000 }, async () => {
  const run = await liveSession({ ceilingMs: CONTROL_CEILING_MS, agentMinutes: CONTROL_AGENT_MINUTES });
  const sinceWaiting = evidence('ceiling 60000', run);

  assert.equal(run.code, 0);
  assert.equal(run.closing, null);
  assert.match(run.stderr, STOPPING);
  assert.notEqual(sinceWaiting, null, 'the Lead never ended a turn with "waiting"');
  assert.ok(sinceWaiting >= 45 * 1000 && sinceWaiting <= 150 * 1000, `ended ${minutes(sinceWaiting)} min after the waiting turn, not about 1`);
});
