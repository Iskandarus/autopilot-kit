import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { recoverPrompt } from '../../run/in-flight/recover.mjs';
import { steps } from '../../skill.mjs';
import { gitIn } from '../testing/support.mjs';
import { ISSUE, taskOnMovedMain } from './support.mjs';

for (const setting of ['no', 'all', null]) {
  test(`TC-main-read-in-full-04 recover shows a file never added with status.showUntrackedFiles ${setting ?? 'unset'}`, async () => {
    const { repos, worktree } = taskOnMovedMain();
    mkdirSync(join(worktree, 'notes'));
    writeFileSync(join(worktree, 'notes', 'a.md'), 'notes\n');
    if (setting) gitIn(worktree, 'config', 'status.showUntrackedFiles', setting);

    const read = await steps.recover({ root: repos.root, stateDir: join(repos.root, '.autopilot') });

    assert.equal(read.tasks[0].issue, ISSUE);
    assert.equal(read.tasks[0].status, '?? notes/');
    assert.ok(recoverPrompt({ journal: read.journal, why: 'cut', tasks: read.tasks }).includes(`  git status --short: ${read.tasks[0].status}`));
  });
}
