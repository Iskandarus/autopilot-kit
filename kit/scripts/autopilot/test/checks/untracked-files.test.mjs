import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { changedFiles } from '../../checks/changes.mjs';
import { cleanTree } from '../../gates.mjs';
import { commitIn, gitIn, testerRepos } from '../testing/support.mjs';

const ISSUE = 7012;

/** A clean worktree with a tracked file in `docs/`, under `status.showUntrackedFiles` set to `setting`, or unset for null. */
function worktreeWith(setting) {
  const { worktrees: { [ISSUE]: worktree } } = testerRepos([ISSUE]);
  commitIn(worktree, 'docs/guide.md', 'guide\n');
  commitIn(worktree, '.gitignore', '*.log\n');
  if (setting) gitIn(worktree, 'config', 'status.showUntrackedFiles', setting);
  return worktree;
}

for (const setting of ['no', 'normal', null]) {
  test(`TC-worktree-reads-fixed-01 a new file that was never added is an uncommitted change with ${setting ? `status.showUntrackedFiles=${setting}` : 'no setting'}`, () => {
    const worktree = worktreeWith(setting);
    assert.deepEqual([changedFiles(worktree), cleanTree(worktree)], [[], true]);

    writeFileSync(join(worktree, 'docs', 'new.md'), 'new\n');

    assert.deepEqual([changedFiles(worktree), cleanTree(worktree)], [['docs/new.md'], false]);
  });
}

test('TC-worktree-reads-fixed-02 an untracked folder is one entry and an ignored file none with status.showUntrackedFiles=no', () => {
  const worktree = worktreeWith('no');
  mkdirSync(join(worktree, 'notes'));
  for (const file of ['notes/a.md', 'notes/b.md', 'debug.log']) writeFileSync(join(worktree, file), 'text\n');

  assert.deepEqual(changedFiles(worktree), ['notes/']);
});
