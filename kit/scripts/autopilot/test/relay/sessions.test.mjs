import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { runSession } from '../../relay/session/run.mjs';
import { idleClock } from './idle/clock.mjs';
import { FAKE_CLAUDE, closing, relayHarness, until } from './support.mjs';
import { CASE_TIMEOUT_MS } from './wait/wait.mjs';

const IDLE_MS = 60 * 60 * 1000;

let harness;

const endHeldProcesses = () => {
  const plan = process.env.FAKE_CLAUDE_PLAN;
  if (!plan || !existsSync(plan)) return;
  const held = `${JSON.parse(readFileSync(plan, 'utf8')).log}.held`;
  if (!existsSync(held)) return;
  for (const pid of readFileSync(held, 'utf8').split('\n').filter(Boolean)) {
    try { process.kill(Number(pid)); } catch { continue; }
  }
};

afterEach(async () => {
  endHeldProcesses();
  await harness.service.close();
});

const option = (args, name) => args[args.indexOf(name) + 1];
const promptOf = (call) => call.prompt;

test('TC-batch-sessions-01 the relay runs the sessions one after another, waits for the owner after nothing_left and starts the next within one poll', async () => {
  harness = await relayHarness({
    sessions: [
      { closing: closing('batch_done', 2) },
      { closing: closing('batch_done', 2) },
      { closing: closing('nothing_left', 0) },
      { closing: closing('nothing_left', 0) },
    ],
  });
  const { service, counter, calls, order, journal } = harness;
  const finished = harness.start({ batch: 2 });

  await until(() => counter.polls === 1, 'the first long poll');
  assert.equal(calls().length, 3);
  service.addEvent('merge', { issue: 7401, pr: 55, data: { ok: true } });
  await until(() => calls().length === 4, 'the fourth session');
  await until(() => counter.polls === 2, 'the second long poll');
  service.addEvent('stop', { data: { mode: 'graceful' } });
  const code = await finished;

  const sessions = calls();
  assert.equal(code, 0);
  assert.equal(sessions.length, 4);
  for (const call of sessions) {
    assert.equal(call.args[0], '-p');
    assert.equal(call.overlap, false);
    assert.equal(option(call.args, '--permission-mode'), 'auto');
    assert.match(option(call.args, '--settings'), /settings\.json$/);
    assert.equal(option(call.args, '--output-format'), 'stream-json');
    assert.equal(call.env.AUTOPILOT_STALL_MINUTES, '30');
    assert.equal(call.env.AUTOPILOT_RELAY, String(process.pid));
    assert.equal(call.args.some((arg) => arg.startsWith('/autopilot')), false);
  }
  assert.equal(new Set(sessions.map((call) => option(call.args, '--session-id'))).size, 4);
  assert.equal(promptOf(sessions[0]), '/autopilot batch=2 start');
  for (const call of sessions.slice(1)) assert.equal(promptOf(call), `/autopilot batch=2 continue from the journal ${journal}`);
  const waited = order.lastIndexOf('waiting', order.indexOf(`session ${option(sessions[3].args, '--session-id')}`));
  const between = order.slice(waited, order.indexOf(`session ${option(sessions[3].args, '--session-id')}`));
  assert.deepEqual(between.filter((entry) => entry === 'poll'), ['poll']);
  assert.equal(service.state.events.find((event) => event.kind === 'merge').acked, false);
  assert.equal(service.state.events.find((event) => event.kind === 'stop').acked, true);
  assert.equal(service.state.sessions.length, 4);
});

const EXIT_GRACE_MS = 2000;
const HOLD_MS = 60000;

async function timedSession(step) {
  harness = await relayHarness({ sessions: [step] });
  const clock = idleClock();
  let child;
  const running = runSession({ root: harness.root, claude: [process.execPath, FAKE_CLAUDE], idleMs: IDLE_MS, clock, onSpawn: (spawned) => { child = spawned; } }, 'S1', '/autopilot batch=1 start');
  return { clock, running, exited: () => once(child, 'exit') };
}

const heldPipes = (ms) => ({ closing: closing('nothing_left', 0), holdPipesMs: ms });

test('TC-relay-timer-race-01 a session settles once the exit grace of the clock has passed even when a process it left keeps the output open', { timeout: CASE_TIMEOUT_MS }, async () => {
  const { clock, running, exited } = await timedSession(heldPipes(HOLD_MS));

  await exited();
  clock.advance(EXIT_GRACE_MS);
  const session = await running;

  assert.equal(session.cut, false);
  assert.deepEqual(session.closing, closing('nothing_left', 0));
});

test('TC-relay-timer-race-02 the exit grace is the clock: 1999 ms after the exit the session is unsettled and 2000 ms settles it', { timeout: CASE_TIMEOUT_MS }, async () => {
  const { clock, running, exited } = await timedSession(heldPipes(HOLD_MS));
  let settled = false;
  running.then(() => { settled = true; });

  await exited();
  clock.advance(EXIT_GRACE_MS - 1);
  await new Promise((resolve) => { setImmediate(resolve); });

  assert.equal(settled, false);
  assert.equal(clock.pending(), 1);
  clock.advance(1);
  await running;
  assert.equal(settled, true);
});

test('TC-relay-timer-race-03 the idle watch no longer runs once the process exited, so nothing is stopped after the exit', { timeout: CASE_TIMEOUT_MS }, async () => {
  const { clock, running, exited } = await timedSession(heldPipes(HOLD_MS));

  await exited();
  clock.advance(EXIT_GRACE_MS);
  const session = await running;
  clock.advance(IDLE_MS * 2);

  assert.equal(clock.pending(), 0);
  assert.equal(session.cut, false);
  assert.equal(session.why, null);
});

test('TC-relay-timer-race-04 a session that writes nothing for the idle limit is stopped and counts as cut', { timeout: CASE_TIMEOUT_MS }, async () => {
  const { clock, running } = await timedSession({ closing: closing('nothing_left', 0), delayMs: 30000 });

  clock.advance(IDLE_MS);
  const session = await running;

  assert.equal(session.cut, true);
  assert.equal(session.why, 'it wrote no output for 60 minutes and was stopped');
});

function lockWith(lock) {
  mkdirSync(harness.stateDir, { recursive: true });
  writeFileSync(join(harness.stateDir, 'lock.json'), JSON.stringify(lock));
}

async function runUntilStopped() {
  const polls = harness.counter.polls + 1;
  const finished = harness.start();
  await until(() => harness.counter.polls === polls, 'the relay waiting');
  const held = JSON.parse(readFileSync(join(harness.stateDir, 'lock.json'), 'utf8'));
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  assert.equal(await finished, 0);
  return held;
}

test('the relay does not start while an editor chat holds a fresh lock, and takes over a stale chat lock or the lock of a relay that is gone', async () => {
  harness = await relayHarness({ sessions: [closing('nothing_left', 0), closing('nothing_left', 0)].map((line) => ({ closing: line })) });
  const clockStart = Date.parse('2026-10-18T12:00:00.000Z');
  const fresh = { holder: 'chat', pid: 1, at: new Date(clockStart).toISOString() };
  lockWith(fresh);

  assert.equal(await harness.start(), 0);
  assert.equal(harness.calls().length, 0);
  assert.deepEqual(JSON.parse(readFileSync(join(harness.stateDir, 'lock.json'), 'utf8')), fresh);

  lockWith({ ...fresh, at: new Date(clockStart - 3 * 60 * 60 * 1000).toISOString() });
  assert.deepEqual({ ...(await runUntilStopped()), at: null }, { holder: 'relay', pid: process.pid, at: null });
  rmSync(join(harness.stateDir, 'relay-stopped.json'));
  lockWith({ holder: 'relay', pid: spawnSync(process.execPath, ['-e', '']).pid, at: fresh.at });
  assert.equal((await runUntilStopped()).pid, process.pid);
  assert.equal(harness.calls().length, 2);
  assert.equal(existsSync(join(harness.stateDir, 'lock.json')), false);
});

test('TC-relay-timer-race-05 no test of the relay asserts a wall-clock duration of a process', () => {
  const folder = import.meta.dirname;
  const sources = readdirSync(folder, { recursive: true }).filter((name) => name.endsWith('.mjs'));
  const timed = sources.filter((name) => /assert[^\n]*(Date\.now\(\)|\/\s1000\s<)/.test(readFileSync(join(folder, name), 'utf8')));

  assert.ok(sources.length > 10);
  assert.deepEqual(timed, []);
});
