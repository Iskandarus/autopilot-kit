import { TEMP } from '../support/temp.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { runOne, runOneAsync } from '../../checks/run.mjs';
import { alive } from '../../process-tree/end.mjs';
import { endedLine, endNamingTree, LIST_BOUND_MS } from '../../process-tree/names.mjs';
import { runEndingTree, runEndingTreeAsync } from '../../process-tree/run.mjs';
import { snapshot } from '../../process-tree/table/processes.mjs';
import { waitUntilGone } from '../temp/grandchild.mjs';
import { realCheck } from './exits/real-check.mjs';

const waits = { kill: () => {}, now: () => 0, sleep: () => {}, probe: () => false };
const processes = [{ pid: 4242, name: 'dart.exe' }, { pid: 4300, name: 'flutter_tester.exe' }];

const launchAnswering = (outcome) => {
  const answer = (request) => {
    writeFileSync(request.pidFile, JSON.stringify({ pid: 4242, ended: true }));
    return { status: 0, stdout: JSON.stringify({ status: null, timedOut: true, durationMs: 1500, stdout: '', stderr: '', ...outcome }) };
  };
  return { sync: answer, async: async (request) => answer(request) };
};

test('TC-tree-names-01 a timeout answers the processes it ended and one stderr line naming them', async () => {
  const launch = launchAnswering({ ended: processes });
  const line = 'the tree of the check was ended on its time limit: dart.exe (4242), flutter_tester.exe (4300)\n';

  const sync = runEndingTree('node', ['x'], { timeoutMs: 1500 }, { launch: launch.sync, ...waits });
  const async = await runEndingTreeAsync('node', ['x'], { timeoutMs: 1500 }, { launch: launch.async, ...waits });

  for (const result of [sync, async]) {
    assert.equal(result.ok, false);
    assert.equal(result.timedOut, true);
    assert.deepEqual(result.ended, processes);
    assert.equal(result.stderr, line);
  }
});

test('TC-tree-names-02 the line names the first 20 processes by pid and the answer keeps all 25', () => {
  const ended = Array.from({ length: 25 }, (_, index) => ({ pid: 5000 - index, name: `p${index}.exe` }));
  const launch = launchAnswering({ ended });

  const result = runEndingTree('node', ['x'], { timeoutMs: 1500 }, { launch: launch.sync, ...waits });

  const smallest = [...ended].sort((a, b) => a.pid - b.pid).slice(0, 20).map(({ pid, name }) => `${name} (${pid})`);
  assert.equal(result.stderr, `the tree of the check was ended on its time limit: ${smallest.join(', ')}, and 5 more\n`);
  assert.equal(result.ended.length, 25);
});

test('TC-tree-names-03 a listing that throws or passes its bound still ends the tree and says it could not be listed', () => {
  const killed = [];
  const kill = (pid) => killed.push(pid);
  const refused = endNamingTree(4242, { onWindows: true, take: () => { throw new Error('powershell refused'); }, kill });

  let clock = 0;
  const slow = endNamingTree(4242, { onWindows: true, take: () => { clock += LIST_BOUND_MS + 1; return []; }, kill, now: () => clock });

  assert.deepEqual(killed, [4242, 4242]);
  assert.equal(refused.unlisted, 'powershell refused');
  assert.match(slow.unlisted, /passed its bound of 20 s/);
  const launch = launchAnswering({ unlisted: 'powershell refused' });
  const result = runEndingTree('node', ['x'], { timeoutMs: 1500 }, { launch: launch.sync, ...waits });
  assert.equal(result.stderr, 'the processes of the tree could not be listed before it was ended: powershell refused\n');
  assert.equal(result.timedOut, true);
});

test('the tree under the root is named from the listing and the others are left out', () => {
  const root = { pid: 10, ppid: 1, name: 'node.exe', created: '2026-01-01T00:00:00.000Z' };
  const list = [root, { pid: 11, ppid: 10, name: 'dart.exe', created: '2026-01-01T00:00:01.000Z' }, { pid: 12, ppid: 1, name: 'other.exe', created: '2026-01-01T00:00:00.000Z' }];
  const killed = [];

  const named = endNamingTree(10, { onWindows: true, take: () => list, kill: (pid) => killed.push(pid) });

  assert.deepEqual(named.ended, [{ pid: 10, name: 'node.exe' }, { pid: 11, name: 'dart.exe' }]);
  assert.deepEqual(killed, [10]);
});

test('off Windows the process group of the root is the one named', () => {
  const killed = [];
  assert.deepEqual(endNamingTree(77, { onWindows: false, kill: (pid) => killed.push(pid) }), { ended: [{ pid: 77, group: true }] });
  assert.deepEqual(killed, [77]);
});

test('TC-tree-list-under-load-01 a listing that answers after 8 s is still named and not reported as unlisted', () => {
  let clock = 0;
  const killed = [];
  const root = { pid: 10, ppid: 1, name: 'node.exe', created: '2026-01-01T00:00:00.000Z' };
  const child = { pid: 11, ppid: 10, name: 'dart.exe', created: '2026-01-01T00:00:01.000Z' };

  const named = endNamingTree(10, { onWindows: true, take: () => { clock += 8000; return [root, child]; }, kill: (pid) => killed.push(pid), now: () => clock });

  assert.deepEqual(named.ended, [{ pid: 10, name: 'node.exe' }, { pid: 11, name: 'dart.exe' }]);
  assert.equal(named.unlisted, undefined);
  assert.equal(endedLine(named.ended, named.unlisted).includes('could not be listed'), false);
  assert.deepEqual(killed, [10]);
});

test('TC-tree-list-under-load-02 a listing that never answers within the bound says so once and the tree is still ended', () => {
  const killed = [];
  const take = ({ timeoutMs }) => {
    assert.equal(timeoutMs, LIST_BOUND_MS);
    throw new Error('spawnSync powershell ETIMEDOUT');
  };

  const named = endNamingTree(10, { onWindows: true, take, kill: (pid) => killed.push(pid) });

  assert.equal(endedLine(named.ended, named.unlisted), 'the processes of the tree could not be listed before it was ended: spawnSync powershell ETIMEDOUT\n');
  assert.deepEqual(killed, [10]);
});

const GRANDCHILD = "import { spawn } from 'node:child_process'; import { renameSync, writeFileSync } from 'node:fs'; const g = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }); writeFileSync('pids.part', JSON.stringify([process.pid, g.pid])); renameSync('pids.part', 'pids.json'); setInterval(() => {}, 1000);";

test('TC-tree-names-04 TC-tree-list-under-load-03 a real check that outlives its limit has both its processes named and gone', { skip: process.platform !== 'win32' }, async () => {
  const folder = mkdtempSync(join(TEMP, 'tree-names-'));
  writeFileSync(join(folder, 'check.mjs'), GRANDCHILD);

  const result = await runEndingTreeAsync('node', ['check.mjs'], { cwd: folder, timeoutMs: 1000 });

  assert.equal(result.timedOut, true);
  assert.ok(existsSync(join(folder, 'pids.json')), 'the check started its grandchild');
  const pids = JSON.parse(readFileSync(join(folder, 'pids.json'), 'utf8'));
  for (const pid of pids) {
    assert.match(result.stderr, new RegExp(`\\(${pid}\\)`));
    assert.equal(alive(pid), false);
  }
});

const onWindows = process.platform === 'win32';
const ENDED = 'the tree of the check was ended on its time limit: ';
const endedLines = (text) => text.split('\n').filter((line) => line.startsWith(ENDED));
const LOCAL_LIMIT_MS = 5 * 60 * 1000;

const LIMITS = {
  'its own limit': {
    outcome: '=> held timed out after',
    run: async (real, check, log, runs) => runOne({ ...check, timeoutMs: 600 }, log, { runner: (command, args, options) => runs(runEndingTree(command, args, options, { launch: real.launch })) }),
  },
  'the limit of a run on this computer': {
    outcome: '=> held passed the limit of a run on this computer of 5 min, no verdict',
    run: (real, check, log, runs) => runOneAsync({ ...check, timeoutMs: 3 * LOCAL_LIMIT_MS }, log, {
      runner: async (command, args, options) => runs(await runEndingTreeAsync(command, args, options, { launch: real.launchAsync })),
      here: { ms: LOCAL_LIMIT_MS, minutes: 5, sleep: (ms, signal) => real.untilUp(signal), staysAs: () => null },
    }),
  },
};

for (const [limit, { outcome, run }] of Object.entries(LIMITS)) {
  test(`TC-exit-while-listed-01 a check that exits with 0 before the process list is read at ${limit} has its detached child ended and named`, { skip: !onWindows }, async () => {
    const real = realCheck({ exits: 'before the list', detached: true });
    const log = join(real.folder, 'checks.log');
    try {
      let answer;
      let childLived;
      await run(real, { name: 'held', command: 'node', args: real.args, cwd: real.folder }, log, (result) => {
        answer = result;
        childLived = alive(real.pids().child);
        return result;
      });

      assert.deepEqual([answer.ok, answer.status, answer.timedOut, childLived], [false, null, true, false]);
      const text = readFileSync(log, 'utf8');
      const lines = endedLines(text);
      assert.equal(lines.length, 1, text);
      assert.ok(lines[0].includes(`node.exe (${real.pids().child})`), lines[0]);
      assert.equal(lines[0].includes(`(${real.pids().check})`), false, lines[0]);
      assert.ok(text.includes(outcome), text);
    } finally {
      real.endAll();
    }
  });
}

test('TC-exit-while-listed-02 a check that exits after the process list is read and before its tree is ended has its detached child ended and named once', { skip: !onWindows }, () => {
  const real = realCheck({ exits: 'after the list', detached: true });
  try {
    const answer = runEndingTree('node', real.args, { cwd: real.folder, timeoutMs: 600 }, { launch: real.launch });
    const childLived = alive(real.pids().child);

    assert.equal(answer.timedOut, true);
    assert.equal(childLived, false);
    const lines = endedLines(answer.stderr);
    assert.equal(lines.length, 1, answer.stderr);
    assert.equal(lines[0].split(`node.exe (${real.pids().child})`).length, 2, lines[0]);
  } finally {
    real.endAll();
  }
});

test('TC-exit-while-listed-05 a real check still running at its limit is gone with its child, and both are named from one process list on Windows and as the process group elsewhere', async () => {
  const real = realCheck({ exits: 'never' });
  let listsOfTheRunner = 0;
  const take = (options) => {
    listsOfTheRunner += 1;
    return snapshot(options);
  };
  try {
    const limit = new AbortController();
    real.untilUp().then(() => limit.abort());
    const answer = await runEndingTreeAsync('node', real.args, { cwd: real.folder, timeoutMs: LOCAL_LIMIT_MS, over: limit.signal }, { launch: real.launchAsync, take });

    assert.deepEqual([answer.status, answer.timedOut], [null, true]);
    const { check, child } = real.pids();
    for (const pid of [check, child]) waitUntilGone(pid);
    const lines = endedLines(answer.stderr);
    assert.equal(lines.length, 1, answer.stderr);
    if (onWindows) for (const pid of [check, child]) assert.match(lines[0], new RegExp(`\\S+ \\(${pid}\\)`));
    else assert.equal(lines[0], `${ENDED}process group ${check}`);
    assert.equal(real.lists() + listsOfTheRunner, onWindows ? 1 : 0);
  } finally {
    real.endAll();
  }
});

test('TC-end-by-identity-05 a real check whose first end is refused is ended again with its child by its supervisor and never by the runner', async () => {
  const real = realCheck({ exits: 'never', refusesFirstEnd: true });
  const endsOfTheRunner = [];
  let listsOfTheRunner = 0;
  const take = (options) => {
    listsOfTheRunner += 1;
    return snapshot(options);
  };
  const kill = (pid) => endsOfTheRunner.push(pid);
  const end = (targets) => {
    endsOfTheRunner.push(...targets.map(({ pid }) => pid));
    return { ended: [] };
  };
  try {
    const limit = new AbortController();
    real.untilUp().then(() => limit.abort());
    const answer = await runEndingTreeAsync('node', real.args, { cwd: real.folder, timeoutMs: LOCAL_LIMIT_MS, over: limit.signal }, { launch: real.launchAsync, take, kill, end });

    assert.equal(real.ends(), 2, 'the supervisor ended the tree twice');
    assert.deepEqual(endsOfTheRunner, []);
    assert.deepEqual([answer.status, answer.timedOut], [null, true]);
    const { check, child } = real.pids();
    for (const pid of [check, child]) waitUntilGone(pid);
    assert.equal(real.lists() + listsOfTheRunner, onWindows ? 1 : 0);
  } finally {
    real.endAll();
  }
});
