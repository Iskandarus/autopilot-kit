import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { BRANCH, ISSUE, PR } from '../support.mjs';
import { PRESSED_AFTER_END, PRESSED_BEFORE_NEXT, PRESSES, SENT_BACK, assertSentBack, reopenedIn, sentBackWorld } from './support.mjs';

const CONTAINED = `git merge-base --is-ancestor refs/heads/${BRANCH}`;
const KEPT = `${BRANCH} holds commits that pull request #${PR} does not, so its worktree and branch stay.`;

let world = null;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

for (const press of PRESSES) {
  test(`TC-send-back-after-merge-01 a Send back ${press.name} reopens the task with the words on it once`, async () => {
    world = await sentBackWorld(press);

    const result = await world.next();

    assert.deepEqual(reopenedIn(result), [ISSUE]);
    assert.deepEqual([result.failed, result.removed], [[], []]);
    assert.deepEqual(result.merged, [SENT_BACK]);
    assertSentBack(world);
    assert.deepEqual([world.folderStays(), world.branchDeleted()], [false, true]);

    const second = await world.next();

    assert.deepEqual(reopenedIn(second), [ISSUE]);
    assert.equal(world.comments().length, 1);
  });
}

test('TC-send-back-after-merge-02 a Send back keeps the worktree and the branch that hold commits the merged pull request does not', async () => {
  world = await sentBackWorld(PRESSED_BEFORE_NEXT);
  world.github.failing.add(CONTAINED);

  const result = await world.next();

  assert.deepEqual(result.merged, [{ ...SENT_BACK, worktreeNotRemoved: { path: world.worktree, reason: KEPT } }]);
  assert.deepEqual([world.folderStays(), world.branchDeleted()], [true, false]);
  assert.deepEqual(reopenedIn(result), [ISSUE]);
  assert.deepEqual([result.failed, result.removed], [[], []]);
  assertSentBack(world);
});

const failing = (line) => (built) => {
  built.github.failing.add(line);
  return () => built.github.failing.delete(line);
};

const REFUSALS = [
  {
    name: 'the read of pull request 7205',
    refuse: (built) => {
      built.github.restFailures[`gh api repos/{owner}/{repo}/pulls/${PR}`] = ['gh: Server Error (HTTP 502)'];
      return () => {};
    },
  },
  { name: 'the PATCH of issue 7012', refuse: failing(`gh api --method PATCH repos/{owner}/{repo}/issues/${ISSUE}`) },
  { name: 'the PATCH of the card', refuse: failing(`gh api --method PATCH users/example-owner/projectsV2/1/items/${500000 + ISSUE}`) },
  {
    name: 'the POST of the row',
    refuse: (built) => {
      built.service.state.refused.add('row');
      return () => built.service.state.refused.delete('row');
    },
  },
];

for (const { name, refuse } of REFUSALS) {
  test(`TC-send-back-after-merge-03 a Send back that meets a refusal of ${name} stays an event, and the next next ends it with the words once`, async () => {
    world = await sentBackWorld(PRESSED_AFTER_END);
    const lift = refuse(world);

    const failed = await world.next();

    const [{ reason, ...entry }, ...others] = failed.failed;
    assert.deepEqual([entry, others], [{ id: world.event.id, kind: 'send_back', issue: ISSUE }, []]);
    assert.equal(typeof reason, 'string');
    assert.equal(world.acked(), false);

    lift();
    const result = await world.next();

    assert.deepEqual(result.failed, []);
    assertSentBack(world);
  });
}

test('a Send back left for the next next keeps a task merged on GitHub from being ended by its closed row', async () => {
  world = await sentBackWorld(PRESSED_BEFORE_NEXT);
  const lift = failing(`gh api --method PATCH repos/{owner}/{repo}/issues/${ISSUE}`)(world);

  const failed = await world.next();

  assert.deepEqual([failed.failed.map(({ kind }) => kind), failed.merged, failed.removed], [['send_back'], [], []]);
  assert.deepEqual([world.card()[0], world.row(), world.logged()], ['Waiting for owner', 'owner', []]);

  lift();
  const result = await world.next();

  assert.deepEqual([result.failed, result.merged], [[], [SENT_BACK]]);
  assertSentBack(world);
});
