import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { windowHost } from '../../../relay/window/host.mjs';
import { hostedWindows } from '../../../relay/window/hosted.mjs';

const ID = 'aaaaaaaa-1111-4111-8111-111111111111';
const at = (minute) => `2026-10-26T10:${String(minute).padStart(2, '0')}:00.0000000Z`;
const STARTED = Date.parse(at(1));

function machine(processes) {
  const live = [...processes];
  const kills = [];
  return {
    kills,
    become: (list) => live.splice(0, live.length, ...list),
    take: () => live.map((p) => ({ ...p })),
    kill: (pids) => {
      kills.push([...pids].sort((a, b) => a - b));
      for (const pid of pids) live.splice(live.findIndex((p) => p.pid === pid), 1);
      return 0;
    },
  };
}

function spawner() {
  const spawned = [];
  let exit = null;
  const exited = new Promise((resolve) => { exit = resolve; });
  return { spawned, exit: (code) => exit({ code }), spawn: (spec) => { spawned.push(spec); return { pid: 10, line: spec.line, startedAt: STARTED, exited }; } };
}

const TREE = [
  { pid: 10, ppid: 1, name: 'cmd.exe', commandLine: 'cmd /c start', created: at(1) },
  { pid: 11, ppid: 10, name: 'claude.exe', commandLine: `claude --remote-control x --session-id ${ID}`, created: at(1) },
  { pid: 12, ppid: 11, name: 'node.exe', commandLine: 'node mcp-server', created: at(2) },
  { pid: 13, ppid: 11, name: 'bash.exe', commandLine: 'bash -c x', created: at(0) },
];
const OPEN = { title: 'example-project relay 1 start aaaaaaaa', command: 'claude', args: ['--remote-control', 'example-project relay 1 start aaaaaaaa', '--session-id', ID, '--settings', 'S.json', '/autopilot start'], cwd: 'D:/main', env: { PATH: 'p' }, id: ID };

test('the relay opens a session window minimized through the cmd start line, and records its root with its creation time', () => {
  const { spawn, spawned } = spawner();
  const host = windowHost({ spawn, ...machine(TREE) });

  const window = host.open(OPEN);

  assert.deepEqual(spawned, [{ line: 'start "example-project relay 1 start aaaaaaaa" /MIN /WAIT claude --remote-control "example-project relay 1 start aaaaaaaa" --session-id aaaaaaaa-1111-4111-8111-111111111111 --settings S.json "/autopilot start" & exit !errorlevel!', cwd: 'D:/main', env: { PATH: 'p' } }]);
  assert.deepEqual(window.root, { pid: 10, created: at(1) });
});

test('ending a window ends its root and the descendants born after their parents in one taskkill, then a claude of the session left outside the tree', async () => {
  const stray = { pid: 20, ppid: 2, name: 'claude.exe', commandLine: `claude --session-id ${ID}`, created: at(3) };
  const { spawn, exit } = spawner();
  const box = machine([...TREE, stray]);
  const window = windowHost({ spawn, ...box }).open(OPEN);

  const ending = window.end();
  exit(1);
  const ended = await ending;

  assert.deepEqual(box.kills, [[10, 11, 12], [20]]);
  assert.deepEqual(ended.exit, { code: 1 });
  assert.deepEqual(ended.tree.skipped, []);
});

test('a root whose id now belongs to another process is not ended, and only the claude of the session is', async () => {
  const { spawn } = spawner();
  const box = machine(TREE);
  const window = windowHost({ spawn, ...box, exitWaitMs: 0 }).open(OPEN);
  box.become([{ pid: 10, ppid: 7, name: 'msedge.exe', commandLine: 'msedge', created: at(9) }, { pid: 11, ppid: 1, name: 'claude.exe', commandLine: `claude --session-id ${ID}`, created: at(1) }]);

  const ended = await window.end();

  assert.deepEqual(box.kills, [[11]]);
  assert.deepEqual(ended.tree.skipped, [{ pid: 10, created: at(1), reason: `pid 10 now belongs to msedge.exe created ${at(9)}` }]);
  assert.equal(ended.exit, null);
});

test('the relay starts the hidden session host with its own pid and creation time and the record path, and ending the window ends the host tree and removes the record', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'autopilot-windows-'));
  const record = join(folder, `${ID}.json`);
  writeFileSync(record, '{}');
  const relay = { pid: process.pid, ppid: 1, name: 'node.exe', commandLine: 'node scripts/autopilot/relay.mjs', created: at(0) };
  const box = machine([relay, { ...TREE[0], name: 'node.exe', commandLine: 'node session-host.mjs' }, ...TREE.slice(1)]);
  const { spawn, spawned } = spawner();

  const window = hostedWindows({ folder, spawn, ...box, exitWaitMs: 0 }).open(OPEN);

  assert.deepEqual(spawned, [{ spec: { relay: { pid: process.pid, created: at(0) }, title: OPEN.title, command: 'claude', args: OPEN.args, id: ID, record }, cwd: 'D:/main', env: { PATH: 'p' } }]);
  assert.deepEqual(window.root, { pid: 10, created: at(1) });
  await window.end();
  assert.deepEqual(box.kills, [[10, 11, 12]]);
  assert.equal(existsSync(record), false);
});
