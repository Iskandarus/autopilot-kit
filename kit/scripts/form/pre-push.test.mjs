// The pre-push hook of .githooks against real pushes to a local bare repository, in the forms a command can take.

import '../autopilot/test/support/temp.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { before, test } from 'node:test';

const HOOKS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '.githooks');
const IDENTITY = ['-c', 'user.name=Hook Test', '-c', 'user.email=hook@test.invalid', '-c', 'commit.gpgsign=false'];

let clone;

function git(args, cwd = clone) {
  const result = spawnSync('git', [...IDENTITY, ...args], { cwd, encoding: 'utf8', windowsHide: true });
  return { ok: result.status === 0, output: `${result.stdout}${result.stderr}` };
}

function must(args, cwd) {
  const result = git(args, cwd);
  assert.ok(result.ok, result.output);
}

function freshClone() {
  const folder = mkdtempSync(join(tmpdir(), 'pre-push-'));
  const remote = join(folder, 'remote.git');
  must(['init', '--bare', '--initial-branch=main', remote], folder);
  must(['clone', remote, 'work'], folder);
  clone = join(folder, 'work');
  must(['checkout', '-b', 'main']);
  writeFileSync(join(clone, 'a.txt'), 'a\n');
  must(['add', 'a.txt']);
  must(['commit', '-m', 'First']);
  must(['push', 'origin', 'main']);
  must(['push', 'origin', 'main:refs/heads/feature']);
  must(['push', 'origin', 'main:refs/heads/other']);
  must(['checkout', '-b', 'docs/note']);
  writeFileSync(join(clone, 'b.txt'), 'b\n');
  must(['add', 'b.txt']);
  must(['commit', '-m', 'Second']);
  must(['config', 'core.hooksPath', HOOKS]);
}

before(freshClone);

const refused = [
  ['push', 'origin', 'HEAD:main'],
  ['push', 'origin', 'docs/note:main'],
  ['push', 'origin', '+HEAD:refs/heads/main'],
  ['push', '--force', 'origin', 'HEAD:main'],
  ['push', 'origin', ':feature'],
  ['push', '--delete', 'origin', 'feature'],
  ['push', 'origin', '-d', 'other'],
  ['push', '--mirror', 'origin'],
];

for (const args of refused) {
  test(`the pre-push hook refuses git ${args.join(' ')}`, () => {
    const result = git(args);

    assert.equal(result.ok, false, result.output);
    assert.match(result.output, /pre-push hook: (refs\/heads\/main is protected|deleting refs\/heads\/\S+ is refused|writing refs\/remotes\/\S+ is refused)/);
    assert.equal(git(['ls-remote', '--heads', 'origin', 'feature', 'other']).output.trim().split('\n').length, 2);
  });
}

test('the pre-push hook lets a task branch go to its own name', () => {
  const result = git(['push', 'origin', 'docs/note']);

  assert.equal(result.ok, true, result.output);
  assert.match(git(['ls-remote', '--heads', 'origin', 'docs/note']).output, /refs\/heads\/docs\/note/);
});
