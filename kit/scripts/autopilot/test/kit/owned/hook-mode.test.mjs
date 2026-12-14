import { TEMP } from '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { mustGit } from '../../../kit/git.mjs';
import { writeFiles } from '../../config/support.mjs';
import { LOCK_FILE, commitAll, kit, kitSource, lockOf, porcelain, run, sampleProject, sha256 } from '../support.mjs';

void TEMP;

const HOOK = '.githooks/commit-msg';
const ADD = `git add --chmod=+x -- ${HOOK}`;
const lineWith = (command) => `not executable in git, so a clone on Linux or macOS skips them: ${HOOK}; before the next commit run in the project's root: ${command}\n`;

const source = kitSource();

const install = (root) => kit(root, 'install', '--from', source.url, '--ref', 'v1');
const recorded = (root) => run(['ls-tree', 'HEAD', HOOK], root).split(' ')[0];

function project(fileMode) {
  const root = sampleProject();
  run(['config', 'core.fileMode', String(fileMode)], root);
  return root;
}

/** A project whose last commit holds the kit at v1 with its hook as `100644`. */
function installedWithPlainHook(fileMode) {
  const root = project(fileMode);
  assert.equal(install(root).code, 0);
  chmodSync(join(root, HOOK), 0o644);
  commitAll(root, 'install the kit at v1');
  assert.equal(recorded(root), '100644');
  return root;
}

test('TC-hooks-keep-exec-bit-01 an install where git reads no mode from the disk prints the command that records the hook as executable, and an update keeps it', () => {
  const root = project(false);

  const installed = install(root);

  assert.equal(installed.code, 0);
  assert.equal(installed.stderr, lineWith(ADD));
  assert.equal(run(['diff', '--cached', '--name-only'], root), '');

  const printed = installed.stderr.trim().split("in the project's root: git ")[1];
  run(printed.split(' '), root);
  commitAll(root, 'install the kit at v1');
  assert.equal(recorded(root), '100755');

  const updated = kit(root, 'update', '--ref', 'v2');

  assert.equal(updated.code, 0);
  assert.equal(updated.stderr, '');
  commitAll(root, 'update the kit to v2');
  assert.equal(recorded(root), '100755');
});

for (const { fileMode, command } of [
  { fileMode: false, command: ADD },
  { fileMode: true, command: `chmod +x ${HOOK} && ${ADD}` },
]) {
  test(`TC-hooks-keep-exec-bit-02 a run at the same tag and an update that leaves the hook alone name a hook committed as 100644: core.fileMode ${fileMode}`, () => {
    const root = installedWithPlainHook(fileMode);

    const again = kit(root, 'update', '--ref', 'v1');

    assert.equal(again.code, 0);
    assert.equal(again.stdout, 'already at v1\n');
    assert.equal(again.stderr, lineWith(command));
    assert.deepEqual(porcelain(root), []);

    const updated = kit(root, 'update', '--ref', 'v2');

    assert.equal(updated.code, 0);
    assert.equal(updated.stderr, lineWith(command));
  });
}

test('a run at the same tag names a hook that is executable only on one side of an unfinished merge', () => {
  const root = installedWithPlainHook(false);
  const blob = run(['rev-parse', `HEAD:${HOOK}`], root).trim();
  const stages = [`0 ${'0'.repeat(blob.length)}\t${HOOK}`, `100644 ${blob} 2\t${HOOK}`, `100755 ${blob} 3\t${HOOK}`];
  mustGit(['update-index', '--index-info'], { cwd: root, input: `${stages.join('\n')}\n` });
  assert.equal(run(['ls-files', '-s', '--', HOOK], root), `${stages.slice(1).join('\n')}\n`);

  const again = kit(root, 'update', '--ref', 'v1');

  assert.equal(again.code, 0);
  assert.equal(again.stdout, 'already at v1\n');
  assert.equal(again.stderr, lineWith(ADD));

  run(ADD.split(' ').slice(1), root);
  commitAll(root, 'finish the merge');
  assert.equal(recorded(root), '100755');
});

test('a run at the same tag reads the mode from the disk where core.fileMode is not set', () => {
  const root = installedWithPlainHook(true);
  run(['config', '--unset', 'core.fileMode'], root);
  assert.throws(() => run(['config', 'core.fileMode'], root), { status: 1 });

  const again = kit(root, 'update', '--ref', 'v1');

  assert.equal(again.code, 0);
  assert.equal(again.stdout, 'already at v1\n');
  assert.equal(again.stderr, lineWith(`chmod +x ${HOOK} && ${ADD}`));
});

const unanswered = [
  { name: 'a broken index', breakGit: (root) => writeFileSync(join(root, '.git/index'), 'broken'), stderr: /^the modes of the git hooks could not be read: [^\n]+; git ls-files -s -- \.githooks must show 100755 for each\n$/ },
  { name: 'a folder that is no repository', breakGit: (root) => rmSync(join(root, '.git'), { recursive: true }), stderr: /^$/ },
];

for (const { name, breakGit, stderr } of unanswered) {
  test(`TC-hooks-keep-exec-bit-03 a run at the same tag says when git cannot tell the modes of the hooks: ${name}`, () => {
    const root = project(false);
    assert.equal(install(root).code, 0);
    commitAll(root, 'install the kit at v1');
    breakGit(root);

    const again = kit(root, 'update', '--ref', 'v1');

    assert.equal(again.code, 0);
    assert.equal(again.stdout, 'already at v1\n');
    assert.match(again.stderr, stderr);
  });
}

test('a run at the same tag names the modes it could not read from a folder below a repository git cannot open', () => {
  const root = project(false);
  assert.equal(install(root).code, 0);
  const outer = join(root, '..', '.git');
  mkdirSync(outer);
  rmSync(join(root, '.git'), { recursive: true });

  const again = kit(root, 'update', '--ref', 'v1');

  assert.equal(again.code, 0);
  assert.equal(again.stdout, 'already at v1\n');
  assert.match(again.stderr, /^the modes of the git hooks could not be read: fatal: [^\n]+\n$/);
});

test('a run at the same tag names every hook in one line and quotes a path the shell would split', () => {
  const root = installedWithPlainHook(false);
  const text = '#!/bin/sh\nexit 0\n';
  const lock = lockOf(root);
  lock.files['.githooks/pre push'] = sha256(text);
  writeFiles(root, { '.githooks/pre push': text, [LOCK_FILE]: `${JSON.stringify(lock, null, 2)}\n` });

  const again = kit(root, 'update', '--ref', 'v1');

  assert.equal(again.stderr, `not executable in git, so a clone on Linux or macOS skips them: ${HOOK}, .githooks/pre push; before the next commit run in the project's root: ${ADD} '.githooks/pre push'\n`);
});
