import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { runEndingTree } from '../../../process-tree/run.mjs';
import { endProcesses } from '../../../process-tree/table/processes.mjs';
import { countedClock } from '../../temp/grandchild.mjs';

const CHECK = 4242;
const TIMED_OUT = { status: null, timedOut: true, durationMs: 1800000, stdout: '', stderr: '' };

const row = (pid, name, ppid, time) => ({ pid, ppid, name, commandLine: name, created: `2026-12-20T${time}Z` });

const reuser = row(CHECK, 'msedge.exe', 1, '10:30:01.0000000');
const childOfReuser = row(4400, 'msedge.exe', CHECK, '10:30:02.0000000');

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
