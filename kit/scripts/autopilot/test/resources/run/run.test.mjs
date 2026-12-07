import { MINUTE, eventsOf, queueFolder, readHistory, readState, setup, untilTrue } from '../support.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { constants } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { alive } from '../../../process-tree/end.mjs';
import { replacePriority } from '../../../process-tree/priority.mjs';
import { launch } from '../../../resources/launch.mjs';
import { main } from '../../../resources/resources.mjs';
import { runQueued } from '../../../resources/run.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';

const RESOURCES = fileURLToPath(new URL('../../../resources/resources.mjs', import.meta.url));
const GRANDCHILD = "require('node:fs').writeFileSync('grandchild.pid', String(process.pid)); setInterval(() => {}, 1000); setTimeout(() => process.exit(), 60000);";
const TREE = `const { spawn } = require('node:child_process');\nspawn(process.execPath, ['-e', ${JSON.stringify(GRANDCHILD)}], { stdio: 'ignore', detached: process.platform === 'win32', windowsHide: true });\nsetInterval(() => {}, 1000);\nsetTimeout(() => process.exit(), 60000);\n`;
const REAL_WAIT_LIMIT_MS = 30000;

afterEach(() => replacePriority(null));

const realPause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The fake clock's time and sleeps, each sleep let through after a short real pause so a heartbeat loop does not spin while a real command runs. */
function pacedClock() {
  const clock = fakeClock();
  return { ...clock, sleep: (ms, signal) => realPause(20).then(() => clock.sleep(ms, signal)) };
}

async function realUntil(condition, what) {
  const deadline = Date.now() + REAL_WAIT_LIMIT_MS;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`${what} did not happen in ${REAL_WAIT_LIMIT_MS} ms`);
    await realPause(25);
  }
}

function runCli(dir, code) {
  return spawnSync(process.execPath, [RESOURCES, 'run', 'cpu', '--holder', 'cli', '--', 'node', '-e', `process.exit(${code})`], {
    env: { ...process.env, AUTOPILOT_RESOURCES_DIR: dir },
    encoding: 'utf8',
    windowsHide: true,
  });
}

for (const [code, outcome] of [[3, 'failed'], [0, 'done']]) {
  test(`TC-resource-queue-06 run of a command that exits ${code} exits ${code}, releases the place and ends it as ${outcome}`, () => {
    const dir = queueFolder();
    const result = runCli(dir, code);
    assert.equal(result.status, code, result.stderr);
    assert.deepEqual(readState(dir), []);
    const lines = readHistory(dir);
    assert.deepEqual(lines.map((line) => line.event), ['joined', 'admitted', 'ended']);
    assert.equal(lines.at(-1).outcome, outcome);
  });
}

test('TC-resource-queue-06 run stopped while its command has a grandchild ends the whole tree, releases the place as stopped and moved the expected end forward', async (t) => {
  const clock = pacedClock();
  const { dir, queue } = setup({ clock, sleep: clock.sleep });
  const folder = mkdtempSync(join(queueFolder(), 'tree-'));
  writeFileSync(join(folder, 'tree.js'), TREE);
  const stop = new AbortController();
  const place = { resource: 'cpu', exclusive: true, holder: 'stopper', what: 'a tree', minutes: 10 };
  const running = runQueued({ place, command: 'node', args: ['tree.js'], cwd: folder, stdio: 'ignore' }, { queue, now: clock.now, sleep: clock.sleep, signal: stop.signal, heartbeatMs: MINUTE });
  const pidFile = join(folder, 'grandchild.pid');
  await realUntil(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8').length > 0, 'the grandchild start');
  const grandchild = Number(readFileSync(pidFile, 'utf8'));
  t.after(() => {
    if (alive(grandchild)) process.kill(grandchild);
  });
  await untilTrue(() => clock.now() >= 3 * MINUTE, 'three heartbeats on the fake clock');
  const midway = readState(dir)[0];

  stop.abort();
  const code = await running;
  await realUntil(() => !alive(grandchild), 'the end of the grandchild');

  assert.equal(code, 130);
  assert.deepEqual(readState(dir), []);
  const [joined, admitted, ended] = eventsOf(dir, midway.key);
  assert.deepEqual([joined.event, admitted.event, ended.event, ended.outcome], ['joined', 'admitted', 'ended', 'stopped']);
  assert.ok(Date.parse(midway.until) >= Date.parse(admitted.until) + 3 * MINUTE, `${midway.until} after ${admitted.until}`);
  assert.ok(Date.parse(ended.until) >= Date.parse(midway.until));
});

test('TC-resource-queue-07 run --below-normal starts the command through the priority helper at below-normal, with its arguments unchanged, and exits with its code', async () => {
  const log = [];
  replacePriority({ set: (pid, value) => log.push(['priority', pid, value]), write: () => {} });
  const dir = queueFolder();
  const args = ['-e', 'process.exit(Number(process.argv[1]))', '4'];
  const recorded = (command, commandArgs, options) => {
    log.push(['launch', command, commandArgs]);
    return launch(command, commandArgs, { ...options, stdio: 'ignore' });
  };
  const code = await main(['run', 'cpu', '--below-normal', '--', 'node', ...args], { dir, launch: recorded, watch: null });

  assert.equal(code, 4);
  assert.deepEqual(log, [['priority', process.pid, constants.priority.PRIORITY_BELOW_NORMAL], ['launch', 'node', args]]);
  assert.equal(readHistory(dir).at(-1).outcome, 'failed');
});

test('TC-resource-queue-07 run without --below-normal leaves the priority as it is', async () => {
  const log = [];
  replacePriority({ set: (pid, value) => log.push(['priority', pid, value]), write: () => {} });
  const dir = queueFolder();
  const recorded = (command, commandArgs, options) => launch(command, commandArgs, { ...options, stdio: 'ignore' });
  const code = await main(['run', 'cpu', '--', 'node', '-e', 'process.exit(Number(process.argv[1]))', '0'], { dir, launch: recorded, watch: null });

  assert.equal(code, 0);
  assert.deepEqual(log, []);
});
