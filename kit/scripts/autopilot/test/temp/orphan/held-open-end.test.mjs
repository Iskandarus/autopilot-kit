import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { holdersOf } from '../../../process-tree/end.mjs';
import { runEndingTree } from '../../../process-tree/run.mjs';

const ROOT_PID = 4242;
const HOLDER_PID = 4343;
const POLL_MS = 25;
const GONE_BOUND_MS = 10000;
const ENDED_NOTE = /which held the output open, was ended/;

function fakes(alivePolls) {
  const events = [];
  let time = 0;
  let polls = 0;
  return {
    events,
    clock: () => time,
    injected: {
      kill: (holders) => events.push(`end ${holders.map(({ pid }) => pid).join(',')}`),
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

function answerWith(injected, outcome) {
  return runEndingTree('node', ['x'], { timeoutMs: 60000 }, {
    launch: () => ({ status: 0, stdout: JSON.stringify({ timedOut: false, durationMs: 300, stdout: '', stderr: 'the output was still held open\n', ...outcome }) }),
    ...injected,
  });
}

const HELD_OPEN = { heldOpen: { root: ROOT_PID, holders: [{ pid: HOLDER_PID, created: '2026-12-07T10:00:01.0000000Z' }] } };

test('TC-held-open-tree-03 a passed check whose output is held open has the holder tree ended, waits until it is gone and still passes', () => {
  const { events, injected } = fakes(3);

  const answer = answerWith(injected, { status: 0, ...HELD_OPEN });

  assert.equal(answer.ok, true);
  assert.equal(answer.status, 0);
  assert.match(answer.stderr, ENDED_NOTE);
  assert.match(answer.stderr, new RegExp(`the tree of pid ${HOLDER_PID}, which held the output open, was ended\\n$`));
  assert.equal(events.filter((event) => event.startsWith('end')).length, 1);
  assert.deepEqual(events, [`end ${HOLDER_PID}`, ...Array(3).fill(['poll', `sleep ${POLL_MS}`]).flat(), 'poll']);
  assert.equal(answer.heldOpen, undefined);
});

test('TC-held-open-tree-04 a holder alive at every poll until the bound fails the check, naming the held-open output and its pid', () => {
  const { events, injected, clock } = fakes(Infinity);

  const answer = answerWith(injected, { status: 0, ...HELD_OPEN });

  assert.equal(answer.ok, false);
  assert.equal(answer.status, 0);
  assert.equal(answer.timedOut, false);
  assert.match(answer.stderr, new RegExp(`the output was still held open by pid ${HOLDER_PID} 10 s after its tree was ended`));
  assert.doesNotMatch(answer.stderr, ENDED_NOTE);
  assert.equal(clock(), GONE_BOUND_MS);
  assert.equal(events.filter((event) => event.startsWith('sleep')).length, GONE_BOUND_MS / POLL_MS);
  assert.equal(events.filter((event) => event === 'poll').length, GONE_BOUND_MS / POLL_MS + 1);
});

test('TC-held-open-tree-05 a failed check whose output is held open has the holder tree ended and still fails with its own code', () => {
  const { events, injected } = fakes(1);

  const answer = answerWith(injected, { status: 3, ...HELD_OPEN });

  assert.equal(answer.ok, false);
  assert.equal(answer.status, 3);
  assert.match(answer.stderr, ENDED_NOTE);
  assert.deepEqual(events, [`end ${HOLDER_PID}`, 'poll', `sleep ${POLL_MS}`, 'poll']);
});

test('TC-held-open-tree-06 a check whose output is let go within the grace ends nothing and probes nothing', () => {
  const { events, injected } = fakes(Infinity);

  const answer = answerWith(injected, { status: 0, stderr: '' });

  assert.equal(answer.ok, true);
  assert.deepEqual(events, []);
  assert.doesNotMatch(answer.stderr, ENDED_NOTE);
});

test('a held-open report with no holder found fails the check, naming the held-open output and the root pid', () => {
  const { events, injected } = fakes(Infinity);

  const answer = answerWith(injected, { status: 0, heldOpen: { root: ROOT_PID, holders: [] } });

  assert.equal(answer.ok, false);
  assert.deepEqual(events, []);
  assert.match(answer.stderr, new RegExp(`no process holding the output open was found under the check with pid ${ROOT_PID}`));
});

const STARTED = Date.parse('2026-12-07T10:00:00.000Z');

const at = (seconds) => new Date(STARTED + seconds * 1000).toISOString().replace('Z', '0000Z');

test('the holders of an exited root are the processes born under it after its start, with their trees, and not those of a later owner of its pid', () => {
  const list = [
    { pid: 10, ppid: ROOT_PID, name: 'old.exe', created: at(-5) },
    { pid: 11, ppid: ROOT_PID, name: 'node.exe', created: at(1) },
    { pid: 12, ppid: 11, name: 'flutter_tester.exe', created: at(2) },
    { pid: 13, ppid: 99, name: 'other.exe', created: at(3) },
    { pid: ROOT_PID, ppid: 1, name: 'reuser.exe', created: at(30) },
    { pid: 14, ppid: ROOT_PID, name: 'child-of-reuser.exe', created: at(31) },
  ];

  const holders = holdersOf(list, { pid: ROOT_PID, started: STARTED });

  assert.deepEqual(holders.map(({ pid }) => pid), [11, 12]);
  assert.deepEqual(Object.keys(holders[0]).sort(), ['created', 'name', 'pid', 'ppid']);
});
