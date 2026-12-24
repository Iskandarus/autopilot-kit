import { TEMP } from '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { LIST_BOUND_MS } from '../../../process-tree/names.mjs';
import { runEndingTreeAsync } from '../../../process-tree/run.mjs';
import { snapshot } from '../../../process-tree/table/processes.mjs';
import { alive, waitUntilGone } from '../../temp/grandchild.mjs';
import { ENDED, LIMITS, linesStarting, LOCAL_LIMIT_MS, realCheck, UNLISTED } from './real-check.mjs';
import { recordStart, standInRows } from './stand-in-list.mjs';

const onWindows = process.platform === 'win32';

/** Runs the check that exits before its list is read to a limit through `run`; the answer with whether the child lived when it was given, and the log. */
async function answerAt(run, real, waits) {
  const log = join(real.folder, 'checks.log');
  let answered;
  await run(real, { name: 'held', command: 'node', args: real.args, cwd: real.folder }, log, (answer) => {
    answered = [answer.ok, answer.status, answer.timedOut, alive(real.pids().child)];
    return answer;
  }, { ...real.waits, ...waits });
  return { answered, text: readFileSync(log, 'utf8') };
}

test('TC-stand-in-tree-list-01 the detached child of a check that exited at its own limit lives on when the end of the runner ends nothing', { skip: !onWindows }, async () => {
  const real = realCheck({ exits: 'before the list', detached: true });
  try {
    const { answered, text } = await answerAt(LIMITS['its own limit'].run, real, { end: () => ({ ended: [] }) });

    assert.deepEqual(answered, [false, null, true, true]);
    assert.deepEqual(linesStarting(text, ENDED), []);
  } finally {
    real.endAll();
  }
});

for (const [limit, { outcome, run }] of Object.entries(LIMITS)) {
  test(`TC-stand-in-tree-list-02 a check that exits at ${limit} while every read of the process list is refused is timed out, says so once and leaves its child running`, { skip: !onWindows }, async () => {
    const real = realCheck({ exits: 'before the list', detached: true, refusesLists: true });
    try {
      const { answered, text } = await answerAt(run, real);

      assert.deepEqual(answered, [false, null, true, true]);
      assert.equal(linesStarting(text, UNLISTED).length, 1, text);
      assert.deepEqual(linesStarting(text, ENDED), []);
      assert.ok(text.includes(outcome), text);
    } finally {
      real.endAll();
    }
  });
}

test('TC-stand-in-tree-list-03 a check still running at its limit is gone with its child although every read of the process list is refused', { skip: !onWindows }, async () => {
  const real = realCheck({ exits: 'never', refusesLists: true });
  try {
    const limit = new AbortController();
    real.untilUp().then(() => limit.abort());
    const answer = await runEndingTreeAsync('node', real.args, { cwd: real.folder, timeoutMs: LOCAL_LIMIT_MS, over: limit.signal }, { launch: real.launchAsync, ...real.waits });

    assert.deepEqual([answer.ok, answer.status, answer.timedOut], [false, null, true]);
    for (const pid of Object.values(real.pids())) waitUntilGone(pid);
    assert.equal(linesStarting(answer.stderr, UNLISTED).length, 1, answer.stderr);
  } finally {
    real.endAll();
  }
});

test('the stand-in list leaves out a live process that has the pid of one the test started and does not hold its file', { skip: !onWindows }, () => {
  const folder = mkdtempSync(join(TEMP, 'stranger-'));
  recordStart(folder, { pid: process.pid, ppid: process.ppid, created: new Date().toISOString() });
  writeFileSync(join(folder, `${process.pid}.live`), '');

  assert.deepEqual(standInRows(folder), []);
});

test('TC-stand-in-tree-list-05 the real process list of Windows holds this test with its parent and the time it was created', { skip: !onWindows }, (t) => {
  let list;
  try {
    list = snapshot({ timeoutMs: LIST_BOUND_MS });
  } catch (error) {
    if (error.code !== 'ETIMEDOUT') throw error;
    t.skip(`not listed in time: the process list of Windows did not come within ${LIST_BOUND_MS / 1000} s`);
    return;
  }
  const own = list.find(({ pid }) => pid === process.pid);

  assert.equal(own?.name, 'node.exe');
  assert.equal(own.ppid, process.ppid);
  assert.ok(Date.parse(own.created) <= Date.now(), own.created);
});
