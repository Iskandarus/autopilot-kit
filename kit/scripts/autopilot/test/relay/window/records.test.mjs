import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { closeLeftOvers, recordPath, recordSession, recordsFolder } from '../../../relay/window/records.mjs';
import { MINUTE, closingText, drive, lead, turnEnd, typed } from '../interactive/fake-window.mjs';
import { relayHarness } from '../support.mjs';
import { CASE_TIMEOUT_MS } from '../wait/wait.mjs';

const OLD = 'cccccccc-3333-4333-8333-333333333333';
const NEW = 'dddddddd-4444-4444-8444-444444444444';
const at = (minute) => `2026-10-26T10:${String(minute).padStart(2, '0')}:00.0000000Z`;
const RECORD = { id: OLD, host: { pid: 30, created: at(0) }, claude: { pid: 31, created: at(1) } };
const LEFT_OVER = [
  { pid: 31, ppid: 30, name: 'claude.exe', commandLine: `claude --remote-control "example-project relay 1 start cccccccc" --session-id ${OLD}`, created: at(1) },
  { pid: 32, ppid: 31, name: 'conhost.exe', commandLine: '', created: at(1) },
  { pid: 33, ppid: 31, name: 'bash.exe', commandLine: 'bash -c "sleep 600"', created: at(2) },
  { pid: 34, ppid: 31, name: 'node.exe', commandLine: 'reused id of an older parent', created: at(0) },
];

let harness = null;

afterEach(() => harness?.service.close());

function machine(list) {
  const kills = [];
  return { kills, take: () => list.map((p) => ({ ...p })), kill: (pids) => { kills.push([...pids].sort((a, b) => a - b)); return 0; } };
}

function folderWith(records) {
  const folder = join(mkdtempSync(join(tmpdir(), 'autopilot-windows-')), 'windows');
  mkdirSync(folder, { recursive: true });
  for (const record of records) writeFileSync(recordPath(folder, record.id), JSON.stringify(record));
  return folder;
}

test('TC-relay-no-orphan-session-03 a record whose claude pid now belongs to another program, or to a claude of another session, ends nothing, logs why and is removed', () => {
  const other = { id: NEW, host: { pid: 40, created: at(0) }, claude: { pid: 41, created: at(1) } };
  const folder = folderWith([RECORD, other]);
  const box = machine([
    { pid: 31, ppid: 7, name: 'notepad.exe', commandLine: 'notepad', created: at(9) },
    { pid: 41, ppid: 7, name: 'claude.exe', commandLine: 'claude --resume x', created: at(1) },
  ]);
  const logged = [];

  closeLeftOvers({ folder, ...box, log: (entry) => logged.push(entry) });

  assert.deepEqual(box.kills, []);
  assert.deepEqual(logged, [
    { event: 'left_over_skipped', session: OLD, reason: `pid 31 now belongs to notepad.exe created ${at(9)}` },
    { event: 'left_over_skipped', session: NEW, reason: `claude.exe 41 was not started with --session-id ${NEW}` },
  ]);
  assert.deepEqual(readdirSync(folder), []);
});

test('TC-relay-no-orphan-session-03 a matching record ends its claude and the descendants born after their parents in one kill before the new relay opens its first window', { timeout: CASE_TIMEOUT_MS }, async () => {
  harness = await relayHarness({
    ids: [NEW],
    windows: [{
      writes: [{ at: 0, entries: [typed('the prompt')] }, { at: MINUTE, entries: [lead(closingText('stopped', 0)), turnEnd()] }],
      onOpen: () => harness.service.addEvent('stop', { data: { mode: 'graceful' } }),
    }],
  });
  const folder = recordsFolder(harness.root);
  mkdirSync(folder, { recursive: true });
  writeFileSync(recordPath(folder, OLD), JSON.stringify(RECORD));
  const box = machine(LEFT_OVER);

  const code = await drive(harness.sessionClock, harness.start({ processes: { take: box.take, kill: box.kill } }));

  assert.equal(code, 0);
  assert.deepEqual(box.kills, [[31, 32, 33]]);
  const closed = harness.order.indexOf(`left_over_closed ${OLD}`);
  assert.ok(closed !== -1 && closed < harness.order.indexOf('open 1'), harness.order.join(', '));
  assert.equal(existsSync(recordPath(folder, OLD)), false);
});

test('a sweep that cannot read the processes keeps the records for the next start and logs why', () => {
  const folder = folderWith([RECORD]);
  const logged = [];

  closeLeftOvers({ folder, take: () => { throw new Error('powershell did not answer\nat line 1'); }, kill: () => 0, log: (entry) => logged.push(entry) });

  assert.deepEqual(logged, [{ event: 'left_over_unread', reason: 'powershell did not answer' }]);
  assert.equal(existsSync(recordPath(folder, OLD)), true);
});

test('the host records its own pid and the claude of its tree with their creation times once that claude is there', () => {
  const folder = folderWith([]);
  const path = recordPath(folder, OLD);
  const host = { pid: 30, ppid: 9, name: 'node.exe', commandLine: 'node session-host.mjs', created: at(0) };
  const cmd = { pid: 35, ppid: 30, name: 'cmd.exe', commandLine: 'cmd /c start', created: at(0) };
  const root = { pid: 35, created: at(0) };

  assert.equal(recordSession({ path, id: OLD, root, take: () => [host, cmd], self: 30 }), false);
  assert.equal(existsSync(path), false);
  assert.equal(recordSession({ path, id: OLD, root, take: () => [host, cmd, { ...LEFT_OVER[0], ppid: 35 }], self: 30 }), true);
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), RECORD);
});
