import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { lockHeld } from '../../service/lock.mjs';
import { text } from '../../service/texts.mjs';
import { steps } from '../../skill.mjs';
import { closing, fakeClock as relayClock, relayHarness } from '../relay/support.mjs';
import { fakeClock } from '../support/clock/fake-clock.mjs';
import { processRow, processTable } from './process-table.mjs';

const T = '2026-12-14T10:00:00.000Z';
const P = process.ppid;
const LATER = '2026-12-14T11:00:00.000Z';
const OF_RELAY = { holder: 'relay', pid: P, at: T };

let harness;

afterEach(() => harness?.service.close());

const lockFile = () => join(harness.stateDir, 'lock.json');
const lockBytes = () => readFileSync(lockFile(), 'utf8');
const lockNow = () => JSON.parse(lockBytes());
const noticeTexts = () => harness.service.state.notices.map((notice) => notice.text);
const chat = (processes, more = {}) => ({ root: harness.root, stateDir: harness.stateDir, service: harness.service.client(), processes, ...more });

async function arrange(lock) {
  harness = await relayHarness({ sessions: [{ closing: closing('nothing_left', 0) }] });
  mkdirSync(harness.stateDir, { recursive: true });
  if (lock) writeFileSync(lockFile(), JSON.stringify(lock));
}

const edgeOwnsThePid = () => processTable([processRow(P, '2026-12-14T10:00:05.001Z', 'msedge.exe')]);

test('TC-relay-lock-reused-pid-01 start in an editor chat takes the lock of a dead relay whose pid a later process has', async () => {
  await arrange(OF_RELAY);
  const processes = edgeOwnsThePid();

  const result = await steps.start(chat(processes));

  assert.equal(result.reason, undefined);
  assert.equal(lockNow().holder, 'chat');
  assert.deepEqual(noticeTexts(), [text('startEditor')]);
  assert.equal(processes.reads(), 1);
});

test('TC-relay-lock-reused-pid-01 a relay takes the lock of a dead relay whose pid a later process has and runs its session', async () => {
  await arrange(OF_RELAY);
  const processes = edgeOwnsThePid();

  const finished = harness.start({ processes });
  await harness.pollOrEnd(finished);
  const held = lockNow();
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });

  assert.equal(await finished, 0);
  assert.equal(harness.order.includes('locked'), false);
  assert.equal(harness.calls().length, 1);
  assert.deepEqual([held.holder, held.pid], ['relay', process.pid]);
  assert.equal(processes.reads(), 1);
});

const failing = (message, code) => () => { throw Object.assign(new Error(message), { code }); };

const doubts = [
  { name: 'the process was created a minute before the lock', rows: [processRow(P, '2026-12-14T09:59:00.000Z')], reads: 1 },
  { name: 'the process was created exactly 5 seconds after the lock', rows: [processRow(P, '2026-12-14T10:00:05.000Z')], reads: 1 },
  { name: 'the process list cannot be started', rows: failing('powershell ENOENT'), reads: 1 },
  { name: 'the process list does not end in time', rows: failing('spawnSync powershell ETIMEDOUT', 'ETIMEDOUT'), reads: 1 },
  { name: 'the row of the process has no creation time', rows: [processRow(P, null)], reads: 1 },
  { name: 'the process is not in the list', rows: [], reads: 1 },
  { name: 'access to the process is denied', rows: [processRow(P, LATER)], denied: true, reads: 0 },
  { name: 'the lock has no time', rows: [processRow(P, LATER)], lock: { holder: 'relay', pid: P }, since: 'undefined', reads: 0 },
  { name: 'the time of the lock is not a date', rows: [processRow(P, LATER)], lock: { ...OF_RELAY, at: 'yesterday' }, since: 'yesterday', reads: 0 },
];

function denying(pid) {
  const real = process.kill;
  process.kill = (asked, signal) => {
    if (asked === pid) throw Object.assign(new Error('kill EPERM'), { code: 'EPERM' });
    return real.call(process, asked, signal);
  };
  return () => { process.kill = real; };
}

for (const { name, rows, denied = false, lock = OF_RELAY, since = T, reads } of doubts) {
  test(`TC-relay-lock-reused-pid-02 the lock holds for a chat and for a relay when ${name}`, async () => {
    await arrange(lock);
    const before = lockBytes();
    const [forChat, forRelay] = [processTable(rows), processTable(rows)];
    const restore = denied ? denying(P) : () => {};

    try {
      const started = await steps.start(chat(forChat));
      assert.equal(started.ok, false);
      assert.ok(started.reason.startsWith(`Not started: the relay holds the autopilot lock (pid ${P}, since ${since})`), started.reason);
      assert.equal(await harness.start({ processes: forRelay }), 0);
    } finally {
      restore();
    }

    assert.ok(harness.order.includes('locked'));
    assert.equal(harness.calls().length, 0);
    assert.deepEqual(noticeTexts(), []);
    assert.equal(lockBytes(), before);
    assert.deepEqual([forChat.reads(), forRelay.reads()], [reads, reads]);
  });
}

test('a lock whose time is not a full one with a zone holds with no read, though a date parser makes an old date of it', () => {
  for (const at of ['5', 5, 'yesterday 5', '2026-12-14', '2026-12-14T10:00:00', '2026-13-14T10:00:00.000Z', null]) {
    const processes = processTable([processRow(P, LATER)]);
    assert.equal(lockHeld({ ...OF_RELAY, at }, Date.now(), processes), true, String(at));
    assert.equal(processes.reads(), 0, String(at));
  }
});

const BORN = T;

for (const { name, clock, at } of [
  { name: 'the time its process was born when the clock was set back since', clock: '2026-12-14T09:59:00.000Z', at: BORN },
  { name: 'the time of the clock when that is the later one', clock: '2026-12-14T10:00:03.000Z', at: '2026-12-14T10:00:03.000Z' },
]) {
  test(`TC-relay-lock-reused-pid-07 the lock of a relay says ${name}, and a chat is refused over it`, async () => {
    await arrange(null);

    const finished = harness.start({ ...relayClock(clock), born: Date.parse(BORN) });
    await harness.pollOrEnd(finished);
    const lock = lockNow();
    const started = await steps.start(chat(processTable([processRow(process.pid, BORN)])));
    const after = lockNow();
    harness.service.addEvent('stop', { data: { mode: 'graceful' } });
    await finished;

    assert.deepEqual(lock, { holder: 'relay', pid: process.pid, at });
    assert.equal(started.ok, false);
    assert.ok(started.reason?.startsWith('Not started: the relay holds the autopilot lock'), started.reason);
    assert.deepEqual(after, lock);
  });
}

test('a relay that is told nothing of its birth takes it from its own process', async () => {
  await arrange(null);

  const finished = harness.start(relayClock('2001-01-01T00:00:00.000Z'));
  await harness.pollOrEnd(finished);
  const { at } = lockNow();
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  await finished;

  assert.equal(at, new Date(performance.timeOrigin).toISOString());
});

const gonePid = () => spawnSync(process.execPath, ['-e', '']).pid;
const ownFreshLock = () => ({ holder: 'chat', pid: process.pid, at: new Date().toISOString() });

const notInTheWay = [
  { name: 'start with no lock', step: 'start', lock: () => null },
  { name: 'next with no lock', step: 'next', lock: () => null },
  { name: 'wait with no lock', step: 'wait', lock: () => null },
  { name: "next with the chat's own fresh lock", step: 'next', lock: ownFreshLock },
  { name: "wait with the chat's own fresh lock", step: 'wait', lock: ownFreshLock },
  { name: 'start with the lock of a relay whose pid is gone', step: 'start', lock: () => ({ ...OF_RELAY, pid: gonePid() }) },
  { name: 'next inside a session of the relay that holds the lock', step: 'next', lock: () => OF_RELAY, more: { relay: '4242' }, holder: 'relay' },
];

for (const { name, step, lock, more, holder = 'chat' } of notInTheWay) {
  test(`TC-relay-lock-reused-pid-04 ${name} goes on and reads no process list`, async () => {
    await arrange(lock());
    const processes = processTable(failing('The process list was read.'));

    const result = await steps[step](chat(processes, { clock: fakeClock(), ...more }), step === 'wait' ? ['1'] : []);

    assert.equal(result.reason, undefined);
    assert.equal(result.stop, undefined);
    assert.equal(lockNow().holder, holder);
    assert.equal(processes.reads(), 0);
  });
}
