import { machine } from './support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { main } from '../../leftovers/leftovers.mjs';
import { protectionGuard } from '../../leftovers/protected.mjs';
import { buildRemoval, selectEntries } from '../../leftovers/removal.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-09T12:00:00.000Z');
const entryOf = (path, extra = {}) => ({ path, kind: 'folder', holder: 'h', agent: 'a', project: 'p', why: '', keep: null, since: new Date(NOW).toISOString(), state: 'left', ...extra });
const linux = (extra = {}) => protectionGuard({ os: 'linux', platform: 'linux', home: '/home/me', main: '/work/proj', worktrees: ['/work/proj', '/work/proj-wt/task'], ...extra });

test('a Windows path is compared without regard to case, slash direction or a trailing separator', () => {
  const guard = protectionGuard({ os: 'windows', platform: 'win32', home: 'C:\\Users\\Me', main: 'D:\\Work\\Proj', worktrees: ['D:\\Work\\Proj', 'D:\\Work\\wt\\task'] });
  assert.equal(guard('c:/users/me/'), 'home folder');
  assert.equal(guard('C:\\USERS\\ME\\.CLAUDE'), 'ledger folder');
  assert.equal(guard('d:\\work\\proj\\'), 'main folder');
  assert.equal(guard('D:/WORK/WT/TASK'), 'worktree');
  assert.equal(guard('\\\\server\\share'), 'root');
  assert.equal(guard('C:'), 'relative');
  assert.equal(guard('D:\\Work\\Proj\\build'), null);
});

test('a folder that holds the home folder, the ledger folder or a worktree, a link and a path whose real path is protected stay out', () => {
  assert.equal(linux({ env: { AUTOPILOT_RESOURCES_DIR: '/srv/res/ledger' } })('/srv/res'), 'holds the ledger folder');
  assert.equal(linux()('/home'), 'holds the home folder');
  assert.equal(linux()('/work/proj-wt'), 'holds a worktree');
  assert.equal(linux({ isLink: (path) => path === '/tmp/link' })('/tmp/link'), 'link');
  assert.equal(linux({ realpath: (path) => (path === '/tmp/alias' ? '/work/proj' : path) })('/tmp/alias'), 'main folder');
  assert.equal(linux({ realpath: (path) => (path === '/tmp/up' ? '/' : path) })('/tmp/up'), 'root');
  assert.equal(linux()('/work/proj/build'), null);
});

test('a Windows path on a Windows machine goes into a linux line, and a drive path on a linux machine is relative there', () => {
  assert.equal(protectionGuard({ os: 'linux', platform: 'win32' })('C:\\Temp\\x'), null);
  assert.equal(protectionGuard({ os: 'linux', platform: 'linux' })('C:\\Temp\\x'), 'relative');
});

test('PowerShell quoting doubles every quote character PowerShell reads as a single quote', () => {
  const answer = buildRemoval([entryOf('C:\\Temp\\Owner\u2019s \u2018docs\u2019')], { os: 'windows', platform: 'win32', bytesOf: () => 0 });
  assert.equal(answer.command, "Remove-Item -LiteralPath 'C:\\Temp\\Owner\u2019\u2019s \u2018\u2018docs\u2019\u2019' -Recurse -Force");
});

test('a path nested in another or listed twice goes into the line once, with no trailing separator', () => {
  const answer = buildRemoval([entryOf('/tmp/a/'), entryOf('/tmp/a/b'), entryOf('/tmp/a'), entryOf('/tmp/ab')], { os: 'linux', platform: 'linux', guard: linux(), bytesOf: () => 1 });
  assert.deepEqual({ command: answer.command, count: answer.count, bytes: answer.bytes }, { command: "rm -rf -- '/tmp/a' '/tmp/ab'", count: 2, bytes: 2 });
});

test('an old in use entry is taken by older-than only when no live process holds it', () => {
  const old = new Date(NOW - 10 * DAY_MS).toISOString();
  const entries = [entryOf('/tmp/live', { state: 'in use', pid: 7, since: old }), entryOf('/tmp/none', { state: 'in use', since: old }), entryOf('/tmp/young', { state: 'in use' })];
  const taken = selectEntries(entries, { olderThanDays: 7 }, { alive: (pid) => pid === 7, now: NOW });
  assert.deepEqual(taken.map((entry) => entry.path), ['/tmp/none']);
});

test('command refuses an unknown flag, a flag with no value, an unknown state and a days value that is not a number', () => {
  const m = machine();
  for (const args of [['--projet', 'p'], ['--holder'], ['--holder', '--plain'], ['--state', 'gone'], ['--older-than', 'week'], ['--plain', '--plain'], ['extra']]) {
    const lines = [];
    const code = main(['command', ...args], { AUTOPILOT_RESOURCES_DIR: m.dir }, (text) => lines.push(text), (text) => lines.push(text), { cwd: m.dir });
    assert.equal(code, 2, args.join(' '));
    assert.match(lines.join('\n'), /^usage: /);
  }
  assert.deepEqual(m.files(), []);
});

test('the reference names the command and the closing-report rule', () => {
  const reference = readFileSync(join(import.meta.dirname, '..', '..', '..', '..', '.claude', 'skills', 'autopilot', 'references', 'leftovers.md'), 'utf8');
  assert.ok(reference.includes('leftovers.mjs command [--os windows|macos|linux]'));
  assert.match(reference, /closing report to the owner names `leftovers\.mjs command`/);
});
