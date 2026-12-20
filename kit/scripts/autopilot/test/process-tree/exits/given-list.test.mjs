import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { endNamingTree } from '../../../process-tree/names.mjs';
import { runEndingTree } from '../../../process-tree/run.mjs';
import { endProcesses } from '../../../process-tree/table/processes.mjs';
import { countedClock } from '../../temp/grandchild.mjs';

const CHECK = 4242;
const LAUNCHED = Date.parse('2026-12-20T10:00:00.000Z');
const STARTED = LAUNCHED + 4;
const LIMIT = Date.parse('2026-12-20T10:30:00.000Z');
const ENDED = 'the tree of the check was ended on its time limit: ';
const REFUSED = 'powershell refused';
const GONE_BOUND_MS = 10000;

const created = (time) => `2026-12-20T${time}.0000000Z`;
const row = (pid, name, ppid, time) => ({ pid, ppid, name, commandLine: name, created: created(time) });

const tester = row(4300, 'flutter_tester.exe', CHECK, '10:00:01');
const dart = row(4301, 'dart.exe', 4300, '10:00:02');
const old = row(4200, 'old.exe', CHECK, '09:59:50');
const reuser = row(CHECK, 'msedge.exe', 1, '10:05:00');
const childOfReuser = row(4400, 'msedge.exe', CHECK, '10:05:01');
const running = row(CHECK, 'cmd.exe', 1, '10:00:00');

/** The answer of a check gone at its limit: `lists` are the process lists in the order they are read, the last repeating and an `Error` refusing; `found` is what the end of its tree by pid answers. */
function answerOf(lists, { found = { notFound: true, reached: false }, staysAlive = () => false } = {}) {
  const ended = [];
  const clock = countedClock({ fast: true });
  let reads = 0;
  const take = () => {
    const list = lists[Math.min(reads, lists.length - 1)];
    reads += 1;
    if (list instanceof Error) throw list;
    return list;
  };
  const kill = (pid) => {
    ended.push(`tree of ${pid}`);
    return found;
  };
  const endByPid = (pids) => {
    ended.push(...pids);
    return 0;
  };
  const launch = (request) => {
    writeFileSync(request.pidFile, JSON.stringify({ pid: CHECK, ended: true }));
    const named = endNamingTree(CHECK, { onWindows: true, take, kill, now: () => LIMIT, launched: LAUNCHED, started: STARTED });
    return { status: 0, stdout: JSON.stringify({ status: null, timedOut: true, durationMs: 1800000, stdout: '', stderr: '', ...named }) };
  };
  const answer = runEndingTree('node', ['x'], { timeoutMs: 1800000 }, { launch, take, kill, end: (targets, options) => endProcesses(targets, { ...options, kill: endByPid }), probe: staysAlive, ...clock });
  return { answer, ended, clock };
}

function assertTimedOut(answer) {
  assert.deepEqual([answer.ok, answer.status, answer.timedOut], [false, null, true]);
  assert.equal('gone' in answer, false);
}

test('TC-exit-while-listed-03 only the processes born under the check that is gone are ended, and neither a later owner of its pid, its child nor an older orphan', () => {
  const { answer, ended } = answerOf([[tester, dart, old, reuser, childOfReuser]]);

  assertTimedOut(answer);
  assert.deepEqual(ended.sort(), [4300, 4301]);
  assert.equal(answer.stderr, `${ENDED}flutter_tester.exe (4300), dart.exe (4301)\n`);
  assert.deepEqual(answer.ended, [{ pid: 4300, name: 'flutter_tester.exe' }, { pid: 4301, name: 'dart.exe' }]);
});

test('TC-exit-while-listed-04 a child whose end cannot read the process list is named with the reason and not ended', () => {
  const { answer, ended } = answerOf([[tester], new Error(REFUSED)]);

  assertTimedOut(answer);
  assert.deepEqual(ended, []);
  assert.match(answer.stderr, /pid 4300\b.* could not be ended: the processes could not be listed: powershell refused\n/);
  assert.equal(answer.stderr.includes(ENDED), false);
  assert.deepEqual(answer.ended, []);
});

test('TC-exit-while-listed-04 a check whose process list is refused at every read says so once and ends no child', () => {
  const { answer, ended } = answerOf([new Error(REFUSED)]);

  assertTimedOut(answer);
  assert.deepEqual(ended, [`tree of ${CHECK}`]);
  assert.equal(answer.stderr, `the processes of the tree could not be listed before it was ended: ${REFUSED}\n`);
});

test('TC-exit-while-listed-04 a child alive at every poll for 10000 ms of the counted clock is named as still running', () => {
  const { answer, clock } = answerOf([[tester]], { staysAlive: (pid) => pid === 4300 });

  assertTimedOut(answer);
  assert.equal(clock.total(), GONE_BOUND_MS);
  assert.match(answer.stderr, /^pid 4300\b.* was still running 10 s after its end was asked\n$/);
  assert.deepEqual(answer.ended, []);
});

test('a child whose own parent went with the check after the list was read is ended by the id and creation time of that list', () => {
  const shell = row(4250, 'node.exe', CHECK, '10:00:01');
  const child = row(4310, 'node.exe', 4250, '10:00:02');

  const { answer, ended } = answerOf([[running, shell, child], [child]]);

  assert.deepEqual(ended, [`tree of ${CHECK}`, 4310]);
  assert.equal(answer.stderr, `${ENDED}node.exe (4310)\n`);
});

test('a pid of the first list that belongs to another process at the end is left alone', () => {
  const { answer, ended } = answerOf([[running, tester], [row(4300, 'msedge.exe', 1, '10:30:01')]]);

  assert.deepEqual(ended, [`tree of ${CHECK}`]);
  assert.equal(answer.stderr, '');
});

test('a process started under the pid of the check after the check was seen gone is left alone', () => {
  const { ended } = answerOf([[running, tester], [tester, row(4500, 'other.exe', CHECK, '10:30:01')]]);

  assert.deepEqual(ended, [`tree of ${CHECK}`, 4300]);
});

test('a tree that was reached although the check exited before its own turn is named from the first list, and a process it missed is ended', () => {
  const late = row(4320, 'late.exe', CHECK, '10:29:59');

  const { answer, ended } = answerOf([[running, tester], [late]], { found: { notFound: true, reached: true } });

  assert.deepEqual(ended, [`tree of ${CHECK}`, 4320]);
  assert.equal(answer.stderr, `${ENDED}cmd.exe (${CHECK}), flutter_tester.exe (4300), late.exe (4320)\n`);
});

test('a first list that was refused is not reported when the second one names what was left', () => {
  const { answer } = answerOf([new Error(REFUSED), [tester]]);

  assert.equal(answer.stderr, `${ENDED}flutter_tester.exe (4300)\n`);
  assert.equal('unlisted' in answer, false);
});
