import { worktreeFolder } from '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { steps } from '../../../../skill.mjs';
import { BRANCH, ISSUE, PR, PRESSED_LATE } from '../support.mjs';
import { PRESSED_BEFORE_NEXT, assertSentBack, sentBackWorld } from './support.mjs';

const NEW_BRANCH = `${BRANCH}-2`;

let world = null;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

const EXAMPLES = [
  { name: 'begun again on a new branch', begunAgain: true, status: 'progress', column: 'In progress' },
  { name: 'not begun again', begunAgain: false, status: 'todo', column: 'Todo' },
];

for (const { name, begunAgain, status, column } of EXAMPLES) {
  test(`TC-send-back-after-merge-04 a Merge pressed on the old card of a task sent back and ${name} moves nothing and says the task is still open`, async () => {
    world = await sentBackWorld(PRESSED_BEFORE_NEXT);
    await world.next();
    assertSentBack(world);
    let fresh = null;
    if (begunAgain) {
      assert.equal((await steps.begin(world.context, [String(ISSUE), NEW_BRANCH])).ok, true);
      fresh = worktreeFolder(world.context.root, NEW_BRANCH);
    }
    const [pulled, seen] = [world.pulledMain(), world.journal.length];
    world.service.addEvent('merge', { issue: ISSUE, pr: PR, data: PRESSED_LATE });

    const result = await world.next();

    assert.deepEqual(result.merged, [{ pr: PR, issue: ISSUE, sha: null, stillOpen: true, status, mergedBefore: true }]);
    assert.deepEqual([world.card()[0], world.row(), world.issue()[0]], [column, status, 'OPEN']);
    assert.equal(world.pulledMain(), pulled);
    assert.equal(world.comments().length, 1);
    if (fresh) assert.equal(existsSync(fresh), true);
    assert.deepEqual(world.journal.slice(seen).filter((line) => line.startsWith('worktree removed') || line.startsWith('branch deleted') || line.startsWith('board ')), []);
  });
}
