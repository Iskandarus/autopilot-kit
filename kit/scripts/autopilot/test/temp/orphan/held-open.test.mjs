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
import { endGrandchild, grandchildPid, realSleep } from '../grandchild.mjs';

const GRANDCHILD = "require('node:fs').writeFileSync('grandchild.pid', String(process.pid)); setInterval(() => {}, 1000); setTimeout(() => process.exit(), 120000);";

const HOLD = `import { spawn } from 'node:child_process';\nspawn(process.execPath, ['-e', ${JSON.stringify(GRANDCHILD)}], { stdio: 'inherit', detached: process.platform === 'win32', windowsHide: true }).unref();\nprocess.exit(0);\n`;

const POLL_MS = 25;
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
  raw.checks.always = [{ name: 'hold', run: ['node', 'hold.mjs'], timeoutMinutes: 0.5 }];
  useConfig(validConfig(raw));
  return { folder, checks: scriptChecks(folder), log: join(folder, 'checks.log') };
}

function goneWithin(pid, boundMs) {
  for (let waited = 0; waited < boundMs; waited += POLL_MS) {
    try {
      process.kill(pid, 0);
    } catch {
      return true;
    }
    realSleep(POLL_MS);
  }
  return false;
}

function assertHeldTreeEnded() {
  const { folder, checks, log } = holdGate();
  try {
    const { failures, timedOut } = runGate(checks, log);

    assert.deepEqual(failures, []);
    assert.deepEqual(timedOut, []);
    const written = readFileSync(log, 'utf8');
    assert.match(written, /=> hold passed\n/);
    assert.match(written, /the tree of (pid|process group) \d+.*, which held the output open, was ended\n/);
    const pid = grandchildPid(folder);
    assert.ok(pid, 'the process holding the output wrote its pid');
    assert.ok(goneWithin(pid, GONE_BOUND_MS), `the grandchild ${pid} is gone`);
    assert.throws(() => process.kill(pid, 0));
  } finally {
    endGrandchild(folder);
  }
}

test('TC-held-open-tree-01 on Windows a check that exits 0 while a detached grandchild holds its stdout passes, and the grandchild tree is ended', { skip: !onWindows }, assertHeldTreeEnded);

test('TC-held-open-tree-02 on POSIX a check that exits 0 while a grandchild in its process group holds its stdout passes, and the group is ended', { skip: onWindows }, assertHeldTreeEnded);
