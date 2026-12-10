import { MINUTE, stores, tempFolder } from './support.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { alive, endTree } from '../../../process-tree/end.mjs';
import { launch as launchCommand } from '../../../resources/launch.mjs';
import { runQueued } from '../../../resources/run.mjs';

const SELF_EXIT_MS = 5 * MINUTE;
const GRANDCHILD = `require('node:fs').writeFileSync('grandchild.pid', String(process.pid)); setInterval(() => {}, 1000); setTimeout(() => process.exit(), ${SELF_EXIT_MS});`;
const TREE = `const { spawn } = require('node:child_process');\nspawn(process.execPath, ['-e', ${JSON.stringify(GRANDCHILD)}], { stdio: 'ignore', detached: process.platform === 'win32', windowsHide: true });\nsetInterval(() => {}, 1000);\nsetTimeout(() => process.exit(), ${SELF_EXIT_MS});\n`;

const realPause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function realUntil(condition, finished = () => false) {
  while (!condition() && !finished()) await realPause(25);
}

test('TC-queued-run-limit-03 a real run past its limit has its whole tree ended, the grandchild too, and answers 124', async (t) => {
  const parts = stores();
  const folder = tempFolder();
  writeFileSync(join(folder, 'tree.js'), TREE);
  const pidFile = join(folder, 'grandchild.pid');
  const grandchildStarted = () => existsSync(pidFile) && readFileSync(pidFile, 'utf8').length > 0;
  let settled = false;
  let grandchild = null;
  let child = null;
  const signalled = realUntil(grandchildStarted, () => settled);
  const sleep = async (ms, signal) => {
    await signalled;
    await realPause(20);
    return parts.clock.sleep(ms, signal);
  };
  t.after(() => {
    settled = true;
    if (child && alive(child)) endTree(child);
    if (grandchild && alive(grandchild)) process.kill(grandchild);
  });
  const launch = (...given) => {
    const started = launchCommand(...given);
    child = started.pid;
    return started;
  };
  const queue = { ...parts.queue, sleep };
  const place = { resource: 'cpu', exclusive: true, holder: 'tree', what: 'a tree', minutes: 10, pid: process.pid };
  const running = runQueued({ place, command: 'node', args: ['tree.js'], cwd: folder, stdio: 'ignore', limitMs: 2 * MINUTE }, { queue, launch, err: () => {} });
  running.then(() => { settled = true; }, () => { settled = true; });
  await signalled;
  assert.equal(grandchildStarted(), true, 'the tree ended before its grandchild signalled');
  assert.equal(parts.clock.now() < 2 * MINUTE, true, 'the fake clock passed the limit before the grandchild signalled');
  grandchild = Number(readFileSync(pidFile, 'utf8'));
  const code = await running;
  settled = true;
  await realUntil(() => !alive(grandchild));
  assert.equal(code, 124);
  assert.equal(alive(grandchild), false);
  assert.equal(parts.clock.now() >= 2 * MINUTE, true);
  assert.deepEqual(parts.queue.list(), []);
});
