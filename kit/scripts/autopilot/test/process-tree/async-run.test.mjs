import { TEMP } from '../support/temp.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { alive } from '../../process-tree/end.mjs';
import { runEndingTreeAsync } from '../../process-tree/run.mjs';
import { realSleep } from '../temp/grandchild.mjs';
import { slowClock } from './exits/real-check.mjs';
import { standInList } from './exits/stand-in-list.mjs';

const EXITS_LATER = "setTimeout(() => { process.stdout.write('done'); process.exit(3); }, 300);";

test('the async run answers the exit code and output of a real command while the event loop keeps turning', async () => {
  let ticks = 0;
  const ticking = setInterval(() => { ticks += 1; }, 20);
  try {
    const folder = mkdtempSync(join(TEMP, 'async-run-'));
    writeFileSync(join(folder, 'later.mjs'), EXITS_LATER);
    const result = await runEndingTreeAsync('node', ['later.mjs'], { cwd: folder, timeoutMs: 60000 });

    assert.equal(result.ok, false);
    assert.equal(result.status, 3);
    assert.equal(result.timedOut, false);
    assert.equal(result.stdout, 'done');
    assert.ok(ticks > 0, 'a timer fired while the command ran');
  } finally {
    clearInterval(ticking);
  }
});

test('the async run answers a timed-out outcome only after the root pid is gone, ends nothing itself, and removes its pid folder', async () => {
  const events = [];
  let pidFile = null;
  const launch = async (request, options) => {
    pidFile = request.pidFile;
    events.push(`launch ${options.timeout}`);
    writeFileSync(request.pidFile, JSON.stringify({ pid: 4242, ended: true }));
    return { status: 0, stdout: JSON.stringify({ status: null, timedOut: true, durationMs: 1500, stdout: '', stderr: '' }) };
  };
  const waits = { kill: (pid) => events.push(`end ${pid}`), now: () => 0, sleep: () => {}, probe: () => false };

  const result = await runEndingTreeAsync('node', ['x'], { timeoutMs: 1500 }, { launch, ...waits });

  assert.deepEqual([result.ok, result.timedOut], [false, true]);
  assert.deepEqual(events, ['launch 61500']);
  assert.equal(existsSync(dirname(pidFile)), false);
});

/** Runs `script` of `folder` through the real supervisor, its process list the stand-in in both places; `endAll` ends what it left. */
function runStandingIn(folder, script, options) {
  const standIn = standInList(folder);
  const running = runEndingTreeAsync('node', [script], { cwd: folder, env: standIn.envOf(), ...options }, { take: standIn.take, ...slowClock });
  return { running, endAll: standIn.endAll };
}

const WAITS = "import { renameSync, writeFileSync } from 'node:fs'; writeFileSync('part', String(process.pid)); renameSync('part', 'pid'); setInterval(() => {}, 1000);";

test('an abort of the signal ends the tree of the running command before the async run answers', async () => {
  const folder = mkdtempSync(join(TEMP, 'async-abort-'));
  writeFileSync(join(folder, 'waits.mjs'), WAITS);
  const stopping = new AbortController();
  const { running, endAll } = runStandingIn(folder, 'waits.mjs', { timeoutMs: 60000, signal: stopping.signal });
  const started = join(folder, 'pid');
  const polling = setInterval(() => {
    if (!existsSync(started)) return;
    clearInterval(polling);
    stopping.abort('SIGINT');
  }, 20);
  try {
    const result = await running;

    assert.equal(result.ok, false);
    assert.match(result.stderr, /aborted/);
    assert.equal(alive(Number(readFileSync(started, 'utf8'))), false);
  } finally {
    clearInterval(polling);
    endAll();
  }
});

const HOUR_MS = 60 * 60 * 1000;
const WAITS_UNDER = "import { renameSync, writeFileSync } from 'node:fs'; writeFileSync('part', JSON.stringify([process.pid, process.ppid])); renameSync('part', 'pids'); setInterval(() => {}, 1000);";

/** Runs a command that waits for ever with the limit `over`, calling `onceUp({ over, stopping, supervisor })` when it is up; answers the result and the pid of the command. */
async function limited(onceUp, { timeoutMs = HOUR_MS } = {}) {
  const folder = mkdtempSync(join(TEMP, 'async-over-'));
  writeFileSync(join(folder, 'waits.mjs'), WAITS_UNDER);
  const [over, stopping] = [new AbortController(), new AbortController()];
  const { running, endAll } = runStandingIn(folder, 'waits.mjs', { timeoutMs, signal: stopping.signal, over: over.signal });
  const pids = () => JSON.parse(readFileSync(join(folder, 'pids'), 'utf8'));
  const polling = setInterval(() => {
    if (!existsSync(join(folder, 'pids'))) return;
    clearInterval(polling);
    onceUp({ over, stopping, supervisor: pids()[1] });
  }, 20);
  try {
    const result = await running;
    const [pid] = pids();
    return { result, pid, lived: alive(pid) };
  } finally {
    clearInterval(polling);
    endAll();
  }
}

test('a limit reached outside ends the running command as its own limit does, after the time it really ran', async () => {
  const { result, pid, lived } = await limited(({ over }) => over.abort());

  assert.deepEqual([result.ok, result.status, result.timedOut], [false, null, true]);
  assert.ok(result.durationMs < HOUR_MS);
  assert.match(result.stderr, new RegExp(`was ended on its time limit: .*\\b${pid}\\b`));
  assert.equal(lived, false);
});

test('a limit reached before the command was started ends it once it is, together with its own limit too', async () => {
  const folder = mkdtempSync(join(TEMP, 'async-early-'));
  writeFileSync(join(folder, 'waits.mjs'), WAITS);
  for (const timeoutMs of [HOUR_MS, 1]) {
    const { running, endAll } = runStandingIn(folder, 'waits.mjs', { timeoutMs, over: AbortSignal.abort() });
    try {
      const result = await running;

      assert.deepEqual([result.ok, result.status, result.timedOut], [false, null, true]);
      assert.equal(result.stderr.split('was ended on its time limit').length, 2);
    } finally {
      endAll();
    }
  }
});

test('a stop that comes after the limit was reached still ends everything at once', async () => {
  const { result, lived } = await limited(({ over, stopping }) => {
    over.abort();
    stopping.abort('SIGINT');
  });

  assert.equal(result.ok, false);
  assert.match(result.stderr, /aborted/);
  assert.equal(lived, false);
});

test('a limit reached once the supervisor is gone breaks nothing, and the command is ended', async () => {
  const { result, lived } = await limited(({ over, supervisor }) => {
    process.kill(supervisor, 'SIGKILL');
    realSleep(300);
    over.abort();
  });

  assert.equal(result.ok, false);
  assert.equal(lived, false);
});

test('a limit reached as the command has answered changes nothing', async () => {
  const folder = mkdtempSync(join(TEMP, 'async-late-'));
  writeFileSync(join(folder, 'later.mjs'), EXITS_LATER);
  const over = new AbortController();
  const result = await runEndingTreeAsync('node', ['later.mjs'], { cwd: folder, timeoutMs: HOUR_MS, over: over.signal });
  over.abort();

  assert.deepEqual([result.status, result.timedOut, result.stdout], [3, false, 'done']);
});
