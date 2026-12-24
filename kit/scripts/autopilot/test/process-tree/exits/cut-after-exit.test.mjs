import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { runOneAsync } from '../../../checks/run.mjs';
import { runEndingTree, runEndingTreeAsync } from '../../../process-tree/run.mjs';
import { recordLimit } from '../../../process-tree/table/limit-record.mjs';
import { alive, countedClock } from '../../temp/grandchild.mjs';
import { ENDED, linesStarting, realCheck, UNLISTED } from './real-check.mjs';

const onWindows = process.platform === 'win32';

/** Runs the check that exits at its own limit under a supervisor killed once the pid file says `ended`; the answer, whether the child lived when it was given, its pids and the log. */
async function cutAfterExit(real) {
  const log = join(real.folder, 'checks.log');
  let answer;
  let childLived;
  await runOneAsync({ name: 'held', command: 'node', args: real.args, cwd: real.folder, timeoutMs: 600 }, log, {
    runner: async (command, args, options) => {
      answer = await runEndingTreeAsync(command, args, options, { launch: real.launchCutOnceEnded, ...real.waits });
      childLived = alive(real.pids().child);
      return answer;
    },
  });
  return { answered: [answer.ok, answer.status, answer.timedOut, childLived], ...real.pids(), text: readFileSync(log, 'utf8') };
}

test('TC-stand-in-tree-list-04 a check that exited at its limit under a supervisor killed before it answers is timed out, and its detached child is ended and named', { skip: !onWindows }, async () => {
  const real = realCheck({ exits: 'before the list', detached: true });
  try {
    const { answered, child, check, text } = await cutAfterExit(real);

    assert.deepEqual(answered, [false, null, true, false]);
    assert.ok(text.includes('=> held timed out after'), text);
    const lines = linesStarting(text, ENDED);
    assert.equal(lines.length, 1, text);
    assert.ok(lines[0].includes(`node.exe (${child})`), lines[0]);
    assert.equal(lines[0].includes(`(${check})`), false, lines[0]);
  } finally {
    real.endAll();
  }
});

test('TC-stand-in-tree-list-04 a check that exited at its limit under a supervisor killed before it answers is timed out when the process list is refused, and what it left runs on', { skip: !onWindows }, async () => {
  const real = realCheck({ exits: 'before the list', detached: true, refusesLists: true });
  try {
    const { answered, text } = await cutAfterExit(real);

    assert.deepEqual(answered, [false, null, true, true]);
    assert.ok(text.includes('=> held timed out after'), text);
    assert.equal(linesStarting(text, UNLISTED).length, 1, text);
    assert.deepEqual(linesStarting(text, ENDED), []);
  } finally {
    real.endAll();
  }
});

const CHECK = 4242;
const LAUNCHED = Date.parse('2026-12-20T10:00:00.000Z');
const PID_FILE = { pid: CHECK, launched: LAUNCHED, started: LAUNCHED + 4 };
const LIST = [
  { pid: CHECK, ppid: 1, name: 'node.exe', created: '2026-12-20T10:00:00.0010000Z' },
  { pid: 4300, ppid: CHECK, name: 'dart.exe', created: '2026-12-20T10:00:01.0000000Z' },
];
const TREE = [{ pid: CHECK, name: 'node.exe' }, { pid: 4300, name: 'dart.exe' }];

/** The answer of a supervisor cut with `pidFile` as its pid file, after `write` was called with the path of that file; and the pids the runner ended. */
function answerOfCut(pidFile, write) {
  const ended = [];
  const launch = (request) => {
    writeFileSync(request.pidFile, JSON.stringify(pidFile));
    write(request.pidFile);
    return { status: 1, stdout: '', stderr: 'cut\n' };
  };
  const end = (targets) => {
    ended.push(...targets.map(({ pid }) => pid));
    return { ended: targets };
  };
  const answer = runEndingTree('node', ['x'], { timeoutMs: 1500 }, { launch, platform: 'win32', take: () => LIST, end, probe: () => false, ...countedClock({ fast: true }) });
  return { answer, ended };
}

test('a supervisor cut after it ended the running tree at the limit is answered from its record, with its run time and the processes it ended', () => {
  const { answer, ended } = answerOfCut({ pid: CHECK, ended: true }, (file) => recordLimit(file, { durationMs: 1510, ended: TREE }));

  assert.deepEqual(answer, { ok: false, status: null, timedOut: true, durationMs: 1510, ended: TREE, stdout: '', stderr: `cut\n${ENDED}node.exe (${CHECK}), dart.exe (4300)\n` });
  assert.deepEqual(ended, []);
});

test('a supervisor cut at the limit before the check was seen to exit has the tree of the check ended again by id and creation time', () => {
  const { answer, ended } = answerOfCut(PID_FILE, (file) => recordLimit(file, { durationMs: 1510, ended: [], unlisted: 'powershell refused' }));

  assert.deepEqual([answer.ok, answer.status, answer.timedOut], [false, null, true]);
  assert.deepEqual(ended, [CHECK, 4300]);
});

test('a record that is not whole counts as none, so a check that ended by itself stays a plain failure of its supervisor', () => {
  const { answer, ended } = answerOfCut({ pid: CHECK, ended: true }, (file) => writeFileSync(`${file}.limit`, '{"ended":'));

  assert.deepEqual([answer.ok, answer.status, answer.timedOut], [false, 1, false]);
  assert.deepEqual(ended, []);
});
