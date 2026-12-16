import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { checkStep, saveStep } from '../../untouched/step.mjs';
import { childEnvironment } from '../support/cli-shim.mjs';
import { mainFolder } from '../support/sandbox.mjs';

const IDENTITY = ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false'];

export const git = (folder, ...args) => execFileSync('git', [...IDENTITY, ...args], { cwd: folder, encoding: 'utf8' });

export function write(folder, path, text = 'text\n') {
  mkdirSync(dirname(join(folder, path)), { recursive: true });
  writeFileSync(join(folder, path), text);
}

export function commit(folder, path, text = 'text\n') {
  write(folder, path, text);
  git(folder, 'add', '-A');
  git(folder, 'commit', '-q', '-m', `add ${path}`);
}

/** A main folder on `main` holding the committed `files`. */
export function repository(files = { 'tracked.txt': 'one\n' }) {
  const folder = mainFolder();
  git(folder.root, 'init', '-q', '-b', 'main');
  for (const [path, text] of Object.entries(files)) commit(folder.root, path, text);
  return folder;
}

/** A worktree of `folder` on a new branch `branch`, beside it. */
export function worktreeOf(folder, branch) {
  const path = join(folder.root, '..', branch.replace(/\//g, '-'));
  git(folder.root, 'worktree', 'add', '-q', '-b', branch, path);
  return path;
}

const save = (folder, id, ...args) => saveStep(folder, [id, ...args]);
const check = (folder, id) => checkStep(folder, [id]);
const recordOf = (folder, id) => join(folder.root, '.git', 'autopilot', 'untouched', `${id}.json`);
const clean = { branch: 'main', status: [] };

test('TC-untouched-after-read-only-01 an untouched folder answers unchanged and the record is gone, ignored folders and .autopilot/ included', async () => {
  const folder = repository({ 'tracked.txt': 'one\n', '.gitignore': '.scratch/\nbuild/\n' });
  assert.deepEqual(await save(folder, 'rev-1'), { ok: true, folders: [folder.root] });
  assert.ok(existsSync(recordOf(folder, 'rev-1')));

  write(folder.root, '.scratch/notes.txt');
  write(folder.root, 'build/out.bin');
  write(folder.root, '.autopilot/state.json');

  assert.deepEqual(await check(folder, 'rev-1'), { ok: true, changed: false, folders: [] });
  assert.equal(existsSync(recordOf(folder, 'rev-1')), false);
});

const EDITS = [
  [' M tracked.txt', (root) => write(root, 'tracked.txt', 'two\n')],
  [' D tracked.txt', (root) => rmSync(join(root, 'tracked.txt'))],
  ['M  tracked.txt', (root) => { write(root, 'tracked.txt', 'two\n'); git(root, 'add', 'tracked.txt'); }],
];

for (const [line, edit] of EDITS) {
  test(`TC-untouched-after-read-only-02 a change of the main folder is reported with its line "${line}" and the record is removed`, async () => {
    const folder = repository();
    await save(folder, 'rev-2');

    edit(folder.root);

    assert.deepEqual(await check(folder, 'rev-2'), {
      ok: false,
      changed: true,
      folders: [{ path: folder.root, before: clean, after: { branch: 'main', status: [line] } }],
    });
    assert.equal(existsSync(recordOf(folder, 'rev-2')), false);
  });
}

test('TC-untouched-after-read-only-02 a change only in the worktree lists only the worktree with its own branch, a change in both lists both', async () => {
  const folder = repository();
  const worktree = worktreeOf(folder, 'dev/x');
  await save(folder, 'rev-3', '--worktree', worktree);

  write(worktree, 'tracked.txt', 'two\n');
  const onlyWorktree = await check(folder, 'rev-3');
  assert.deepEqual(onlyWorktree.folders, [{ path: worktree, before: { branch: 'dev/x', status: [] }, after: { branch: 'dev/x', status: [' M tracked.txt'] } }]);

  git(worktree, 'checkout', '-q', 'tracked.txt');
  await save(folder, 'rev-4', '--worktree', worktree);
  write(worktree, 'tracked.txt', 'two\n');
  write(folder.root, 'tracked.txt', 'three\n');
  const both = await check(folder, 'rev-4');
  assert.deepEqual(both.folders.map((entry) => entry.path), [folder.root, worktree]);
});

test('TC-untouched-after-read-only-02 the same answer with quotepath and showUntrackedFiles set in the global git settings, for a name with a space and an accent', async () => {
  const settings = join(process.env.TEMP, 'global-gitsettings');
  writeFileSync(settings, '[core]\n\tquotepath = false\n[status]\n\tshowUntrackedFiles = no\n');
  const variable = ['GIT', 'CONFIG', 'GLOBAL'].join('_');
  const before = process.env[variable];
  process.env[variable] = settings;
  try {
    const folder = repository({ 'tracked.txt': 'one\n' });
    await save(folder, 'rev-5');

    write(folder.root, 'my file.txt');
    write(folder.root, 'caf\u00e9.txt');

    const answer = await check(folder, 'rev-5');
    assert.deepEqual(answer.folders[0].after.status, ['?? caf\u00e9.txt', '?? my file.txt']);
  } finally {
    if (before === undefined) delete process.env[variable];
    else process.env[variable] = before;
  }
});

test('TC-untouched-after-read-only-03 a new file is reported as untracked and an old untracked file that stayed is not', async () => {
  const folder = repository();
  write(folder.root, 'old.txt');
  await save(folder, 'rev-6');

  write(folder.root, 'notes/new.txt');

  const answer = await check(folder, 'rev-6');
  assert.equal(answer.changed, true);
  assert.deepEqual(answer.folders[0].before.status, ['?? old.txt']);
  assert.deepEqual(answer.folders[0].after.status, ['?? notes/new.txt', '?? old.txt']);
});

test('TC-untouched-after-read-only-04 a branch switch is reported with both branch names', async () => {
  const folder = repository();
  await save(folder, 'rev-7');

  git(folder.root, 'switch', '-q', '-c', 'stray');

  assert.deepEqual(await check(folder, 'rev-7'), {
    ok: false,
    changed: true,
    folders: [{ path: folder.root, before: clean, after: { branch: 'stray', status: [] } }],
  });
});

test('TC-untouched-after-read-only-05 a HEAD moved by a fast-forward pull is not a change', async () => {
  const folder = repository();
  const bare = join(folder.root, '..', 'origin.git');
  git(folder.root, 'init', '-q', '--bare', '-b', 'main', bare);
  git(folder.root, 'remote', 'add', 'origin', bare);
  git(folder.root, 'push', '-q', '-u', 'origin', 'main');
  const other = join(folder.root, '..', 'other');
  git(folder.root, 'clone', '-q', bare, other);
  commit(other, 'more.txt');
  git(other, 'push', '-q', 'origin', 'main');
  await save(folder, 'rev-8');
  const head = git(folder.root, 'rev-parse', 'HEAD');

  git(folder.root, 'pull', '-q', '--ff-only');

  assert.notEqual(git(folder.root, 'rev-parse', 'HEAD'), head);
  assert.deepEqual(await check(folder, 'rev-8'), { ok: true, changed: false, folders: [] });
});

test('TC-untouched-after-read-only-06 a check with no record answers not ok and not changed, also a second check', async () => {
  const folder = repository();
  assert.deepEqual(await check(folder, 'ghost'), { ok: false, changed: false, folders: [], reason: 'no record for agent ghost' });
  await save(folder, 'rev-9');
  await check(folder, 'rev-9');
  assert.deepEqual(await check(folder, 'rev-9'), { ok: false, changed: false, folders: [], reason: 'no record for agent rev-9' });
});

test('TC-untouched-after-read-only-06 an id that is not a plain name is refused by save and check and writes nothing', async () => {
  const folder = repository();
  mkdirSync(join(folder.root, '.git', 'autopilot'), { recursive: true });
  const saved = await save(folder, '../x');
  const checked = await check(folder, '../x');
  assert.equal(saved.ok, false);
  assert.deepEqual([checked.ok, checked.changed, checked.folders], [false, false, []]);
  assert.equal(existsSync(join(folder.root, '.git', 'autopilot', 'untouched')), false);
  assert.equal(existsSync(join(folder.root, '.git', 'autopilot', 'x.json')), false);
});

test('TC-untouched-after-read-only-02 a folder git cannot read makes save answer not ok with a reason and no record', async () => {
  const folder = repository();
  const saved = await save(folder, 'rev-10', '--worktree', join(folder.root, '..', 'missing'));
  assert.equal(saved.ok, false);
  assert.match(saved.reason, /cannot read/);
  assert.equal(existsSync(recordOf(folder, 'rev-10')), false);
});

const SKILL = fileURLToPath(new URL('../../skill.mjs', import.meta.url));

test('TC-untouched-after-read-only-01 the step runs through skill.mjs: save, then check finds a new file', () => {
  const { cwd, env } = childEnvironment({ NODE_NO_WARNINGS: '1' });
  const run = (...args) => JSON.parse(spawnSync(process.execPath, [SKILL, 'untouched', ...args], { cwd, env, encoding: 'utf8' }).stdout);
  git(cwd, 'add', '-A');
  git(cwd, 'commit', '-q', '-m', 'init');

  assert.deepEqual(run('save', 'rev-1'), { ok: true, folders: [cwd.replaceAll('\\', '/')] });
  write(cwd, 'stray.txt');

  const answer = run('check', 'rev-1');
  assert.equal(answer.changed, true);
  assert.deepEqual(answer.folders[0].after.status, ['?? stray.txt']);
});
