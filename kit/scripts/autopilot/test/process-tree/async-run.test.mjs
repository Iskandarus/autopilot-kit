import { TEMP } from '../support/temp.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { alive } from '../../process-tree/end.mjs';
import { runEndingTreeAsync } from '../../process-tree/run.mjs';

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

test('the async run answers a timed-out outcome only after the root pid is gone, and removes its pid folder', async () => {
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
  assert.deepEqual(events, ['launch 61500', 'end 4242']);
  assert.equal(existsSync(dirname(pidFile)), false);
});

const WAITS = "import { renameSync, writeFileSync } from 'node:fs'; writeFileSync('part', String(process.pid)); renameSync('part', 'pid'); setInterval(() => {}, 1000);";

test('an abort of the signal ends the tree of the running command before the async run answers', async () => {
  const folder = mkdtempSync(join(TEMP, 'async-abort-'));
  writeFileSync(join(folder, 'waits.mjs'), WAITS);
  const stopping = new AbortController();
  const running = runEndingTreeAsync('node', ['waits.mjs'], { cwd: folder, timeoutMs: 60000, signal: stopping.signal });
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
  }
});
