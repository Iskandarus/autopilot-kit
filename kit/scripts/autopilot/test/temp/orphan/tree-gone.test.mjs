import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { runEndingTree } from '../../../process-tree/run.mjs';

const ROOT_PID = 4242;
const POLL_MS = 25;
const GONE_BOUND_MS = 10000;
const TIMED_OUT = { status: null, timedOut: true, durationMs: 1500, stdout: '', stderr: '' };

function fakes(alivePolls) {
  const events = [];
  let time = 0;
  let polls = 0;
  return {
    events,
    clock: () => time,
    injected: {
      kill: (pid) => events.push(`end ${pid}`),
      now: () => time,
      sleep: (ms) => {
        events.push(`sleep ${ms}`);
        time += ms;
      },
      probe: () => {
        polls += 1;
        events.push('poll');
        return polls <= alivePolls;
      },
    },
  };
}

function answerWith(injected, events) {
  const answer = runEndingTree('node', ['x'], { timeoutMs: 1500 }, {
    launch: (request) => {
      writeFileSync(request.pidFile, JSON.stringify({ pid: ROOT_PID, ended: true }));
      return { status: 0, stdout: JSON.stringify(TIMED_OUT) };
    },
    ...injected,
  });
  events.push('answer');
  return answer;
}

for (const polls of [0, 3]) {
  test(`TC-timeout-tree-gone-01 a timed-out check is answered only after its root pid is gone, alive for ${polls} polls, and the runner ends nothing`, () => {
    const { events, injected } = fakes(polls);

    const answer = answerWith(injected, events);

    assert.equal(answer.ok, false);
    assert.equal(answer.timedOut, true);
    assert.deepEqual(events, [...Array(polls).fill(['poll', `sleep ${POLL_MS}`]).flat(), 'poll', 'answer']);
    assert.doesNotMatch(answer.stderr, /was still running/);
  });
}

test('TC-timeout-tree-gone-02 a root pid alive at every poll is waited for until the bound and named on stderr', () => {
  const { events, injected, clock } = fakes(Infinity);

  const answer = answerWith(injected, events);

  assert.equal(clock(), GONE_BOUND_MS);
  assert.equal(events.filter((event) => event.startsWith('sleep')).length, GONE_BOUND_MS / POLL_MS);
  assert.equal(answer.timedOut, true);
  assert.equal(answer.ok, false);
  assert.match(answer.stderr, new RegExp(`the check with pid ${ROOT_PID} was still running after its tree was ended`));
});
