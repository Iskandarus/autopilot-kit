// A session outlives no relay: the case TC-relay-no-orphan-session-04.
// Needs Windows and a signed-in claude, about 3 minutes and a few hundred tokens, then:
//   AUTOPILOT_LIVE_CLAUDE=1 node --test scripts/autopilot/live/window/orphan.test.mjs
// Without AUTOPILOT_LIVE_CLAUDE, or off Windows, it skips. A stand-in relay opens each session in the main folder through the relay's window module, with the relay's settings
// and without the AUTOPILOT_* variables, and keeps its records in a temporary folder, so a relay running beside the test is never touched; the evidence is printed.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { recordPath } from '../../relay/window/records.mjs';
import { brief, bySession, endProcesses, sameProcess, snapshot, treeOf, windowsOf } from '../../process-tree/table/processes.mjs';

const SKIP = !process.env.AUTOPILOT_LIVE_CLAUDE ? 'set AUTOPILOT_LIVE_CLAUDE=1 to run a real claude session' : process.platform !== 'win32' && 'needs Windows';
const STAND_IN = join(import.meta.dirname, 'stand-in.mjs');
const PROMPT = 'Run sleep 600 in the foreground with Bash.';
const GONE_WITHIN_MS = 60 * 1000;
const SLEEP_WITHIN_MS = 120 * 1000;
const STAYS_MS = 10 * 1000;
const CLOSED_WITHIN_MS = 15 * 1000;

const folder = mkdtempSync(join(tmpdir(), 'autopilot-orphan-'));
const started = [];

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function firstTimeWhen(check, ms) {
  const until = Date.now() + ms;
  for (;;) {
    if (check()) return Date.now();
    if (Date.now() > until) return null;
    await pause(1000);
  }
}

async function standIn(id) {
  const startedAt = Date.now();
  const child = spawn(process.execPath, [STAND_IN, folder, id, PROMPT], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  const line = await new Promise((resolve, reject) => {
    child.stdout.once('data', (chunk) => resolve(String(chunk)));
    child.once('exit', (code) => reject(new Error(`the stand-in exited with ${code}`)));
  });
  const info = { id, child, startedAt, ...JSON.parse(line) };
  started.push(info);
  return info;
}

async function working(info) {
  const recordAt = await firstTimeWhen(() => existsSync(recordPath(folder, info.id)), GONE_WITHIN_MS);
  const sleepAt = await firstTimeWhen(() => treeOf(snapshot(), info.host).some((p) => p.commandLine.includes('sleep 600')), SLEEP_WITHIN_MS);
  const tree = treeOf(snapshot(), info.host);
  return { recordAt, sleepAt, tree, windows: windowsOf(tree, info.name) };
}

const taskkill = (pids) => spawnSync('taskkill', ['/F', ...pids.flatMap((pid) => ['/pid', String(pid)])], { windowsHide: true }).status;

const withId = (id) => snapshot().filter((p) => p.commandLine.includes(id));

after(() => {
  for (const info of started) {
    info.child.kill();
    endProcesses([info.host, ...bySession(snapshot(), info.id)]);
  }
  try {
    rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
  } catch (error) {
    console.warn(`The folder ${folder} is left behind: ${error.code}`);
  }
});

test('TC-relay-no-orphan-session-04 a killed relay leaves no process of its session after 60 s, and one killed with its host is closed by the next start', { skip: SKIP, timeout: 10 * 60 * 1000 }, async () => {
  const first = await standIn(randomUUID());
  const seen = await working(first);
  const killedAt = Date.now();
  taskkill([first.pid]);
  const noSessionAt = await firstTimeWhen(() => withId(first.id).length === 0, GONE_WITHIN_MS);
  const survivors = () => brief(snapshot().filter((p) => seen.tree.some((t) => sameProcess(p, t))));
  const treeGoneAt = await firstTimeWhen(() => survivors().length === 0, GONE_WITHIN_MS);
  const open = () => windowsOf(seen.tree, first.name).filter((w) => seen.windows.some((s) => s.handle === w.handle));
  const windowsGoneAt = await firstTimeWhen(() => open().length === 0, GONE_WITHIN_MS);

  const second = await standIn(randomUUID());
  const secondSeen = await working(second);
  taskkill([second.pid, second.host.pid]);
  await pause(STAYS_MS);
  const stayed = bySession(snapshot(), second.id).length > 0;
  const third = await standIn(randomUUID());
  const closedAt = await firstTimeWhen(() => withId(second.id).length === 0, CLOSED_WITHIN_MS);

  console.log(JSON.stringify({
    first: { id: first.id, recordAfterStartMs: seen.recordAt && seen.recordAt - first.startedAt, sleepSeen: seen.sleepAt !== null, tree: brief(seen.tree), windows: seen.windows, noSessionAfterKillMs: noSessionAt && noSessionAt - killedAt, treeGoneAfterKillMs: treeGoneAt && treeGoneAt - killedAt, windowsGoneAfterKillMs: windowsGoneAt && windowsGoneAt - killedAt, survivors: survivors(), recordLeft: existsSync(recordPath(folder, first.id)) },
    second: { id: second.id, sleepSeen: secondSeen.sleepAt !== null, tree: brief(secondSeen.tree), stayedAfterKillWithHost: stayed, closedByNextStart: closedAt !== null, leftOvers: third.leftOvers, recordLeft: existsSync(recordPath(folder, second.id)) },
  }, null, 2));

  assert.notEqual(seen.recordAt, null, 'the first session was never recorded');
  assert.notEqual(seen.sleepAt, null, 'the first session never ran sleep 600');
  assert.notEqual(noSessionAt, null, 'a process with the first session id was alive 60 s after its relay was killed');
  assert.deepEqual(survivors(), []);
  assert.ok(seen.windows.length > 0, 'no window of the first session was seen before the kill');
  assert.notEqual(windowsGoneAt, null, 'a window of the first session was open 60 s after its relay was killed');
  assert.equal(existsSync(recordPath(folder, first.id)), false);
  assert.notEqual(secondSeen.recordAt, null, 'the second session was never recorded');
  assert.equal(stayed, true, 'the claude of the second session did not outlive its relay and host, so the start had nothing to close');
  assert.deepEqual(third.leftOvers.map(({ event, session }) => ({ event, session })), [{ event: 'left_over_closed', session: second.id }]);
  assert.notEqual(closedAt, null, 'a process with the second session id was alive after the next start');
  assert.equal(existsSync(recordPath(folder, second.id)), false);
});
