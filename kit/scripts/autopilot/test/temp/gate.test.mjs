import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { test } from 'node:test';
import { runGate, scriptChecks } from '../../gates.mjs';
import { alive, checkFolders, releaseAndRemove } from './cleanup.mjs';

const LEAVES = "import { mkdirSync } from 'node:fs';\nimport { tmpdir } from 'node:os';\nimport { join } from 'node:path';\nmkdirSync(join(tmpdir(), 'leak-abc'));\n";

function nodeTestsRunning(script) {
  const folder = mkdtempSync(join(tmpdir(), 'gate-'));
  writeFileSync(join(folder, 'probe.mjs'), script);
  const [check] = scriptChecks(folder);
  return { check: { ...check, args: ['probe.mjs'] }, log: join(folder, 'checks.log') };
}

test('TC-tests-clean-temp-03 the node test check fails on what its run leaves in its temp folder, and removes the folder', () => {
  const { check, log } = nodeTestsRunning(LEAVES);

  const failures = runGate([check], log).failures;

  assert.deepEqual(failures, ['node --test']);
  assert.match(readFileSync(log, 'utf8'), /=> node --test passed, and left in its temp folder: leak-abc\n/);
  assert.deepEqual(checkFolders(), []);
});

const HOLDER = "setTimeout(() => { if (process.argv[2] !== 'never') require('node:fs').writeFileSync(process.argv[1], '1'); }, Number(process.argv[3])); setTimeout(() => {}, 60000);";

function holds({ delayMs, boundMs, ready = delayMs !== null }) {
  return `import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const held = join(tmpdir(), 'held');
mkdirSync(held);
const readyFile = join(process.cwd(), 'ready');
const child = spawn(process.execPath, ['-e', ${JSON.stringify(HOLDER)}, readyFile, ${JSON.stringify(ready ? 'ok' : 'never')}, ${JSON.stringify(String(delayMs ?? 0))}], { cwd: held, stdio: 'ignore', detached: true });
writeFileSync('holder.pid', String(child.pid));
const deadline = Date.now() + ${boundMs};
while (!existsSync(readyFile) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 25));
if (!existsSync(readyFile)) {
  await new Promise((resolve) => { child.once('exit', resolve); child.kill(); });
  rmSync(held, { recursive: true, force: true });
  console.error('the holder did not start within ${boundMs} ms');
  process.exit(1);
}
child.unref();
`;
}

test('TC-load-proof-tree-tests-05 TC-machine-load-03 TC-temp-gate-test-steady-01 TC-tests-clean-temp-03 a temp folder a process still holds fails the node test check with a line in its log', { skip: process.platform !== 'win32' && 'only Windows refuses to remove a folder a process works in' }, async () => {
  const before = checkFolders();
  const { check, log } = nodeTestsRunning(holds({ delayMs: 3000, boundMs: 120000 }));

  const failures = runGate([check], log).failures;

  assert.deepEqual(failures, ['node --test']);
  const pid = Number(readFileSync(join(check.cwd, 'holder.pid'), 'utf8'));
  try {
    assert.equal(existsSync(join(check.cwd, 'ready')), true);
    assert.match(readFileSync(log, 'utf8'), /=> node --test passed, and left in its temp folder: held, \S+autopilot-check-\S+ itself, still held \(E[A-Z]+\)\n/);
  } finally {
    if (alive(pid)) process.kill(pid);
    await releaseAndRemove(pid, checkFolders().filter((name) => !before.includes(name)));
  }
});

test('TC-temp-gate-test-steady-02 TC-tests-clean-temp-03 the node test check passes when its run leaves nothing, and removes the folder', () => {
  const before = checkFolders();
  const { check, log } = nodeTestsRunning("console.log('nothing left');\n");

  const failures = runGate([check], log).failures;

  assert.deepEqual(failures, []);
  assert.match(readFileSync(log, 'utf8'), /=> node --test passed\n/);
  assert.deepEqual(checkFolders().filter((name) => !before.includes(name)), []);
});

test('TC-temp-gate-test-steady-04 a holder alive for the whole window fails the cleanup naming the pid and the window, and is killed', async () => {
  const held = mkdtempSync(join(tmpdir(), 'gate-held-'));
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { cwd: held, stdio: 'ignore' });
  const exited = once(child, 'exit');
  try {
    await assert.rejects(releaseAndRemove(child.pid, [], 300), (error) => error.message.includes(String(child.pid)) && error.message.includes('300 ms'));
    await exited;
    assert.equal(alive(child.pid), false);
  } finally {
    child.kill();
    await releaseAndRemove(child.pid, [basename(held)]);
  }
});

test('TC-kit-suite-linux-04 a holder killed by the cleanup is gone once its exit event is seen', async () => {
  const held = mkdtempSync(join(tmpdir(), 'gate-held-'));
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { cwd: held, stdio: 'ignore' });
  const exited = once(child, 'exit');
  try {
    await assert.rejects(releaseAndRemove(child.pid, [], 300), (error) => error.message.includes(String(child.pid)) && error.message.includes('300 ms'));
    await exited;
    assert.equal(alive(child.pid), false);
  } finally {
    child.kill();
    await releaseAndRemove(child.pid, [basename(held)]);
  }
});

test('TC-temp-gate-test-steady-04 a held folder that outlasts the window fails the cleanup naming the folder and the pid, and is killed', { skip: process.platform !== 'win32' && 'only Windows refuses to remove a folder a process works in' }, async () => {
  const held = mkdtempSync(join(tmpdir(), 'gate-held-'));
  const name = basename(held);
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { cwd: held, stdio: 'ignore' });
  try {
    await assert.rejects(
      releaseAndRemove(child.pid, [name], 300),
      (error) => error.message.includes(name) && error.message.includes(`holder pid ${child.pid} still alive`),
    );
  } finally {
    child.kill();
    await releaseAndRemove(child.pid, [name]);
  }
});

test('TC-load-proof-tree-tests-06 a holder that never starts fails the node test check through the bound of its probe and leaves no folder', () => {
  const before = checkFolders();
  const { check, log } = nodeTestsRunning(holds({ delayMs: null, boundMs: 500 }));

  const failures = runGate([check], log).failures;

  assert.deepEqual(failures, ['node --test']);
  assert.match(readFileSync(log, 'utf8'), /the holder did not start within 500 ms\n\n=> node --test failed with 1\n/);
  assert.deepEqual(checkFolders().filter((name) => !before.includes(name)), []);
});
