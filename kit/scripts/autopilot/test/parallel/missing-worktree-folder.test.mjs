import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../config/active.mjs';
import { pathKey } from '../../parallel/worktrees/folder.mjs';
import { clearGoneRecords } from '../../parallel/worktrees/gone.mjs';
import { replaceRunner } from '../../shell.mjs';
import { steps } from '../../skill.mjs';
import { gitIn } from '../clean/support.mjs';
import { caseFolder, servedProject, withRoot } from './machine-root/support.mjs';

const ISSUE = 7301;
const SHARED = 'ops/shared';
const COPIED = 'local.properties';
const SDK = 'sdk.dir=/sdk\n';

let service;
let previous = null;

afterEach(async () => {
  replaceRunner(null);
  if (previous) useConfig(previous);
  previous = null;
  await service?.close();
  service = null;
});

async function project() {
  previous = useConfig({ ...config(), worktrees: { ...config().worktrees, folder: '../example-wt', copy: [COPIED] } });
  const t = caseFolder();
  const root = join(t, 'autopilot-repo-x', 'main');
  const served = await servedProject(root, { rows: [{ issue: ISSUE, title: 'A task whose folder was deleted' }], board: { [ISSUE]: 'Todo' } });
  ({ service } = served);
  writeFileSync(join(root, COPIED), SDK);
  const machine = join(t, 'machine');
  const folder = join(machine, 'example-wt');
  return { ...served, t, root, machine, folder, path: join(folder, 'ops-shared') };
}

const beginIn = ({ context, machine }, branch) => withRoot(machine, () => steps.begin(context, [String(ISSUE), branch]));

const same = (path) => path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
const ran = (github, command) => github.commands.filter((line) => line.startsWith(command));
const additions = (github) => ran(github, 'git worktree add');
const recordsAt = (root, path) => gitIn(root, 'worktree', 'list', '--porcelain').split(/\r?\n\r?\n/).filter((block) => same(block.split(/\r?\n/)[0].slice('worktree '.length)) === same(path));
const excludeOf = (root) => join(root, '.git', 'info', 'exclude');

/** Adds a worktree at `path` with `add` as its HEAD, commits on a named branch, deletes the folder by hand and answers the commit. */
function goneFolder(root, path, ...add) {
  gitIn(root, 'worktree', 'add', '-q', ...add, path, 'origin/main');
  writeFileSync(join(path, 'work.txt'), 'work of the task\n');
  gitIn(path, 'add', '.');
  gitIn(path, 'commit', '-q', '-m', 'work on the branch');
  const head = gitIn(path, 'rev-parse', 'HEAD');
  rmSync(path, { recursive: true, force: true });
  assert.equal(existsSync(path), false);
  return head;
}

function assertRecreated(begun, root, path, head) {
  assert.equal(begun.ok, true, begun.reason);
  assert.equal(begun.path, path);
  assert.equal(begun.created, true);
  assert.equal(gitIn(path, 'rev-parse', 'HEAD'), head);
  assert.equal(gitIn(path, 'symbolic-ref', 'HEAD'), `refs/heads/${SHARED}`);
  const records = recordsAt(root, path);
  assert.equal(records.length, 1);
  assert.match(records[0], /^branch refs\/heads\/ops\/shared$/m);
  assert.doesNotMatch(records[0], /^prunable/m);
}

test('TC-missing-worktree-folder-01 a record of the branch whose folder was deleted by hand is removed alone and the worktree recreated there', async () => {
  const opened = await project();
  const { root, folder, path } = opened;
  const head = goneFolder(root, path, '-b', SHARED);
  const otherPath = join(folder, 'ops-other');
  goneFolder(root, otherPath, '-b', 'ops/other');

  const begun = await beginIn(opened, SHARED);

  assertRecreated(begun, root, path, head);
  assert.equal(readFileSync(join(path, COPIED), 'utf8'), SDK);
  assert.equal(readFileSync(excludeOf(root), 'utf8').split(/\r?\n/).filter((line) => line.trim() === '.scratch/').length, 1);
  const other = recordsAt(root, otherPath);
  assert.equal(other.length, 1);
  assert.match(other[0], /^branch refs\/heads\/ops\/other$/m);
  assert.equal(existsSync(otherPath), false);
});

test('TC-missing-worktree-folder-02 a record of the branch at an old place outside the worktree folder whose folder is gone is removed and the worktree made in the worktree folder', async () => {
  const opened = await project();
  const { t, root, path } = opened;
  const old = join(t, 'autopilot-repo-x', 'example-wt', 'ops-shared');
  const head = goneFolder(root, old, '-b', SHARED);
  assert.equal(existsSync(path), false);

  const begun = await beginIn(opened, SHARED);

  assertRecreated(begun, root, path, head);
  assert.deepEqual(recordsAt(root, old), []);
  assert.equal(existsSync(old), false);
});

const strangers = [
  ['the record of ops/a-b, begin of ops-a/b', { name: 'ops-a-b', add: ['-b', 'ops/a-b'], branch: 'ops-a/b', named: 'ops/a-b' }],
  ['a detached record, begin of qa/desktop', { name: 'qa-desktop', add: ['--detach'], branch: 'qa/desktop', named: 'detached HEAD' }],
];

for (const [label, { name, add, branch, named }] of strangers) {
  test(`TC-missing-worktree-folder-03 a record at the branch's path whose folder is gone and that is not the branch's own is refused and left as it is: ${label}`, async () => {
    const opened = await project();
    const { root, folder, github } = opened;
    const path = join(folder, name);
    goneFolder(root, path, ...add);
    const before = recordsAt(root, path);
    assert.equal(before.length, 1);

    const begun = await beginIn(opened, branch);

    assert.equal(begun.ok, false);
    for (const part of [path, named]) assert.ok(begun.reason.includes(part), begun.reason);
    assert.deepEqual(additions(github), []);
    assert.equal(existsSync(path), false);
    assert.deepEqual(recordsAt(root, path), before);
    assert.equal(github.board.get(ISSUE), 'Todo');
  });
}

test('TC-missing-worktree-folder-04 a locked record of the branch whose folder is gone is refused and left locked', async () => {
  const opened = await project();
  const { root, path, github } = opened;
  goneFolder(root, path, '-b', SHARED);
  gitIn(root, 'worktree', 'lock', path);
  const before = recordsAt(root, path);
  assert.match(before[0] ?? '', /^locked$/m);

  const begun = await beginIn(opened, SHARED);

  assert.equal(begun.ok, false);
  for (const part of [path, 'locked']) assert.ok(begun.reason.includes(part), begun.reason);
  assert.deepEqual(additions(github), []);
  assert.equal(existsSync(path), false);
  assert.deepEqual(recordsAt(root, path), before);
});

test('TC-missing-worktree-folder-05 a record of the branch whose path holds only a dangling link is refused and the link left as it is', async () => {
  const opened = await project();
  const { t, root, path, github } = opened;
  goneFolder(root, path, '-b', SHARED);
  const target = join(t, 'elsewhere');
  mkdirSync(target);
  symlinkSync(target, path, 'junction');
  rmSync(target, { recursive: true, force: true });
  assert.equal(existsSync(path), false);
  const before = recordsAt(root, path);

  const begun = await beginIn(opened, SHARED);

  assert.equal(begun.ok, false);
  assert.ok(begun.reason.includes(path), begun.reason);
  assert.equal(lstatSync(path).isSymbolicLink(), true);
  assert.deepEqual(additions(github), []);
  assert.deepEqual(ran(github, 'git worktree remove'), []);
  assert.deepEqual(recordsAt(root, path), before);
  rmSync(path, { force: true });
});

test('a record of the branch whose path cannot be read is refused with the path and the error, and no git command runs', () => {
  const commands = [];
  replaceRunner((command, args) => {
    commands.push([command, ...args].join(' '));
    return { ok: true, status: 0, stdout: '', stderr: '' };
  });
  const root = resolve('unread-project', 'main');
  const path = resolve('unread-project', 'example-wt', 'ops-shared');
  const unread = `${path}\0`;
  const records = [{ path: unread, key: pathKey(unread), branch: `refs/heads/${SHARED}`, detached: false, locked: false }];

  const reason = clearGoneRecords(root, records, path, SHARED);

  for (const part of [unread, 'ERR_INVALID_ARG_VALUE']) assert.ok(reason?.includes(part), reason);
  assert.deepEqual(commands, []);
});
