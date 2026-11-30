import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runEndingTree } from '../../../process-tree/run.mjs';
import { endGrandchild, grandchildPid, realSleep } from '../grandchild.mjs';

const SUPERVISOR = fileURLToPath(new URL('../../../process-tree/supervise.mjs', import.meta.url));

const GRANDCHILD = "require('node:fs').writeFileSync('grandchild.pid', String(process.pid)); setInterval(() => {}, 1000); setTimeout(() => process.exit(), 20000);";

const CHECK = `import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
writeFileSync('own.pid', String(process.pid));
if (process.argv[2]) writeFileSync('seen.json', readFileSync(process.argv[2], 'utf8'));
console.log('first output');
if (process.argv[3] !== 'alone' && process.argv[3] !== 'quick') spawn(process.execPath, ['-e', ${JSON.stringify(GRANDCHILD)}], { stdio: 'ignore' });
if (process.argv[3] !== 'quick') setTimeout(() => process.exit(), 20000);
`;

const LAUNCHER = "const { spawn } = require('node:child_process'); spawn(process.execPath, ['check.mjs'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();";

const HOOK = "import { existsSync } from 'node:fs';\nsetInterval(() => { if (existsSync('grandchild.pid')) process.kill(process.pid, 'SIGKILL'); }, 10);\n";

const WAIT_POLLS = 400;
const POLL_MS = 25;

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

function waitFor(file) {
  for (let poll = 0; poll < WAIT_POLLS && !existsSync(file); poll += 1) realSleep(POLL_MS);
  assert.ok(existsSync(file), `${file} was written`);
}

function startTree(folder) {
  spawnSync(process.execPath, ['-e', LAUNCHER], { cwd: folder, windowsHide: true });
  waitFor(join(folder, 'grandchild.pid'));
  waitFor(join(folder, 'own.pid'));
  return checkPid(folder);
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
  if (existsSync(join(folder, 'own.pid'))) {
    try {
      process.kill(checkPid(folder));
    } catch {}
  }
  endGrandchild(folder);
}

function writePidFile(request, pid, ended) {
  writeFileSync(request.pidFile, JSON.stringify(ended ? { pid, ended: true } : { pid }));
}

function runWith(folder, launch, clock) {
  return runEndingTree('node', ['check.mjs'], { cwd: folder, timeoutMs: 30000 }, { launch, ...clock.injected });
}

function assertGone(pid, name) {
  for (let poll = 0; poll < WAIT_POLLS && alive(pid); poll += 1) realSleep(POLL_MS);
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
      writePidFile(request, startTree(folder));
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
        writePidFile(request, startTree(folder));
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
          if (ended) writePidFile(request, bystander.pid, true);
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
    const answer = runEndingTree('node', ['check.mjs'], { cwd: folder, timeoutMs: 30000 }, {
      launch: (request, options) => spawnSync(process.execPath, ['--import', pathToFileURL(hook).href, SUPERVISOR, JSON.stringify(request)], options),
      ...fakeClock().injected,
    });

    assert.equal(answer.timedOut, true);
    assertTreeGone(folder);
  } finally {
    endAll(folder);
  }
});

function supervise(folder, timeoutMs, mode) {
  const pidFile = join(folder, 'pids.json');
  const request = { command: 'node', args: ['check.mjs', pidFile, mode], timeoutMs, settleMs: 500, keepBytes: 100000, pidFile };
  const supervised = spawnSync(process.execPath, [SUPERVISOR, JSON.stringify(request)], { cwd: folder, encoding: 'utf8', windowsHide: true });
  return { outcome: JSON.parse(supervised.stdout), file: JSON.parse(readFileSync(pidFile, 'utf8')) };
}

test('TC-cut-supervisor-tree-06 the supervisor writes the pid of the check before its first output and marks it ended after a normal exit and a limit-kill', () => {
  const normal = folderOf();
  const limited = folderOf();
  try {
    const first = supervise(normal, 30000, 'quick');
    const seen = JSON.parse(readFileSync(join(normal, 'seen.json'), 'utf8'));

    assert.equal(first.outcome.status, 0);
    assert.deepEqual(seen, { pid: checkPid(normal) });
    assert.deepEqual(first.file, { pid: checkPid(normal), ended: true });

    const second = supervise(limited, 1500, 'alone');

    assert.equal(second.outcome.timedOut, true);
    assert.deepEqual(second.file, { pid: checkPid(limited), ended: true });
  } finally {
    endAll(normal);
    endAll(limited);
  }
});

test('a supervisor whose tree is ended but whose pid is still running at the bound names that pid in the answer', () => {
  const sleeps = [];
  let time = 0;
  const answer = runEndingTree('node', ['x'], { timeoutMs: 30000 }, {
    launch: (request) => {
      writePidFile(request, process.pid);
      return { status: null, stdout: '', stderr: 'cut\n' };
    },
    kill: () => {},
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
