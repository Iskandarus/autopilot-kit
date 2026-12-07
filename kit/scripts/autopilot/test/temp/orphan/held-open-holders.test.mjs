import assert from 'node:assert/strict';
import { test } from 'node:test';
import { endAndAwaitHolders, endHolders, findHolders, holderAlive, holdersOf } from '../../../process-tree/end.mjs';

const ROOT_PID = 4242;
const LAUNCHED = Date.parse('2026-12-07T10:00:00.000Z');
const STARTED = LAUNCHED + 4;
const ROOT = { pid: ROOT_PID, launched: LAUNCHED, started: STARTED };

const at = (ms) => new Date(LAUNCHED + ms).toISOString().replace('Z', '0000Z');

const failing = (code, message) => () => {
  throw Object.assign(new Error(`${message}\nat the second line`), { code });
};

test('the holders of an exited root are the processes born under it after its launch, with their trees, and not those of a later owner of its pid', () => {
  const list = [
    { pid: 10, ppid: ROOT_PID, name: 'old.exe', created: at(-5000) },
    { pid: 11, ppid: ROOT_PID, name: 'node.exe', created: at(1000) },
    { pid: 12, ppid: 11, name: 'flutter_tester.exe', created: at(2000) },
    { pid: 13, ppid: 99, name: 'other.exe', created: at(3000) },
    { pid: ROOT_PID, ppid: 1, name: 'reuser.exe', created: at(30000) },
    { pid: 14, ppid: ROOT_PID, name: 'child-of-reuser.exe', created: at(31000) },
  ];

  const holders = holdersOf(list, ROOT);

  assert.deepEqual(holders.map(({ pid }) => pid), [11, 12]);
  assert.deepEqual(Object.keys(holders[0]).sort(), ['created', 'name', 'pid', 'ppid']);
});

test('a child of the pid created a millisecond before the root was launched is a stale orphan of an earlier owner, and one created at the launch is a holder', () => {
  const list = [
    { pid: 20, ppid: ROOT_PID, name: 'stale.exe', created: at(-1) },
    { pid: 21, ppid: ROOT_PID, name: 'first.exe', created: at(0) },
  ];

  assert.deepEqual(holdersOf(list, ROOT).map(({ pid }) => pid), [21]);
});

test('the root still listed, created between its launch and start, is not taken for a later owner of its pid', () => {
  const list = [
    { pid: ROOT_PID, ppid: 1, name: 'cmd.exe', created: at(STARTED - LAUNCHED) },
    { pid: 22, ppid: ROOT_PID, name: 'node.exe', created: at(STARTED - LAUNCHED + 1) },
  ];

  assert.deepEqual(holdersOf(list, ROOT).map(({ pid }) => pid), [22]);
});

test('on POSIX the holder is the process group of the exited root while it has a member, and none once it is empty', () => {
  const asked = [];
  const groupAlive = (members) => (pid) => {
    asked.push(pid);
    return members;
  };
  const take = () => assert.fail('no process list is read on POSIX');

  assert.deepEqual(findHolders(ROOT, { platform: 'linux', take, groupAlive: groupAlive(true) }), [{ pid: ROOT_PID, group: true }]);
  assert.deepEqual(findHolders(ROOT, { platform: 'darwin', take, groupAlive: groupAlive(false) }), []);
  assert.deepEqual(asked, [ROOT_PID, ROOT_PID]);
});

test('on Windows the holders are read from the process list', () => {
  const list = [{ pid: 30, ppid: ROOT_PID, name: 'node.exe', created: at(10) }];

  assert.deepEqual(findHolders(ROOT, { platform: 'win32', take: () => list, groupAlive: () => assert.fail('no group on Windows') }).map(({ pid }) => pid), [30]);
});

test('on POSIX the holders are ended by their process group, a group already gone counts as ended and a refused one is reported with the reason', () => {
  const signals = [];
  const signal = (pid, name) => {
    signals.push(`${pid} ${name}`);
    if (pid === -2) failing('ESRCH', 'kill ESRCH')();
    if (pid === -3) failing('EPERM', 'kill EPERM')();
  };
  const holders = [1, 2, 3].map((pid) => ({ pid, group: true }));

  const unended = endHolders(holders, { platform: 'linux', signal, end: () => assert.fail('no process list on POSIX') });

  assert.deepEqual(signals, ['-1 SIGKILL', '-2 SIGKILL', '-3 SIGKILL']);
  assert.deepEqual(unended, [{ pid: 3, group: true, reason: 'kill EPERM' }]);
});

test('on Windows the holders are ended through the checked end of processes, and nothing else ends them when the process list cannot be read', () => {
  const holders = [{ pid: 40, created: at(10) }, { pid: 41, created: at(20) }];
  const passed = [];

  assert.deepEqual(endHolders(holders, { platform: 'win32', end: (targets) => passed.push(targets), signal: () => assert.fail('no signal on Windows') }), []);
  assert.deepEqual(passed, [holders]);

  const unended = endHolders(holders, { platform: 'win32', end: failing(undefined, 'Get-CimInstance failed'), signal: () => assert.fail('no signal on Windows') });

  assert.deepEqual(unended, holders.map((holder) => ({ ...holder, reason: 'the processes could not be listed: Get-CimInstance failed' })));
});

test('a holder is probed by its group on POSIX and by its pid on Windows', () => {
  const probed = [];
  const isAlive = (pid) => probed.push(pid) > 0;

  assert.equal(holderAlive({ pid: 50, group: true }, isAlive), true);
  assert.equal(holderAlive({ pid: 51, created: at(1) }, isAlive), true);
  assert.deepEqual(probed, [-50, 51]);
});

test('holders the kill could not end are reported unended and only the ended ones are waited for', () => {
  const holders = [{ pid: 60, created: at(1) }, { pid: 61, created: at(2) }];
  const probed = [];
  let time = 0;

  const answer = endAndAwaitHolders(holders, {
    kill: () => [{ ...holders[1], reason: 'refused' }],
    now: () => time,
    sleep: (ms) => {
      time += ms;
    },
    probe: (holder) => {
      probed.push(holder.pid);
      return false;
    },
  });

  assert.deepEqual(answer, { unended: [{ ...holders[1], reason: 'refused' }], left: [] });
  assert.deepEqual(probed, [60]);
  assert.equal(time, 0);
});
