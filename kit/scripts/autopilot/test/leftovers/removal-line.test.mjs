import { folderWith, machine, repository, runRaw, TEMP } from './support.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { main } from '../../leftovers/leftovers.mjs';
import { protectionGuard } from '../../leftovers/protected.mjs';
import { buildRemoval, removalCommand } from '../../leftovers/removal.mjs';

const DEAD = 999999;
const DAY_MS = 24 * 60 * 60 * 1000;
const entryOf = (path, extra = {}) => ({ path, kind: 'folder', holder: 'h', agent: 'a', project: 'p', why: '', keep: null, since: new Date().toISOString(), state: 'left', ...extra });
const json = (done) => ({ code: done.code, answer: JSON.parse(done.stdout) });

test('TC-leftovers-removal-line-01 builds one quoted removal line for windows, macos and linux', () => {
  const sizes = () => 4;
  const windows = buildRemoval([entryOf('C:\\Temp\\My Docs'), entryOf("C:\\Temp\\it's")], { os: 'windows', platform: 'win32', bytesOf: sizes });
  assert.deepEqual(windows, { ok: true, os: 'windows', command: "Remove-Item -LiteralPath 'C:\\Temp\\My Docs','C:\\Temp\\it''s' -Recurse -Force", count: 2, bytes: 8, skipped: [] });
  for (const os of ['macos', 'linux']) {
    const posix = buildRemoval([entryOf('/tmp/My Docs'), entryOf("/tmp/it's")], { os, platform: 'linux', bytesOf: sizes });
    assert.deepEqual(posix, { ok: true, os, command: "rm -rf -- '/tmp/My Docs' '/tmp/it'\\''s'", count: 2, bytes: 8, skipped: [] });
  }
  for (const [platform, os] of [['win32', 'windows'], ['darwin', 'macos'], ['linux', 'linux']]) {
    const paths = os === 'windows' ? ['C:\\Temp\\My Docs'] : ['/tmp/My Docs'];
    assert.equal(buildRemoval(paths.map((path) => entryOf(path)), { platform, bytesOf: sizes }).os, os);
    const m = machine();
    const lines = [];
    const code = main(['command'], { AUTOPILOT_RESOURCES_DIR: m.dir }, (text) => lines.push(text), (text) => lines.push(text), { platform, cwd: m.dir });
    assert.equal(code, 0);
    assert.equal(JSON.parse(lines.join('\n')).os, os);
  }
});

function caseTwoLedger() {
  const m = machine();
  const at = (name, bytes = 0) => folderWith(name, bytes);
  const paths = { A: at('a-left', 3), B: at('b-refused', 5), C: at('c-live'), D: at('d-dead', 0), E: at('e-kept', 7), F: join(TEMP, 'f-gone-never-made'), G: at('g-other', 11), H: at('h-old', 13) };
  const old = new Date(Date.now() - 10 * DAY_MS).toISOString();
  const entries = [
    entryOf(paths.A, { holder: 'h-a' }),
    entryOf(paths.B, { state: 'refused' }),
    entryOf(paths.C, { state: 'in use', pid: process.pid }),
    entryOf(paths.D, { state: 'in use', pid: DEAD }),
    entryOf(paths.E, { keep: 'evidence for the owner' }),
    entryOf(paths.F),
    entryOf(paths.G, { project: 'other' }),
    entryOf(paths.H, { state: 'in use', since: old }),
  ];
  writeFileSync(m.ledger, JSON.stringify(entries, null, 2));
  return { m, paths };
}

const line = (...paths) => `rm -rf -- ${paths.map((path) => `'${path.replace(/'/g, "'\\''")}'`).join(' ')}`;

test('TC-leftovers-removal-line-02 takes the entries not in use from the ledger and filters them by kept, state, age and holder', () => {
  const { m, paths } = caseTwoLedger();
  const command = (...extra) => json(runRaw(m.dir, ['command', '--os', 'linux', '--project', 'p', ...extra], m.dir));
  const base = command();
  assert.equal(base.code, 0);
  assert.deepEqual(base.answer, { ok: true, os: 'linux', command: line(paths.A, paths.B, paths.D), count: 3, bytes: 8, skipped: [] });
  const kept = command('--with-kept').answer;
  assert.equal(kept.command, line(paths.A, paths.B, paths.D, paths.E));
  assert.equal(kept.count, 4);
  const left = command('--state', 'left').answer;
  assert.equal(left.command, line(paths.A));
  assert.equal(left.count, 1);
  const older = command('--older-than', '7').answer;
  assert.equal(older.command, line(paths.A, paths.B, paths.D, paths.H));
  assert.equal(older.count, 4);
  const holder = command('--holder', 'h-a').answer;
  assert.equal(holder.command, line(paths.A));
  assert.equal(holder.bytes, 3);
});

test('TC-leftovers-removal-line-03 keeps every protected path out of the line and names its reason', () => {
  const guard = protectionGuard({ os: 'linux', platform: 'linux', home: '/home/me', env: { AUTOPILOT_RESOURCES_DIR: '/tmp/res' }, main: '/work/proj', worktrees: ['/work/proj', '/work/proj-wt/task'] });
  const protectedPaths = [
    ['docs/old', 'relative'],
    ['/', 'root'],
    ['C:\\', 'root'],
    ['/home/me', 'home folder'],
    ['/home/me/.claude', 'ledger folder'],
    ['/tmp/res', 'ledger folder'],
    ['/work/proj', 'main folder'],
    ['/work', 'holds the main folder'],
    ['/work/proj-wt/task', 'worktree'],
  ];
  const options = { os: 'linux', platform: 'linux', guard, bytesOf: () => 0 };
  const mixed = buildRemoval([...protectedPaths.map(([path]) => entryOf(path)), entryOf('/tmp/ok dir')], options);
  assert.equal(mixed.command, "rm -rf -- '/tmp/ok dir'");
  assert.equal(mixed.count, 1);
  assert.deepEqual(mixed.skipped, protectedPaths.map(([path, reason]) => ({ path, reason })));
  const none = buildRemoval(protectedPaths.map(([path]) => entryOf(path)), options);
  assert.equal(none.count, 0);
  assert.equal(none.command, null);
  assert.equal(none.skipped.length, protectedPaths.length);
});

test('TC-leftovers-removal-line-04 leaves the main folder and a registered worktree of the repository it runs in out of the line', () => {
  const { base, root, git } = repository('repo-case');
  const worktree = join(base, 'wt', 'task');
  git('worktree', 'add', '-q', '-b', 'task', worktree);
  const normal = folderWith('normal', 2);
  const m = machine();
  writeFileSync(m.ledger, JSON.stringify([entryOf(resolve(root)), entryOf(resolve(worktree)), entryOf(normal)], null, 2));
  const done = json(runRaw(m.dir, ['command', '--os', 'linux'], root));
  assert.equal(done.code, 0);
  assert.equal(done.answer.command, line(normal));
  assert.equal(done.answer.count, 1);
  assert.deepEqual(done.answer.skipped, [
    { path: resolve(root), reason: 'main folder' },
    { path: resolve(worktree), reason: 'worktree' },
  ]);
});

test('TC-leftovers-removal-line-05 --plain prints the line alone and the command writes and removes nothing', () => {
  const { m, paths } = caseTwoLedger();
  const before = readFileSync(m.ledger);
  const filesBefore = readdirSync(m.dir).sort();
  const done = runRaw(m.dir, ['command', '--plain', '--os', 'linux', '--project', 'p'], m.dir);
  assert.equal(done.code, 0);
  assert.equal(done.stdout, `${line(paths.A, paths.B, paths.D)}\n`);
  assert.ok(readFileSync(m.ledger).equals(before));
  assert.deepEqual(readdirSync(m.dir).sort(), filesBefore);
  assert.equal(readdirSync(m.dir).some((name) => name.endsWith('.lock') || name.endsWith('.tmp')), false);
  for (const path of [paths.A, paths.B, paths.D]) assert.ok(existsSync(path));
});

test('TC-leftovers-removal-line-06 answers an empty line with nothing to remove, refuses a wrong os and a broken ledger', () => {
  const m = machine();
  const live = folderWith('live', 1);
  const gone = join(TEMP, 'gone-never-made');
  writeFileSync(m.ledger, JSON.stringify([entryOf(live, { state: 'in use', pid: process.pid }), entryOf(gone), entryOf(m.dir)], null, 2));
  const answers = [m.dir, machine().dir].map((dir) => json(runRaw(dir, ['command', '--os', 'linux'], dir)));
  assert.deepEqual(answers[0], { code: 0, answer: { ok: true, os: 'linux', command: null, count: 0, bytes: 0, skipped: [{ path: m.dir, reason: 'ledger folder' }] } });
  assert.deepEqual(answers[1], { code: 0, answer: { ok: true, os: 'linux', command: null, count: 0, bytes: 0, skipped: [] } });
  for (const dir of [m.dir, machine().dir]) {
    const plain = runRaw(dir, ['command', '--plain'], dir);
    assert.deepEqual({ code: plain.code, stdout: plain.stdout }, { code: 0, stdout: '' });
  }

  const empty = machine();
  const wrong = runRaw(empty.dir, ['command', '--os', 'beos'], empty.dir);
  assert.equal(wrong.code, 2);
  assert.match(wrong.stdout, /command \[--os windows\|macos\|linux\]/);
  assert.deepEqual(empty.files(), []);

  const broken = machine();
  writeFileSync(broken.ledger, '{ not json');
  const refused = runRaw(broken.dir, ['command'], broken.dir);
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /is not JSON/);
  assert.equal(readFileSync(broken.ledger, 'utf8'), '{ not json');
});

test('TC-leftovers-removal-line-07 keeps out a taken path that holds the path of an entry not taken', () => {
  const m = machine();
  const a = folderWith('nest-a', 3);
  const c = folderWith('nest-c', 0);
  const e = folderWith('nest-e', 0);
  const [sub, kept, f] = [join(a, 'sub'), join(c, 'kept'), join(e, 'f')];
  for (const path of [sub, kept, f]) mkdirSync(path);
  const entries = [entryOf(a), entryOf(sub, { state: 'in use', pid: process.pid }), entryOf(c), entryOf(kept, { keep: 'evidence for the owner' }), entryOf(e), entryOf(f, { project: 'q' })];
  writeFileSync(m.ledger, JSON.stringify(entries, null, 2));
  const holding = (...paths) => paths.map((path) => ({ path, reason: 'holds an entry not taken' }));
  const plain = json(runRaw(m.dir, ['command', '--os', 'linux', '--project', 'p'], m.dir));
  assert.deepEqual(plain, { code: 0, answer: { ok: true, os: 'linux', command: null, count: 0, bytes: 0, skipped: holding(a, c, e) } });
  const withKept = json(runRaw(m.dir, ['command', '--os', 'linux', '--project', 'p', '--with-kept'], m.dir));
  assert.equal(withKept.code, 0);
  assert.equal(withKept.answer.command, line(c));
  assert.equal(withKept.answer.count, 1);
  assert.deepEqual(withKept.answer.skipped, holding(a, e));
});

const HOST_TARGET = process.platform === 'win32' ? 'windows' : 'linux';

test('TC-leftovers-removal-line-08 keeps out a path whose tree holds a directory link and leaves the link target alone', () => {
  const m = machine();
  const target = folderWith('link-target', 4);
  const a = folderWith('link-a', 0);
  symlinkSync(target, join(a, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
  const b = folderWith('link-b', 2);
  writeFileSync(m.ledger, JSON.stringify([entryOf(a), entryOf(b)], null, 2));
  const done = json(runRaw(m.dir, ['command', '--os', HOST_TARGET], m.dir));
  assert.deepEqual(done, { code: 0, answer: { ok: true, os: HOST_TARGET, command: removalCommand([b], HOST_TARGET), count: 1, bytes: 2, skipped: [{ path: a, reason: 'holds a link' }] } });
  assert.ok(existsSync(join(target, 'data.bin')));
  if (HOST_TARGET !== 'windows') {
    const windows = json(runRaw(m.dir, ['command', '--os', 'windows'], m.dir)).answer;
    assert.deepEqual(windows.skipped, [{ path: a, reason: 'relative' }, { path: b, reason: 'relative' }]);
  }
});
