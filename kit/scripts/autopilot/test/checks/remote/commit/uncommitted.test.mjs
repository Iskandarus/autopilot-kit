import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { systemRun } from '../../../../shell.mjs';
import { fakeClock } from '../../../support/clock/fake-clock.mjs';
import { writeFiles } from '../../../config/support.mjs';
import { ENTRY, SHORT, failed, fakeAws, git, removeAccounts, runStep, stoppedTask, writeAccounts } from '../support.mjs';
import { CHECK, twoFolders, uploaded, useRemote } from './support.mjs';

const THREE = 'the uncommitted changes of api/app.py, api/new.py, notes.txt';

let putBack = null;

beforeEach(() => {
  putBack = useRemote();
});

afterEach(() => putBack());

async function started(name, { root, startedIn, ...cloud }) {
  const clock = fakeClock();
  const fake = fakeAws({ clock, ...cloud });
  return { fake, ...await runStep([CHECK, name], { root, startedIn, clock }) };
}

function editThree(worktree) {
  writeFiles(worktree, { 'api/app.py': 'edited', 'api/new.py': 'new', 'notes.txt': 'notes' });
  git(worktree, 'add', 'api/new.py');
}

const NOT_TESTED = [
  { shown: 'HEAD' },
  { shown: 'the full hash of its HEAD', nameIn: ({ w }) => w },
  { shown: 'a check that fails', script: { 'ecs describe-tasks': [stoppedTask({ exitCode: 1 })] }, ended: ['fail', 1] },
  { shown: 'a start in a folder of the worktree', startedIn: ({ worktree }) => join(worktree, 'api') },
];

for (const { shown, nameIn = () => 'HEAD', script, ended = ['pass', 0], startedIn = ({ worktree }) => worktree } of NOT_TESTED) {
  test(`TC-remote-commit-here-05 ${shown} in an edited worktree says which changes were not tested`, async () => {
    const folders = twoFolders();
    editThree(folders.worktree);
    const { fake, json } = await started(nameIn(folders), { root: folders.root, startedIn: startedIn(folders), script });
    const files = uploaded(fake);
    assert.deepEqual([files.get('api/app.py'), files.has('api/new.py'), files.has('notes.txt')], ['W', false, false]);
    assert.deepEqual([json.result, json.exitCode, json.commit], [...ended, folders.w]);
    assert.deepEqual(Object.entries(json).at(-1), ['notTested', THREE]);
  });
}

test('TC-remote-commit-here-05 of seven new files the first five are named', async () => {
  const { root, worktree } = twoFolders();
  writeFiles(worktree, Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((number) => [`a${number}.txt`, 'new'])));
  const { json } = await started('HEAD', { root, startedIn: worktree });
  assert.equal(json.notTested, 'the uncommitted changes of a1.txt, a2.txt, a3.txt, a4.txt, a5.txt and 2 more');
});

test('a start in a folder of a repository whose diffs are relative names the edits outside that folder too', async () => {
  const { root, worktree } = twoFolders({ prepare: (folder) => git(folder, 'config', 'diff.relative', 'true') });
  writeFiles(worktree, { 'api/app.py': 'edited', 'README.md': 'edited' });
  const { json } = await started('HEAD', { root, startedIn: join(worktree, 'api') });
  assert.equal(json.notTested, 'the uncommitted changes of README.md, api/app.py');
});

test('a folder whose changes git cannot list says there may be some', async () => {
  const { root, worktree } = twoFolders();
  const next = (command, args, options) => (args[0] === 'status' ? failed(128, 'fatal: index file corrupt') : systemRun(command, args, options));
  const { json } = await started('HEAD', { root, startedIn: worktree, next });
  assert.deepEqual([json.result, json.notTested], ['pass', 'the uncommitted changes, if there are any: git could not list them']);
});

test('an edit made while the cloud works is not told as one the check started without', async () => {
  const { root, worktree } = twoFolders();
  const onCall = ({ op }) => {
    if (op === 'ecs run-task') editThree(worktree);
  };
  const { json } = await started('HEAD', { root, startedIn: worktree, onCall });
  assert.deepEqual([json.result, 'notTested' in json], ['pass', false]);
});

test('a name of the account in the name of a changed file is hidden as in every answer of the short form', async (t) => {
  t.after(useRemote(SHORT));
  t.after(removeAccounts);
  writeAccounts({ main: ENTRY });
  const { root, worktree } = twoFolders();
  writeFiles(worktree, { [`${ENTRY.bucket}.txt`]: 'new' });
  const { json } = await started('HEAD', { root, startedIn: worktree });
  assert.equal(json.notTested, 'the uncommitted changes of <bucket>.txt');
});

function rewriteLineEnds(worktree) {
  const path = join(worktree, 'api', 'app.py');
  rmSync(path);
  git(worktree, 'checkout', '--', 'api/app.py');
  assert.equal(readFileSync(path, 'utf8'), 'W\r\n');
  writeFiles(worktree, { 'api/app.py': 'W\n' });
  assert.equal(git(worktree, 'status', '--porcelain'), 'M api/app.py');
}

const NOTHING_TO_TELL = [
  { shown: 'a clean worktree while the main folder is edited' },
  { shown: 'an edited worktree with the full hash of B', change: editThree, nameIn: ({ b }) => b, commit: 'b' },
  {
    shown: 'a worktree with only the line ends of a file rewritten',
    folders: { prepare: (root) => ['core.autocrlf true', 'core.safecrlf false'].forEach((setting) => git(root, 'config', ...setting.split(' '))), own: { 'api/app.py': 'W\n' } },
    change: rewriteLineEnds,
  },
  {
    shown: 'a worktree with only an ignored new file',
    folders: { prepare: (root) => writeFiles(root, { '.gitignore': '*.log\n' }) },
    change: (worktree) => writeFiles(worktree, { 'run.log': 'ignored' }),
  },
];

for (const { shown, folders: options, change = () => {}, nameIn = () => 'HEAD', commit = 'w' } of NOTHING_TO_TELL) {
  test(`TC-remote-commit-here-06 ${shown} has no notTested in its answer`, async () => {
    const folders = twoFolders(options);
    change(folders.worktree);
    const { json } = await started(nameIn(folders), { root: folders.root, startedIn: folders.worktree });
    assert.deepEqual([json.result, json.commit, 'notTested' in json], ['pass', folders[commit], false]);
  });
}
