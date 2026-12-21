import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { BRANCH, ISSUE, PULLS, assertUntouched, finishWorld, mergedPull } from './support.mjs';
import { worktreeFolder } from '../../support/sandbox.mjs';

let world;

afterEach(() => world.service.close());

const NO_MERGED = `Issue ${ISSUE} has no merged pull request on ${BRANCH}, so it was not finished. Use status cancelled for a task that is dropped.`;
const OPEN_PULL = 7206;

async function assertFinished() {
  const answer = await world.finish();

  assert.deepEqual([answer.ok, answer.commented, answer.closed, answer.card], [true, true, true, 'Done']);
  assert.equal(world.state(), 'CLOSED');
  assert.deepEqual(world.card()[0], 'Done');
  assert.deepEqual(world.rows(), []);
  assert.deepEqual(world.ledger(), ['left']);
}

test('TC-finish-begun-no-commit-01 a begun task with no pull request and no commit beyond origin/main is finished', async () => {
  world = await finishWorld({ pulls: {}, branchCommits: { [BRANCH]: 0 } });

  await assertFinished();
});

test('TC-finish-begun-no-commit-02 a branch gone locally and on origin counts as no commit', async () => {
  world = await finishWorld({ pulls: {}, branchCommits: { [BRANCH]: null } });

  await assertFinished();
});

for (const [name, pulls] of [['no pull request', {}], ['a pull request closed unmerged', { 7205: mergedPull({ state: 'CLOSED' }) }]]) {
  test(`TC-finish-begun-no-commit-03 ${name} with 2 commits beyond origin/main refuses with the reason of today`, async () => {
    world = await finishWorld({ pulls, branchCommits: { [BRANCH]: 2 } });

    const answer = await world.finish();

    assert.deepEqual([answer.ok, answer.reason], [false, NO_MERGED]);
    assertUntouched(world, assert);
  });
}

test('TC-finish-begun-no-commit-04 an open pull request refuses even with no commit beyond origin/main', async () => {
  world = await finishWorld({ pulls: { [OPEN_PULL]: { branch: BRANCH, state: 'OPEN' } }, branchCommits: { [BRANCH]: 0 } });

  const answer = await world.finish();

  assert.deepEqual([answer.ok, answer.reason], [false, `Issue ${ISSUE} has the open pull request #${OPEN_PULL} of ${BRANCH}, so it was not finished.`]);
  assertUntouched(world, assert);
});

for (const [name, start, reason] of [
  ['the pull request list refused', { restFailures: { [PULLS]: ['gh: Bad Gateway (HTTP 502)'] } }, `The pull requests of ${BRANCH} could not be read, so issue ${ISSUE} was not finished.`],
  ['the commit count failing', { pulls: {}, branchCommits: { [BRANCH]: 'unreadable' } }, `The commits of ${BRANCH} beyond origin/main could not be read, so issue ${ISSUE} was not finished.`],
]) {
  test(`TC-finish-begun-no-commit-05 ${name} refuses and changes nothing`, async () => {
    world = await finishWorld(start);

    const answer = await world.finish();

    assert.deepEqual([answer.ok, answer.reason], [false, reason]);
    assertUntouched(world, assert);
  });
}

test('TC-finish-begun-no-commit-06 a worktree that exists refuses with how it goes, and the call ends the task once it is gone', async () => {
  world = await finishWorld({ pulls: {}, branchCommits: { [BRANCH]: 0 } });
  const folder = worktreeFolder(world.context.root, BRANCH);
  const escaped = folder.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

  const answer = await world.finish();

  assert.equal(answer.ok, false);
  assert.match(answer.reason, new RegExp(`still has its worktree at ${escaped}.*git worktree remove ${escaped} \\(no force`));
  assertUntouched(world, assert);

  rmSync(folder, { recursive: true });
  await assertFinished();
});
