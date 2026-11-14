import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { CHECK_MS, RECORD_MS, VERIFY_MS, recordWhenSeen, relayAlive, watchRelay } from '../../../relay/window/session-host.mjs';
import { idleClock } from '../idle/clock.mjs';

const MINUTE = 60 * 1000;
const at = (minute) => `2026-10-26T10:${String(minute).padStart(2, '0')}:00.0000000Z`;
const RELAY = { pid: 500, created: at(0) };

function fakeWindow(clock) {
  let settle = null;
  const ended = new Promise((resolve) => { settle = resolve; });
  const window = {
    endedAt: [],
    ended,
    exit: (code) => settle({ code }),
    end: async () => {
      window.endedAt.push(clock.now());
      settle({ code: 1 });
      return { tree: { ended: [] }, sweep: null, exit: { code: 1 } };
    },
  };
  return window;
}

function watched({ isAlive }) {
  const clock = idleClock();
  const window = fakeWindow(clock);
  const host = { outcome: null };
  watchRelay({ relay: RELAY, isAlive, window, clock }).then((outcome) => { host.outcome = outcome; });
  return { clock, window, host };
}

async function pass(clock, ms) {
  for (let passed = 0; passed < ms; passed += CHECK_MS) {
    clock.advance(CHECK_MS);
    await new Promise((resolve) => { setImmediate(resolve); });
  }
}

test('TC-relay-no-orphan-session-02 while the relay lives for 3 hours the host checks it every 5 seconds and never ends the session', async () => {
  const checked = [];
  const { clock, window, host } = watched({ isAlive: (relay) => { checked.push(relay); return true; } });

  await pass(clock, 3 * 60 * MINUTE);

  assert.deepEqual(window.endedAt, []);
  assert.equal(host.outcome, null);
  assert.equal(checked.length, (3 * 60 * MINUTE) / CHECK_MS);
  assert.deepEqual(checked[0], RELAY);
});

test('TC-relay-no-orphan-session-02 once the relay is gone at minute 10 the host ends the session once, within 5 seconds, and exits', async () => {
  const { clock, window, host } = watched({ isAlive: () => clock.now() < 10 * MINUTE });

  await pass(clock, 15 * MINUTE);

  assert.equal(window.endedAt.length, 1);
  assert.ok(window.endedAt[0] >= 10 * MINUTE && window.endedAt[0] <= 10 * MINUTE + CHECK_MS, `ended at ${window.endedAt[0]}`);
  assert.deepEqual({ code: host.outcome.code, ended: host.outcome.ended }, { code: 1, ended: true });
  assert.equal(clock.pending(), 0);
});

test('TC-relay-no-orphan-session-02 a session that exits by itself with 129 makes the host exit with 129 and end nothing', async () => {
  const { clock, window, host } = watched({ isAlive: () => true });

  await pass(clock, 2 * MINUTE);
  window.exit(129);
  await pass(clock, MINUTE);

  assert.deepEqual(host.outcome, { code: 129, ended: false });
  assert.deepEqual(window.endedAt, []);
  assert.equal(clock.pending(), 0);
});

test('TC-relay-no-orphan-session-03 a relay pid now held by a process created after the relay counts as gone and the host ends the session', async () => {
  const reused = [{ pid: 500, ppid: 7, name: 'msedge.exe', commandLine: 'msedge', created: at(9) }];
  const { clock, window, host } = watched({ isAlive: relayAlive({ take: () => reused, exists: () => true }) });

  await pass(clock, MINUTE);

  assert.deepEqual(window.endedAt, [CHECK_MS]);
  assert.equal(host.outcome.ended, true);
});

test('TC-relay-no-orphan-session-03 a living relay is read by its pid at every check and by its creation time at most once in 30 seconds, and a gone pid needs no snapshot', () => {
  let now = 0;
  let snapshots = 0;
  let exists = true;
  const isAlive = relayAlive({ take: () => { snapshots += 1; return [{ pid: 500, ppid: 1, name: 'node.exe', commandLine: 'node relay.mjs', created: at(0) }]; }, exists: () => exists, now: () => now });

  for (; now < 2 * MINUTE; now += CHECK_MS) assert.equal(isAlive(RELAY), true);
  assert.equal(snapshots, (2 * MINUTE) / VERIFY_MS);

  exists = false;
  assert.equal(isAlive(RELAY), false);
  assert.equal(snapshots, (2 * MINUTE) / VERIFY_MS);
});

test('a process snapshot that fails leaves the relay alive and unverified, so the next check reads it again', () => {
  let snapshots = 0;
  const isAlive = relayAlive({ take: () => { snapshots += 1; if (snapshots === 1) throw new Error('powershell did not answer'); return [{ pid: 500, ppid: 1, name: 'node.exe', commandLine: 'node relay.mjs', created: at(0) }]; }, exists: () => true, now: () => 0 });

  assert.equal(isAlive(RELAY), true);
  assert.equal(isAlive(RELAY), true);
  assert.equal(isAlive(RELAY), true);
  assert.equal(snapshots, 2);
});

test('a look for the claude of the session whose snapshot fails is tried again, and the record is written once that claude is there', () => {
  const clock = idleClock();
  const path = join(mkdtempSync(join(tmpdir(), 'autopilot-windows-')), 'windows', 'aaaa.json');
  const host = { pid: process.pid, ppid: 1, name: 'node.exe', commandLine: 'node session-host.mjs', created: at(0) };
  const cmd = { pid: 35, ppid: process.pid, name: 'cmd.exe', commandLine: 'cmd /c start', created: at(0) };
  const claude = { pid: 36, ppid: 35, name: 'claude.exe', commandLine: 'claude --session-id aaaa', created: at(1) };
  let looks = 0;
  const take = () => { looks += 1; if (looks === 1) throw new Error('powershell did not answer'); return [host, cmd, claude]; };

  recordWhenSeen({ path, id: 'aaaa', root: { pid: 35, created: at(0) }, take, clock });
  clock.advance(RECORD_MS);
  assert.equal(existsSync(path), false);
  clock.advance(RECORD_MS);

  assert.equal(looks, 2);
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')).claude, { pid: 36, created: at(1) });
  assert.equal(clock.pending(), 0);
});

test('an end that fails once the relay is gone is tried again at the next check', async () => {
  const clock = idleClock();
  const window = fakeWindow(clock);
  const end = window.end;
  window.end = async () => {
    if (window.endedAt.length > 0) return end();
    window.endedAt.push(clock.now());
    throw new Error('taskkill could not run');
  };
  const host = { outcome: null };
  watchRelay({ relay: RELAY, isAlive: () => false, window, clock }).then((outcome) => { host.outcome = outcome; });

  await pass(clock, MINUTE);

  assert.deepEqual(window.endedAt, [CHECK_MS, 2 * CHECK_MS]);
  assert.deepEqual({ code: host.outcome.code, ended: host.outcome.ended }, { code: 1, ended: true });
  assert.equal(clock.pending(), 0);
});
