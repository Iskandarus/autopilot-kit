import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { BRANCH, ISSUE, ON_GITHUB, PR, PRESSED, mergedWorld } from '../merged-on-github/support.mjs';

const CONTAINED = `git merge-base --is-ancestor ${BRANCH}`;

let world;

afterEach(() => world.service.close());

test('TC-close-archived-card-02 a task merged on GitHub with an archived card ends in the order of a merge, says so and is not met again', async () => {
  world = await mergedWorld();
  world.github.archived.add(ISSUE);

  const result = await world.next();

  assert.deepEqual(result.merged, [{ ...ON_GITHUB, cardArchived: true }]);
  assert.deepEqual([result.failed, result.removed], [[], []]);
  assert.deepEqual(world.journal, ['git pull', 'worktree removed flutter-pause-upload', `branch deleted ${BRANCH}`, `row ${ISSUE} removed`]);
  assert.deepEqual(world.card(), ['Waiting for owner', 'flutter']);

  assert.deepEqual((await world.next()).merged, []);
});

test('TC-close-archived-card-03 a card that is not archived goes to Done with no cardArchived key, by a press and by a merge on GitHub', async () => {
  world = await mergedWorld();
  const { onGitHub, ...fromTheBot } = ON_GITHUB;
  world.service.addEvent('merge', { issue: ISSUE, pr: PR, data: PRESSED });

  const pressed = await world.next();

  assert.deepEqual(pressed.merged, [fromTheBot]);
  assert.deepEqual(world.card(), ['Done', null]);

  await world.service.close();
  world = await mergedWorld();

  const found = await world.next();

  assert.deepEqual(found.merged, [ON_GITHUB]);
  assert.deepEqual(world.card(), ['Done', null]);
});

test('TC-close-archived-card-03 an archived card and a branch with commits the pull request does not hold keeps the worktree and still says the card is archived', async () => {
  world = await mergedWorld();
  world.github.archived.add(ISSUE);
  world.github.failing.add(CONTAINED);

  const result = await world.next();

  const [entry] = result.merged;
  assert.equal(entry.cardArchived, true);
  assert.match(entry.worktreeNotRemoved.reason, /holds commits that pull request #7205 does not/);
  assert.equal(world.folderStays(), true);
  assert.equal(world.branchDeleted(), false);
  assert.deepEqual(world.card(), ['Waiting for owner', 'flutter']);
  assert.deepEqual(world.rows(), []);
});
