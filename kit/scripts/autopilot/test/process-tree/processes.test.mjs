import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bornAfter, bySession, createdOf, endProcesses, hostOf, snapshot, treeOf } from '../../process-tree/table/processes.mjs';

const at = (minute) => `2026-10-26T10:${String(minute).padStart(2, '0')}:00.0000000Z`;
const ROOT = { pid: 10, created: at(1) };
const LIST = [
  { pid: 10, ppid: 1, name: 'cmd.exe', commandLine: 'cmd /c start', created: at(1) },
  { pid: 11, ppid: 10, name: 'claude.exe', commandLine: 'claude --session-id 1111-aaaa', created: at(2) },
  { pid: 12, ppid: 11, name: 'conhost.exe', commandLine: '', created: at(2) },
  { pid: 13, ppid: 11, name: 'bash.exe', commandLine: 'bash -c x', created: at(3) },
  { pid: 14, ppid: 13, name: 'node.exe', commandLine: 'node x', created: at(4) },
  { pid: 15, ppid: 10, name: 'node.exe', commandLine: 'reused id of an older parent', created: at(0) },
  { pid: 20, ppid: 2, name: 'claude.exe', commandLine: 'claude -p --session-id 2222-bbbb', created: at(0) },
  { pid: 30, ppid: 3, name: 'WindowsTerminal.exe', commandLine: '', created: at(1) },
  { pid: 31, ppid: 3, name: 'WindowsTerminal.exe', commandLine: '', created: at(0) },
];
const REUSED = [{ pid: 10, ppid: 7, name: 'msedge.exe', commandLine: 'msedge', created: at(9) }, { pid: 16, ppid: 10, name: 'msedge.exe', commandLine: 'msedge --type=renderer', created: at(9) }];

function killer() {
  const killed = [];
  return { killed, kill: (pids) => { killed.push(...pids); return 0; } };
}

test('the tree of a spawned root holds its descendants and no process whose parent id was reused', () => {
  assert.deepEqual(treeOf(LIST, ROOT).map((p) => p.pid).sort(), [10, 11, 12, 13, 14]);
});

test('the tree of a root that is gone, or whose id now belongs to a later process, is empty', () => {
  assert.deepEqual(treeOf(LIST, { pid: 99, created: at(1) }), []);
  assert.deepEqual(treeOf(REUSED, ROOT), []);
  assert.deepEqual(treeOf(LIST, { pid: 10, created: null }), []);
});

test('a reused root PID with a later creation time is not ended, and the skip is recorded', () => {
  const { killed, kill } = killer();
  const result = endProcesses([ROOT], { take: () => REUSED, kill });
  assert.deepEqual(killed, []);
  assert.deepEqual(result.ended, []);
  assert.equal(result.code, null);
  assert.deepEqual(result.skipped, [{ pid: 10, created: at(1), reason: `pid 10 now belongs to msedge.exe created ${at(9)}` }]);
});

test('the root is ended with its descendants as a fresh snapshot taken for the kill shows them', () => {
  const { killed, kill } = killer();
  let taken = 0;
  const result = endProcesses([ROOT], { take: () => { taken += 1; return LIST; }, kill });
  assert.equal(taken, 1);
  assert.deepEqual(killed.sort(), [10, 11, 12, 13, 14]);
  assert.deepEqual(result.skipped, []);
  assert.equal(result.code, 0);
});

test('survivors ended one by one are each checked by their creation time, and a gone one is recorded', () => {
  const { killed, kill } = killer();
  const result = endProcesses([{ pid: 11, created: at(2) }, { pid: 14, created: at(8) }, { pid: 40, created: at(2) }, { pid: 12, created: null }], { tree: false, take: () => LIST, kill });
  assert.deepEqual(killed, [11]);
  assert.deepEqual(result.skipped.map(({ pid, reason }) => [pid, reason]), [
    [14, `pid 14 now belongs to node.exe created ${at(4)}`], [40, 'gone'], [12, 'its creation time was never recorded'],
  ]);
});

test('the creation time of a spawned id is read only when the process was born after the spawn', () => {
  assert.equal(createdOf(LIST, 11, Date.parse(at(2))), at(2));
  assert.equal(createdOf(LIST, 20, Date.parse(at(2))), null);
  assert.equal(createdOf(LIST, 99, Date.parse(at(2))), null);
});

test('a left-over session is a claude process started with --session-id and its id, and no other claude', () => {
  assert.deepEqual(bySession(LIST, '1111-aaaa').map((p) => p.pid), [11]);
  assert.deepEqual(bySession(LIST, '3333-cccc'), []);
  const others = [
    { pid: 40, ppid: 4, name: 'claude.exe', commandLine: 'claude --session-id "1111-aaaa" --remote-control x', created: at(5) },
    { pid: 41, ppid: 4, name: 'claude.exe', commandLine: 'claude --resume 1111-aaaa', created: at(5) },
    { pid: 42, ppid: 4, name: 'claude.exe', commandLine: 'claude --session-id 1111-aaaa-b', created: at(5) },
    { pid: 43, ppid: 4, name: 'claude.exe', commandLine: 'claude "read 1111-aaaa" --session-id 2222-bbbb', created: at(5) },
    { pid: 44, ppid: 4, name: 'node.exe', commandLine: 'node x --session-id 1111-aaaa', created: at(5) },
  ];
  assert.deepEqual(bySession([...LIST, ...others], '1111-aaaa').map((p) => p.pid), [11, 40]);
});

test('a process born for the window is one of that name absent from the baseline and created after the launch', () => {
  const baseline = LIST.filter((p) => p.pid === 31);
  assert.deepEqual(bornAfter(LIST, baseline, Date.parse(at(1)), 'windowsterminal.exe').map((p) => p.pid), [30]);
});

test('a Windows Terminal hosts the session only when it owns a pseudo console of the session and none of another process', () => {
  const tree = LIST.slice(0, 5);
  const terminals = [LIST[7]];
  const ours = { handle: 1, pid: 11, owner: 5, ownerPid: 30 };
  assert.equal(hostOf([ours, { handle: 2, pid: 20, owner: 6, ownerPid: 31 }], tree, terminals).terminal.pid, 30);
  assert.match(hostOf([ours, { handle: 2, pid: 20, owner: 5, ownerPid: 30 }], tree, terminals).reason, /also hosts the consoles of 20/);
  assert.equal(hostOf([ours, { handle: 2, pid: 20, owner: 5, ownerPid: 30 }], tree, terminals).terminal, null);
  assert.match(hostOf([{ ...ours, ownerPid: 31 }], tree, terminals).reason, /no Windows Terminal born after the launch owns/);
  assert.match(hostOf([ours], tree, []).reason, /no Windows Terminal was born/);
});

test('TC-relay-lock-reused-pid-06 the process list hands its limit to the command and its timeout to the caller, and has no limit unless asked', () => {
  const asked = [];
  const exec = (command, args, options) => {
    asked.push(options);
    throw Object.assign(new Error(`spawnSync ${command} ETIMEDOUT`), { code: 'ETIMEDOUT' });
  };

  assert.throws(() => snapshot({ timeoutMs: 30000, exec }), { code: 'ETIMEDOUT' });
  assert.throws(() => snapshot({ exec }), { code: 'ETIMEDOUT' });

  assert.equal(asked[0].timeout, 30000);
  assert.equal('timeout' in asked[1], false);
});

const rowJson = (commandLine) => `[{"ProcessId":10,"ParentProcessId":1,"Name":"bash.exe","CommandLine":"${commandLine}","Created":"2026-12-15T10:00:00.0000000Z"}]`;
const fakeExec = (out) => () => Buffer.from(out);

test('TC-process-list-control-chars-01 a command line with raw control characters is read as it was', () => {
  const texts = ['bash -c "a\nb"', 'x\r\ny', 'a\tb', 'a\u001b[0m', 'a\u0000b'];
  for (const text of texts) {
    const escaped = text.replace(/"/g, '\\"');
    assert.deepEqual(snapshot({ exec: fakeExec(rowJson(escaped)) }), [{ pid: 10, ppid: 1, name: 'bash.exe', commandLine: text, created: '2026-12-15T10:00:00.0000000Z' }]);
  }
});

test('TC-process-list-control-chars-02 an output without control characters is read as before, and one object is a list of one', () => {
  const row = { pid: 10, ppid: 1, name: 'bash.exe', commandLine: 'node --test "a b"', created: '2026-12-15T10:00:00.0000000Z' };
  const list = rowJson('node --test \\"a b\\"');
  assert.deepEqual(snapshot({ exec: fakeExec(list) }), [row]);
  assert.deepEqual(snapshot({ exec: fakeExec(list.slice(1, -1)) }), [row]);
});

test('TC-process-list-control-chars-03 an output that is cut short still throws a SyntaxError', () => {
  assert.throws(() => snapshot({ exec: fakeExec('[{"ProcessId":10,') }), SyntaxError);
});
