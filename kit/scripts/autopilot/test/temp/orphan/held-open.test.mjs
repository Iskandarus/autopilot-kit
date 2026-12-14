import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { validConfig } from '../../../config/load.mjs';
import { runGate, scriptChecks } from '../../../gates.mjs';
import { sandboxConfig } from '../../config/support.mjs';
import { alive, countedClock, endGrandchild, grandchildPid, waitUntilGone } from '../grandchild.mjs';
import { runEndingTree } from '../../../process-tree/run.mjs';

const GRANDCHILD = "require('node:fs').writeFileSync('grandchild.pid', String(process.pid)); setInterval(() => {}, 1000); setTimeout(() => process.exit(), 600000);";

const HOLD = `import { spawn } from 'node:child_process';\nspawn(process.execPath, ['-e', ${JSON.stringify(GRANDCHILD)}], { stdio: 'inherit', detached: process.platform === 'win32', windowsHide: true }).unref();\nprocess.exit(0);\n`;

const CHECK_LIMIT_MINUTES = 30;
const POLLS_GONE = 4000;
const POLLS_NEVER = 4800;
const GONE_BOUND_MS = 10000;
const onWindows = process.platform === 'win32';

let previous;

before(() => {
  previous = useConfig(null);
});

after(() => useConfig(previous));

function holdGate() {
  const folder = mkdtempSync(join(tmpdir(), 'held-open-'));
  writeFileSync(join(folder, 'hold.mjs'), HOLD);
  const raw = sandboxConfig();
  raw.checks.always = [{ name: 'hold', run: ['node', 'hold.mjs'], timeoutMinutes: CHECK_LIMIT_MINUTES }];
  useConfig(validConfig(raw));
  return { folder, checks: scriptChecks(folder), log: join(folder, 'checks.log') };
}

const runnerOn = (waits) => (command, args, options) => runEndingTree(command, args, options, waits);

function assertHeldTreeEnded() {
  const { folder, checks, log } = holdGate();
  try {
    const { failures, timedOut } = runGate(checks, log, { runner: runnerOn(countedClock()) });

    assert.deepEqual(failures, []);
    assert.deepEqual(timedOut, []);
    const written = readFileSync(log, 'utf8');
    assert.match(written, /=> hold passed\n/);
    assert.match(written, /the tree of (pid|process group) \d+.*, which held the output open, was ended\n/);
    const pid = grandchildPid(folder);
    assert.ok(pid, 'the process holding the output wrote its pid');
    waitUntilGone(pid);
    assert.throws(() => process.kill(pid, 0));
  } finally {
    endGrandchild(folder);
  }
}

test('TC-held-open-tree-01 TC-held-open-test-steady-03 on Windows a check that exits 0 while a detached grandchild holds its stdout passes, and the grandchild tree is ended', { skip: !onWindows }, assertHeldTreeEnded);

test('TC-held-open-tree-02 TC-held-open-test-steady-03 on POSIX a check that exits 0 while a grandchild in its process group holds its stdout passes, and the group is ended', { skip: onWindows }, assertHeldTreeEnded);

test('TC-held-open-test-steady-04 a held-open tree that is not ended fails the check after 10000 ms of the counted clock and leaves the grandchild alive', () => {
  const { folder, checks, log } = holdGate();
  const clock = countedClock({ fast: true });
  try {
    const { failures, timedOut } = runGate(checks, log, { runner: runnerOn({ ...clock, kill: () => [] }) });

    assert.deepEqual(failures, ['hold']);
    assert.deepEqual(timedOut, []);
    assert.match(readFileSync(log, 'utf8'), /the output was still held open by (pid|process group) \d+ 10 s after its tree was ended\n/);
    assert.equal(clock.total(), GONE_BOUND_MS);
    assert.ok(alive(grandchildPid(folder)), 'the grandchild is still running');
  } finally {
    endGrandchild(folder);
  }
});

test('TC-held-open-test-steady-01 the wait for a pid that is gone after 4000 polls returns on the counted clock without error', () => {
  const clock = countedClock({ fast: true });
  let polls = 0;

  waitUntilGone(4242, { isAlive: () => ++polls <= POLLS_GONE, ...clock });

  assert.equal(clock.sleeps.length, POLLS_GONE);
  assert.deepEqual([...new Set(clock.sleeps)], [25]);
  assert.equal(clock.total(), 100000);
});

test('TC-held-open-test-steady-02 the wait for a pid that never goes fails naming it after 4800 sleeps, 120000 ms of the counted clock', () => {
  const clock = countedClock({ fast: true });

  assert.throws(() => waitUntilGone(4242, { isAlive: () => true, ...clock }), { message: /process 4242 was still alive 120000 ms/ });

  assert.equal(clock.sleeps.length, POLLS_NEVER);
  assert.equal(clock.total(), 120000);
});
