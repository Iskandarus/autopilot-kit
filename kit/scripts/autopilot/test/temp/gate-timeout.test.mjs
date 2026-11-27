import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { useConfig } from '../../config/active.mjs';
import { validConfig } from '../../config/load.mjs';
import { runGate, scriptChecks } from '../../gates.mjs';
import { SETTLE_MS } from '../../process-tree/run.mjs';
import { sandboxConfig } from '../config/support.mjs';
import { endGrandchild, grandchildPid } from './grandchild.mjs';

const GRANDCHILD = "require('node:fs').writeFileSync('grandchild.pid', String(process.pid)); setInterval(() => {}, 1000); setTimeout(() => process.exit(), 20000);";

const SCRIPTS = {
  'tree.mjs': `import { spawn } from 'node:child_process';\nspawn(process.execPath, ['-e', ${JSON.stringify(GRANDCHILD)}], { stdio: 'inherit' });\n`,
  'alive.mjs': "import { readFileSync } from 'node:fs';\nconst pid = Number(readFileSync('grandchild.pid', 'utf8'));\ntry {\n  process.kill(pid, 0);\n  process.exit(1);\n} catch {\n  process.exit(0);\n}\n",
  'done.mjs': "setTimeout(() => console.log('done'), 200);\n",
  'three.mjs': 'process.exitCode = 3;\n',
  'hold.mjs': `import { spawn } from 'node:child_process';\nimport { writeFileSync } from 'node:fs';\nspawn(process.execPath, ['-e', ${JSON.stringify(GRANDCHILD)}], { stdio: 'inherit', detached: process.platform === 'win32' }).unref();\nwriteFileSync('exited.at', String(Date.now()));\nprocess.exit(0);\n`,
};

const HOLD_LIMIT_MS = 12000;

const CHECKS = {
  tree: { name: 'tree', run: ['node', 'tree.mjs'], timeoutMinutes: 0.025 },
  alive: { name: 'alive', run: ['node', 'alive.mjs'] },
  done: { name: 'done', run: ['node', 'done.mjs'], timeoutMinutes: 0.5 },
  three: { name: 'three', run: ['node', 'three.mjs'] },
  hold: { name: 'hold', run: ['node', 'hold.mjs'], timeoutMinutes: 0.2 },
};

let previous;

before(() => {
  previous = useConfig(null);
});

after(() => useConfig(previous));

function gateOf(...names) {
  const folder = mkdtempSync(join(tmpdir(), 'gate-timeout-'));
  for (const [name, script] of Object.entries(SCRIPTS)) writeFileSync(join(folder, name), script);
  const raw = sandboxConfig();
  raw.checks.always = names.map((name) => CHECKS[name]);
  useConfig(validConfig(raw));
  return { folder, checks: scriptChecks(folder), log: join(folder, 'checks.log') };
}

test('TC-check-timeout-tree-01 a check past its limit is ended with its child and grandchild and answered as timed out', () => {
  const { folder, checks, log } = gateOf('tree');
  try {
    const started = Date.now();

    const { failures, timedOut } = runGate(checks, log);

    assert.ok(Date.now() - started < 10000, `the gate took ${Date.now() - started} ms`);
    const pid = grandchildPid(folder);
    assert.ok(pid, 'the grandchild wrote its pid');
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
    assert.deepEqual(timedOut, ['tree']);
    assert.deepEqual(failures, ['tree']);
    assert.match(readFileSync(log, 'utf8'), /=> tree timed out after 1\.5 s \(limit 1\.5 s\)\n/);
  } finally {
    endGrandchild(folder);
  }
});

test('TC-check-timeout-tree-02 the check after a timed-out one starts only when no process of the first is alive', () => {
  const { folder, checks, log } = gateOf('tree', 'alive');
  try {
    const { failures, timedOut } = runGate(checks, log);

    assert.deepEqual(failures, ['tree']);
    assert.deepEqual(timedOut, ['tree']);
    assert.match(readFileSync(log, 'utf8'), /=> alive passed\n/);
  } finally {
    endGrandchild(folder);
  }
});

test('TC-check-timeout-tree-03 a check under its limit is untouched, and a failing check is a failure and no timeout', () => {
  const { checks, log } = gateOf('done', 'three');

  const { failures, timedOut } = runGate(checks, log);

  const written = readFileSync(log, 'utf8');
  assert.match(written, /^done$/m);
  assert.match(written, /=> done passed\n/);
  assert.deepEqual(failures, ['three']);
  assert.match(written, /=> three failed with 3\n/);
  assert.deepEqual(timedOut, []);
});

test('TC-check-timeout-tree-07 a check that exits while a process it started holds its output passes within the settle time, and no tree is ended', () => {
  const { folder, checks, log } = gateOf('hold');
  try {
    const { failures, timedOut } = runGate(checks, log);

    const sinceExit = Date.now() - Number(readFileSync(join(folder, 'exited.at'), 'utf8'));
    assert.ok(sinceExit < SETTLE_MS + 1500 && sinceExit < HOLD_LIMIT_MS / 2, `the gate returned ${sinceExit} ms after the check exited`);
    assert.deepEqual(failures, []);
    assert.deepEqual(timedOut, []);
    const written = readFileSync(log, 'utf8');
    assert.match(written, /=> hold passed\n/);
    assert.match(written, /the output was still held open after the check exited/);
    const pid = grandchildPid(folder);
    assert.ok(pid, 'the process holding the output wrote its pid');
    assert.doesNotThrow(() => process.kill(pid, 0), 'the process holding the output was not ended');
  } finally {
    endGrandchild(folder);
  }
});

function startGrandchild(folder, body) {
  const code = `const { spawn } = require('node:child_process'); const child = spawn(process.execPath, ['-e', ${JSON.stringify(body)}], { detached: true, stdio: 'ignore' }); child.unref(); console.log(child.pid);`;
  const pid = Number(spawnSync(process.execPath, ['-e', code], { encoding: 'utf8' }).stdout);
  writeFileSync(join(folder, 'grandchild.pid'), String(pid));
  return pid;
}

const LIVES_20_S = 'setTimeout(() => {}, 20000)';

const EXIT_DELAY_MS = 400;

function exitsAfterRelease(releaseFile) {
  return `const fs = require('node:fs'); const watch = setInterval(() => { if (fs.existsSync(${JSON.stringify(releaseFile)})) { clearInterval(watch); setTimeout(() => process.exit(), ${EXIT_DELAY_MS}); } }, 10); setTimeout(() => process.exit(), 20000);`;
}

test('TC-gate-timeout-leftover-01 the end of a test waits until the killed grandchild is gone', () => {
  const folder = mkdtempSync(join(tmpdir(), 'gate-timeout-'));
  const release = join(folder, 'release');
  const pid = startGrandchild(folder, exitsAfterRelease(release));
  assert.doesNotThrow(() => process.kill(pid, 0));
  const boundMs = 8000;
  const started = Date.now();

  endGrandchild(folder, { kill: () => writeFileSync(release, ''), boundMs });

  const elapsed = Date.now() - started;
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  assert.ok(elapsed >= EXIT_DELAY_MS && elapsed < boundMs, `the wait took ${elapsed} ms`);
});

test('TC-gate-timeout-leftover-02 a grandchild still alive at the bound fails the test with its pid', () => {
  const folder = mkdtempSync(join(tmpdir(), 'gate-timeout-'));
  const pid = startGrandchild(folder, LIVES_20_S);
  try {
    const started = Date.now();

    assert.throws(() => endGrandchild(folder, { kill() {}, boundMs: 300 }), (error) => error.message.includes(String(pid)));

    assert.ok(Date.now() - started < 2000);
  } finally {
    process.kill(pid);
  }
});

test('TC-gate-timeout-leftover-03 with no grandchild, or one already gone, the end returns at once and kills nothing', () => {
  const folder = mkdtempSync(join(tmpdir(), 'gate-timeout-'));
  const killed = [];
  const fakeKill = (pid) => killed.push(pid);

  const noFileStarted = performance.now();
  endGrandchild(folder, { kill: fakeKill });
  const noFileMs = performance.now() - noFileStarted;
  writeFileSync(join(folder, 'grandchild.pid'), '2147483646');
  const goneStarted = performance.now();
  endGrandchild(folder, { kill: fakeKill });
  const goneMs = performance.now() - goneStarted;

  assert.ok(noFileMs + goneMs < 100, `the waits took ${noFileMs + goneMs} ms`);
  assert.deepEqual(killed, []);
});
