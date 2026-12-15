import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { text } from '../../service/texts.mjs';
import { steps } from '../../skill.mjs';
import { closing, relayHarness } from '../relay/support.mjs';
import { processRow, processTable } from './process-table.mjs';

const T = '2026-12-14T10:00:00.000Z';
const P = process.ppid;
const OF_RELAY = { holder: 'relay', pid: P, at: T };

let harness;

afterEach(() => harness?.service.close());

const lockFile = () => join(harness.stateDir, 'lock.json');
const lockBytes = () => readFileSync(lockFile(), 'utf8');
const lockNow = () => JSON.parse(lockBytes());
const noticeTexts = () => harness.service.state.notices.map((notice) => notice.text);
const chat = (processes) => ({ root: harness.root, stateDir: harness.stateDir, service: harness.service.client(), processes });

async function arrange(lock) {
  harness = await relayHarness({ sessions: [{ closing: closing('nothing_left', 0) }] });
  mkdirSync(harness.stateDir, { recursive: true });
  writeFileSync(lockFile(), JSON.stringify(lock));
}

function denying(pid) {
  const real = process.kill;
  process.kill = (asked, signal) => {
    if (asked === pid) throw Object.assign(new Error('kill EPERM'), { code: 'EPERM' });
    return real.call(process, asked, signal);
  };
  return () => { process.kill = real; };
}

const serviceOwnsThePid = () => processTable([processRow(P, '2026-12-14T10:00:05.001Z', 'svchost.exe')]);

test('TC-denied-pid-reused-01 start in an editor chat takes the lock of a dead relay whose pid a later process it may not open has', async () => {
  await arrange(OF_RELAY);
  const processes = serviceOwnsThePid();
  const restore = denying(P);

  let result;
  try {
    result = await steps.start(chat(processes));
  } finally {
    restore();
  }

  assert.equal(result.reason, undefined);
  assert.equal(lockNow().holder, 'chat');
  assert.deepEqual(noticeTexts(), [text('startEditor')]);
  assert.equal(processes.reads(), 1);
});

test('TC-denied-pid-reused-01 a relay takes the lock of a dead relay whose pid a later process it may not open has and runs its session', async () => {
  await arrange(OF_RELAY);
  const processes = serviceOwnsThePid();
  const restore = denying(P);

  let held;
  let code;
  try {
    const finished = harness.start({ processes });
    await harness.pollOrEnd(finished);
    held = lockNow();
    harness.service.addEvent('stop', { data: { mode: 'graceful' } });
    code = await finished;
  } finally {
    restore();
  }

  assert.equal(code, 0);
  assert.equal(harness.order.includes('locked'), false);
  assert.equal(harness.calls().length, 1);
  assert.deepEqual([held.holder, held.pid], ['relay', process.pid]);
  assert.equal(processes.reads(), 1);
});

const failing = (message, code) => () => { throw Object.assign(new Error(message), { code }); };

const doubts = [
  { name: 'it is a relay started as administrator that still runs', rows: [processRow(P, '2026-12-14T09:59:00.000Z')], reads: 1 },
  { name: 'it was created exactly 5 seconds after the lock', rows: [processRow(P, '2026-12-14T10:00:05.000Z')], reads: 1 },
  { name: 'the process list cannot be started, as on macOS and Linux', rows: failing('powershell ENOENT'), reads: 1 },
  { name: 'its row has no creation time', rows: [processRow(P, null)], reads: 1 },
  { name: 'it is not in the list', rows: [], reads: 1 },
  { name: 'the time of the lock is not a date', rows: [processRow(P, '2026-12-14T10:00:05.001Z')], lock: { ...OF_RELAY, at: 'yesterday' }, since: 'yesterday', reads: 0 },
];

for (const { name, rows, lock = OF_RELAY, since = T, reads } of doubts) {
  test(`TC-denied-pid-reused-02 the lock of a relay whose pid answers EPERM holds for a chat and for a relay when ${name}`, async () => {
    await arrange(lock);
    const before = lockBytes();
    const [forChat, forRelay] = [processTable(rows), processTable(rows)];
    const restore = denying(P);

    let started;
    let code;
    try {
      started = await steps.start(chat(forChat));
      code = await harness.start({ processes: forRelay });
    } finally {
      restore();
    }

    assert.equal(started.ok, false);
    assert.ok(started.reason.startsWith(`Not started: the relay holds the autopilot lock (pid ${P}, since ${since})`), started.reason);
    assert.equal(code, 0);
    assert.ok(harness.order.includes('locked'));
    assert.equal(harness.calls().length, 0);
    assert.deepEqual(noticeTexts(), []);
    assert.equal(lockBytes(), before);
    assert.deepEqual([forChat.reads(), forRelay.reads()], [reads, reads]);
  });
}
