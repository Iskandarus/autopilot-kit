import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { visibleWindowCount } from '../../support/desktop/visible-windows.mjs';
import { runEndingTree } from '../../../process-tree/run.mjs';
import { endProcesses } from '../../../process-tree/table/processes.mjs';
import { standInList } from '../../process-tree/exits/stand-in-list.mjs';
import { grandchildPid, realSleep, waitForFile, waitUntilGone } from '../grandchild.mjs';

const SUPERVISOR = fileURLToPath(new URL('../../../process-tree/supervise.mjs', import.meta.url));

const GRANDCHILD = "require('node:fs').writeFileSync('grandchild.pid', String(process.pid)); setInterval(() => {}, 1000); setTimeout(() => process.exit(), 120000);";

const CHECK = `import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
if (process.argv[3] === 'slow') await new Promise((resolve) => setTimeout(resolve, 60000));
writeFileSync('own.pid', String(process.pid));
if (process.argv[2]) writeFileSync('seen.json', readFileSync(process.argv[2], 'utf8'));
console.log('first output');
if (process.argv[3] !== 'alone' && process.argv[3] !== 'quick' && process.argv[3] !== 'slow') spawn(process.execPath, ['-e', ${JSON.stringify(GRANDCHILD)}], { stdio: 'ignore', windowsHide: true });
if (process.argv[3] !== 'quick') setTimeout(() => process.exit(), 120000);
`;

const LAUNCHER = "const { spawn } = require('node:child_process'); const check = spawn(process.execPath, ['check.mjs'], { detached: true, stdio: 'ignore', windowsHide: true });\nprocess.stdout.write(String(check.pid));\ncheck.unref();";

const HOOK = "import { existsSync } from 'node:fs';\nsetInterval(() => { if (existsSync('grandchild.pid')) process.kill(process.pid, 'SIGKILL'); }, 10);\n";

function folderOf() {
  const folder = mkdtempSync(join(tmpdir(), 'tree-orphan-'));
  writeFileSync(join(folder, 'check.mjs'), CHECK);
  return folder;
}

function fakeClock() {
  let time = 0;
  const sleeps = [];
  const now = () => time;
  const sleep = (ms) => {
    sleeps.push(ms);
    time += ms;
    realSleep(ms);
  };
  return { sleeps, injected: { now, sleep } };
}

function startTree(folder) {
  const launched = spawnSync(process.execPath, ['-e', LAUNCHER], { cwd: folder, env: standInList(folder).envOf(), encoding: 'utf8', windowsHide: true });
  const ownerPid = Number(launched.stdout);
  waitForFile(join(folder, 'own.pid'), { ownerPid });
  waitForFile(join(folder, 'grandchild.pid'), { ownerPid });
  return checkPid(folder);
}

function startTimedTree(folder) {
  const launched = Date.now();
  const pid = startTree(folder);
  return { pid, launched, started: Date.now() };
}

function checkPid(folder) {
  return Number(readFileSync(join(folder, 'own.pid'), 'utf8'));
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function endAll(folder) {
  standInList(folder).endAll();
}

function writePidFile(request, { pid, ...record }) {
  writeFileSync(request.pidFile, JSON.stringify({ pid, ...record }));
}

function runWith(folder, launch, clock) {
  return runEndingTree('node', ['check.mjs'], { cwd: folder, timeoutMs: 30000 }, { launch, take: standInList(folder).take, ...clock.injected });
}

function assertGone(pid, name) {
  waitUntilGone(pid);
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' }, `${name} pid ${pid} is gone`);
}

function assertTreeGone(folder) {
  assertGone(checkPid(folder), 'check');
  assertGone(grandchildPid(folder), 'grandchild');
}

test('TC-cut-supervisor-tree-01 a supervisor cut before it answers has the tree of its check ended and the answer says timed out', () => {
  const folder = folderOf();
  const clock = fakeClock();
  let pidFolder;
  try {
    const answer = runWith(folder, (request) => {
      pidFolder = dirname(request.pidFile);
      writePidFile(request, startTimedTree(folder));
      return { status: null, stdout: '', error: { code: 'ETIMEDOUT', message: 'spawnSync ETIMEDOUT' } };
    }, clock);

    assert.equal(answer.ok, false);
    assert.equal(answer.timedOut, true);
    assertTreeGone(folder);
    assert.ok(clock.sleeps.length >= 1, 'the runner waited for the pid to go');
    assert.equal(existsSync(pidFolder), false);
  } finally {
    endAll(folder);
  }
});

test('TC-hidden-test-windows-01 the grandchild of a detached check with no console has no visible window', { skip: process.platform !== 'win32' && 'windows are listed on Windows only' }, () => {
  const folder = folderOf();
  try {
    startTree(folder);

    assert.equal(visibleWindowCount(grandchildPid(folder)), 0);
  } finally {
    endAll(folder);
  }
});

const EXITS_WITHOUT_ANSWER = [
  { status: 1, stdout: '', stderr: 'boom', expected: /boom/ },
  { status: null, signal: 'SIGKILL', stdout: '', stderr: 'killed text', expected: /killed text/ },
  { status: null, stdout: '', stderr: 'too loud', error: { code: 'ENOBUFS', message: 'spawnSync ENOBUFS' }, expected: /too loud[\s\S]*ENOBUFS/ },
];

for (const { expected, ...result } of EXITS_WITHOUT_ANSWER) {
  test(`TC-cut-supervisor-tree-02 a supervisor that exits with no answer (${result.stderr}) has the tree of its check ended and its text kept`, () => {
    const folder = folderOf();
    try {
      const answer = runWith(folder, (request) => {
        writePidFile(request, startTimedTree(folder));
        return result;
      }, fakeClock());

      assert.equal(answer.ok, false);
      assert.equal(answer.timedOut, true);
      assert.match(answer.stderr, expected);
      assertTreeGone(folder);
    } finally {
      endAll(folder);
    }
  });
}

for (const [label, ended] of [['no pid file', false], ['a pid file marked ended', true]]) {
  test(`TC-cut-supervisor-tree-03 with no answer and ${label}, nothing is killed and the answer is the supervisor's failure`, () => {
    const bystander = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { stdio: 'ignore', windowsHide: true });
    const kills = [];
    try {
      const answer = runEndingTree('node', ['x'], { timeoutMs: 30000 }, {
        launch: (request) => {
          if (ended) writePidFile(request, { pid: bystander.pid, ended: true });
          return { status: 3, stdout: '', stderr: 'supervisor text' };
        },
        kill: (pid) => kills.push(pid),
        ...fakeClock().injected,
      });

      assert.deepEqual(kills, []);
      assert.equal(alive(bystander.pid), true);
      assert.equal(answer.ok, false);
      assert.equal(answer.status, 3);
      assert.match(answer.stderr, /supervisor text/);
      assert.notEqual(answer.timedOut, true);
    } finally {
      bystander.kill();
    }
  });
}

test('TC-cut-supervisor-tree-04 the answer of a supervisor that answered is passed through and no tree is killed', () => {
  for (const [outcome, expected] of [
    [{ status: 0, timedOut: false, durationMs: 700, stdout: 'ok', stderr: '' }, { ok: true }],
    [{ status: null, timedOut: true, durationMs: 1500, stdout: '', stderr: '' }, { ok: false }],
  ]) {
    const kills = [];
    let pidFolder;

    const answer = runEndingTree('node', ['x'], { timeoutMs: 30000 }, {
      launch: (request) => {
        pidFolder = dirname(request.pidFile);
        return { status: 0, stdout: JSON.stringify(outcome) };
      },
      kill: (pid) => kills.push(pid),
      ...fakeClock().injected,
    });

    assert.deepEqual(answer, { ...expected, ...outcome });
    assert.deepEqual(kills, []);
    assert.equal(existsSync(pidFolder), false);
  }
});

test('TC-cut-supervisor-tree-05 a real supervisor killed while its check runs has the tree of the check ended by the runner', () => {
  const folder = folderOf();
  const hook = join(folder, 'hook.mjs');
  writeFileSync(hook, HOOK);
  try {
    const answer = runEndingTree('node', ['check.mjs'], { cwd: folder, env: standInList(folder).envOf(), timeoutMs: 30000 }, {
      take: standInList(folder).take,
      launch: (request, options) => spawnSync(process.execPath, ['--import', pathToFileURL(hook).href, SUPERVISOR, JSON.stringify(request)], options),
      ...fakeClock().injected,
    });

    assert.equal(answer.timedOut, true);
    assertTreeGone(folder);
  } finally {
    endAll(folder);
  }
});

/** How long the supervisor waits for the ended check to go; it answers as soon as the check is gone. */
const SETTLE_MS = 60000;

function supervise(folder, timeoutMs, mode) {
  const pidFile = join(folder, 'pids.json');
  const request = { command: 'node', args: ['check.mjs', pidFile, mode], timeoutMs, settleMs: SETTLE_MS, keepBytes: 100000, pidFile };
  const supervised = spawnSync(process.execPath, [SUPERVISOR, JSON.stringify(request)], { cwd: folder, env: standInList(folder).envOf(), encoding: 'utf8', windowsHide: true });
  return { outcome: JSON.parse(supervised.stdout), file: JSON.parse(readFileSync(pidFile, 'utf8')) };
}

test('TC-cut-supervisor-tree-06 the supervisor writes the pid of the check before its first output and marks it ended after a normal exit and a limit-kill', () => {
  const normal = folderOf();
  const limited = folderOf();
  try {
    const first = supervise(normal, 1800000, 'quick');
    const seen = JSON.parse(readFileSync(join(normal, 'seen.json'), 'utf8'));

    assert.equal(first.outcome.status, 0);
    assert.deepEqual(seen, { pid: checkPid(normal), launched: seen.launched, started: seen.started });
    assert.ok(Number.isInteger(seen.launched) && seen.launched <= seen.started, 'the file says when the check was launched and started');
    assert.deepEqual(first.file, { pid: checkPid(normal), ended: true });

    const second = supervise(limited, 1500, 'alone');

    assert.equal(second.outcome.timedOut, true);
    assert.deepEqual(second.file, { pid: second.file.pid, ended: true });
    assert.ok(second.file.pid > 0);
    if (existsSync(join(limited, 'own.pid'))) assert.equal(second.file.pid, checkPid(limited));
  } finally {
    endAll(normal);
    endAll(limited);
  }
});

test('TC-load-proof-tree-tests-04 a check killed at the limit before it writes anything leaves its pid marked ended in the supervisor file', () => {
  const folder = folderOf();
  try {
    const { outcome, file } = supervise(folder, 300, 'slow');

    assert.equal(outcome.timedOut, true);
    assert.ok(Number.isInteger(file.pid) && file.pid > 0);
    assert.deepEqual(file, { pid: file.pid, ended: true });
    assertGone(file.pid, 'check');
    assert.equal(existsSync(join(folder, 'own.pid')), false);
  } finally {
    endAll(folder);
  }
});

test('a supervisor whose tree is ended but whose pid is still running at the bound names that pid in the answer', () => {
  const sleeps = [];
  let time = 0;
  const launched = Date.parse('2026-12-20T10:00:00.000Z');
  const ownRow = { pid: process.pid, ppid: 1, name: 'node.exe', commandLine: 'node', created: '2026-12-20T10:00:00.0010000Z' };
  const answer = runEndingTree('node', ['x'], { timeoutMs: 30000 }, {
    launch: (request) => {
      writePidFile(request, { pid: process.pid, launched, started: launched + 4 });
      return { status: null, stdout: '', stderr: 'cut\n' };
    },
    kill: () => {},
    take: () => [ownRow],
    end: (targets, options) => endProcesses(targets, { ...options, take: () => [ownRow], kill: () => 0 }),
    now: () => time,
    sleep: (ms) => {
      sleeps.push(ms);
      time += 1000;
    },
  });

  assert.equal(answer.timedOut, true);
  assert.equal(answer.stderr, `cut\nthe check with pid ${process.pid} was still running after its tree was ended\n`);
  assert.equal(sleeps.length, 10, 'the runner waited up to the bound on the fake clock');
});

function fakeWait(onSleep) {
  let time = 0;
  const sleeps = [];
  return { sleeps, total: () => time, options: { now: () => time, sleep: (ms) => { sleeps.push(ms); time += ms; onSleep?.(time); } } };
}

test('TC-load-proof-tree-tests-01 a pid file written 30000 ms late by a live owner is waited for on the fake clock', () => {
  const folder = mkdtempSync(join(tmpdir(), 'tree-wait-'));
  try {
    const file = join(folder, 'grandchild.pid');
    const clock = fakeWait((time) => { if (time >= 30000) writeFileSync(file, '1'); });
    waitForFile(file, { ownerPid: 1, isAlive: () => true, ...clock.options });

    assert.ok(Math.abs(clock.total() - 30000) <= 25);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('TC-load-proof-tree-tests-02 a pid file that a live owner never writes fails after the 120000 ms ceiling on the fake clock', () => {
  const file = join(tmpdir(), 'tree-wait-never', 'grandchild.pid');
  const clock = fakeWait();

  assert.throws(() => waitForFile(file, { ownerPid: 1, boundMs: 120000, isAlive: () => true, ...clock.options }), { message: `${file} was written` });
  assert.ok(Math.abs(clock.total() - 120000) <= 25);
});

test('TC-load-proof-tree-tests-03 a pid file whose owner exited without writing it fails within one poll and names the owner', () => {
  const file = join(tmpdir(), 'tree-wait-never', 'grandchild.pid');
  const clock = fakeWait();

  assert.throws(() => waitForFile(file, { ownerPid: 4321, isAlive: () => false, ...clock.options }), { message: /owner pid 4321 exited first/ });
  assert.ok(clock.total() <= 25);
});
