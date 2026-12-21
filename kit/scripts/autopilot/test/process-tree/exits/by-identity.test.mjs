import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { runEndingTree } from '../../../process-tree/run.mjs';
import { endProcesses } from '../../../process-tree/table/processes.mjs';
import { countedClock } from '../../temp/grandchild.mjs';

const CHECK = 4242;
const LAUNCHED = Date.parse('2026-12-20T10:00:00.000Z');
const STARTED = LAUNCHED + 4;
const TIMED_OUT = { status: null, timedOut: true, durationMs: 1800000, stdout: '', stderr: '' };

const row = (pid, name, ppid, time) => ({ pid, ppid, name, commandLine: name, created: `2026-12-20T${time}Z` });

const reuser = row(CHECK, 'msedge.exe', 1, '10:30:01.0000000');
const childOfReuser = row(4400, 'msedge.exe', CHECK, '10:30:02.0000000');
const tester = row(4300, 'flutter_tester.exe', CHECK, '10:00:01.0000000');
const dart = row(4301, 'dart.exe', 4300, '10:00:02.0000000');
const check = row(CHECK, 'node.exe', 1, '10:00:00.0046000');
const unrelated = row(4500, 'other.exe', 1, '10:00:03.0000000');

const cutSupervisor = (request) => {
  writeFileSync(request.pidFile, JSON.stringify({ pid: CHECK, launched: LAUNCHED, started: STARTED }));
  return { status: null, stdout: '', stderr: 'cut\n' };
};

const answeredTimeout = (request) => {
  writeFileSync(request.pidFile, JSON.stringify({ pid: CHECK, ended: true }));
  return { status: 0, stdout: JSON.stringify(TIMED_OUT) };
};

/** Answers a run of `launch` on the given process `table` (an `Error` refuses every read); `alive(pid, poll)` says whether `pid` still runs at its `poll`th probe. */
function answerOf(launch, table, { alive = () => false } = {}) {
  const events = [];
  const clock = countedClock({ fast: true });
  let reads = 0;
  const polls = new Map();
  const take = () => {
    reads += 1;
    if (table instanceof Error) throw table;
    return table;
  };
  const probe = (pid) => {
    const poll = (polls.get(pid) ?? 0) + 1;
    polls.set(pid, poll);
    const running = alive(pid, poll);
    events.push(`poll ${pid} ${running ? 'running' : 'gone'}`);
    return running;
  };
  const kill = (pid) => events.push(`end tree of ${pid}`);
  const endByPid = (pids) => {
    events.push(`end ${[...pids].sort().join(',')}`);
    return 0;
  };
  const end = (targets, options) => endProcesses(targets, { ...options, kill: endByPid });
  const answer = runEndingTree('node', ['x'], { timeoutMs: 1800000 }, { launch, platform: 'win32', take, kill, end, probe, ...clock });
  events.push('answer');
  return { answer, events, ends: events.filter((event) => event.startsWith('end')), reads: () => reads, clock };
}

const assertTimedOut = (answer) => assert.deepEqual([answer.ok, answer.status, answer.timedOut], [false, null, true]);

test('TC-end-by-identity-01 a check whose pid now belongs to another process is not ended by the runner after a timeout, and no list is read', () => {
  const table = [reuser, childOfReuser];
  const { answer, ends, reads } = answerOf(answeredTimeout, table, { alive: (pid) => table.some((p) => p.pid === pid) });

  assert.deepEqual(ends, []);
  assert.equal(reads(), 0);
  assertTimedOut(answer);
});

const LEFT_OF_THE_CHECK = {
  'nothing of the check is left': { table: [reuser, childOfReuser], ended: [] },
  'its flutter_tester and dart are left': { table: [reuser, childOfReuser, tester, dart], ended: ['end 4300,4301'] },
};

for (const [label, { table, ended }] of Object.entries(LEFT_OF_THE_CHECK)) {
  test(`TC-end-by-identity-02 after a cut supervisor a later owner of the pid of the check and its child are not ended: ${label}`, () => {
    const { answer, ends } = answerOf(cutSupervisor, table);

    assert.deepEqual(ends, ended);
    assert.equal(answer.ok, false);
    assert.equal(answer.timedOut, true);
    assert.doesNotMatch(answer.stderr, /still running/);
  });
}

for (const polls of [0, 3]) {
  test(`TC-end-by-identity-03 after a cut supervisor the check found by id and creation time is ended with its tree and waited for, 4301 alive for ${polls} polls`, () => {
    const { answer, events, ends, reads } = answerOf(cutSupervisor, [check, tester, dart, unrelated], { alive: (pid, poll) => pid === 4301 && poll <= polls });

    assert.deepEqual(ends, ['end 4242,4300,4301']);
    assert.equal(reads(), 1);
    assert.equal(events.filter((event) => event === 'poll 4301 running').length, polls);
    assert.deepEqual(events.slice(-4), ['poll 4242 gone', 'poll 4300 gone', 'poll 4301 gone', 'answer']);
    assert.equal(answer.ok, false);
    assert.equal(answer.timedOut, true);
  });
}

for (const reason of ['powershell refused', 'spawnSync powershell ETIMEDOUT']) {
  test(`TC-end-by-identity-04 after a cut supervisor a process list that cannot be read (${reason}) ends nothing and names the tree`, () => {
    const { answer, events, clock } = answerOf(cutSupervisor, new Error(reason));

    assert.deepEqual(events, ['answer']);
    assert.deepEqual(clock.sleeps, []);
    assert.equal(answer.ok, false);
    assert.equal(answer.timedOut, true);
    assert.equal(answer.stderr, `cut\nthe tree of the check with pid ${CHECK} could not be ended: the processes could not be listed: ${reason}\n`);
  });
}
